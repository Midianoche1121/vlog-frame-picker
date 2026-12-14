import {readTensor} from "./scan-scheduling.mjs?edition=108";
import {loadTOPIQModel} from './topiq-weights.mjs?edition=109';
import {travelPixels} from './travel-resize.mjs?edition=109';
import {trimVisionCache} from "./vision-resources.mjs?edition=110";
const asset=name=>new URL('./vendor/topiq-tf/'+name,import.meta.url);
const shapes=[[512,384],[384,512],[384,384],[672,384],[384,672]];
const plans=new Map();
async function readPlan(name){
  const r=await fetch(asset(name));if(!r.ok)throw Error('美学运算文件不可用 '+name);
  return r.json();
}
function compiled(key){
  if(!plans.has(key))plans.set(key,readPlan(key+'.json').then(({ops})=>{
    const uses={};
    for(const [, , inputs] of ops)for(const k of inputs){if(k&&!k.startsWith('w'))uses[k]=(uses[k]||0)+1;}
    return {ops,uses};
  }).catch(e=>{plans.delete(key);throw e;}));
  return plans.get(key);
}
// The model plan uses NCHW. WebGL convolution and pooling here use NHWC.
// Keep those results in NHWC through compatible element-wise operations,
// reverting to the plan's layout before axis-sensitive operations. This is
// per inference: the WeakSet never owns tensors or outlives the graph.
const spatial = new Set(['Conv','AveragePool','MaxPool']);
const unary = new Set(['Relu','Erf','Sigmoid']);
const binary = new Set(['Add','Mul','Sub','Div']);

export function executeTOPIQStep(tf,op,inputs,attrs,nhwc){
  const [x,y]=inputs;
  if(spatial.has(op)){
    const input=nhwc?.has(x)?x:x.transpose([0,2,3,1]);
    const out=spatialOp(tf,op,input,y,inputs[2],attrs,!!nhwc);
    if(!nhwc)return out.transpose([0,3,1,2]);
    nhwc.add(out);
    return out;
  }
  // The model splits channels at axis 1. No other slice is remapped.
  const split=op==='Slice'&&inputs[3]?.length===1&&inputs[3][0]===1;
  const keep=nhwc?.has(x)&&(split||unary.has(op)||
    (binary.has(op)&&(y.rank===0||nhwc.has(y))));
  if(keep){
    if(split)inputs[3]=[3];
    const result=operate(tf,op,inputs,attrs);
    nhwc.add(result);
    return result;
  }
  if(nhwc)inputs=inputs.map(t=>nhwc.has(t)?t.transpose([0,3,1,2]):t);
  return operate(tf,op,inputs,attrs);
}

function spatialOp(tf,op,x,filter,bias,a,webgl){
  const p=a.pads;
  const local=webgl&&op==='Conv'&&a.strides.every(n=>n===1)&&
    p.every(n=>n===1)&&filter.shape[0]===3&&filter.shape[1]===3;
  // For stride-one 3x3 filters SAME is exactly one zero on each side.
  if(local&&x.shape[1]<192)return tf.conv2d(x,filter,1,'same').add(bias);
  const input=p.some(n=>n)?tf.pad(x,[[0,0],[p[0],p[2]],[p[1],p[3]],[0,0]],op==='MaxPool'?-1e15:0):x;
  if(op==='MaxPool')return tf.maxPool(input,a.kernel_shape,a.strides,'valid');
  if(op==='AveragePool')return tf.avgPool(input,a.kernel_shape,a.strides,'valid');
  if(local&&x.shape[1]>=192&&x.shape[1]%4===0&&x.shape[3]===64){
    // Avoid materializing the full im2col buffer on the two largest maps.
    // Adjacent input stripes share the two rows required by the kernel.
    // Each output row is computed once. Never resample or blend a stripe.
    const rows=x.shape[1]/4;
    const stripes=Array.from({length:4},(_,i)=>tf.tidy(()=>{
      const patch=input.slice([0,i*rows,0,0],[-1,rows+2,-1,-1]);
      return tf.conv2d(patch,filter,1,'valid');
    }));
    return tf.concat(stripes,1).add(bias);
  }
  return tf.conv2d(input,filter,a.strides,'valid').add(bias);
}

function operate(tf,op,v,a){
  const [x,y,z]=v;
  switch(op){
    case 'Add':return tf.add(x,y);
    case 'Sub':return tf.sub(x,y);
    case 'Mul':return tf.mul(x,y);
    case 'Div':return tf.div(x,y);
    case 'Erf':return tf.erf(x);
    case 'Relu':return tf.relu(x);
    case 'Sigmoid':return tf.sigmoid(x);
    case 'Sqrt':return tf.sqrt(x);
    case 'Softmax':return tf.softmax(x,a.axis);
    case 'Transpose':return tf.transpose(x,a.perm);
    case 'MatMul':return tf.matMul(x,y);
    case 'Gemm':return tf.matMul(x,y,!!a.transA,!!a.transB).mul(a.alpha).add(z.mul(a.beta));
    case 'ReduceMean':return tf.mean(x,a.axes,!!a.keepdims);
    case 'ReduceSum':return tf.sum(x,y,!!a.keepdims);
    case 'Clip':return y?(z?tf.minimum(tf.maximum(x,y),z):tf.maximum(x,y)):tf.minimum(x,z);
    case 'Concat':return tf.concat(v,a.axis);
    case 'Reshape':return tf.reshape(x,y.map((d,i)=>d===0&&!a.allowzero?x.shape[i]:d));
    case 'Slice':{
      const begin=x.shape.map(()=>0),size=x.shape.slice();
      const axis=v[3]||x.shape.map((_,i)=>i);
      for(let i=0;i<axis.length;i++){const j=(axis[i]+x.rank)%x.rank;
        const bound=n=>Math.max(0,Math.min(x.shape[j],n<0?x.shape[j]+n:n));
        begin[j]=bound(y[i]);size[j]=bound(z[i])-begin[j];
      }
      return tf.slice(x,begin,size);
    }
    case 'LayerNormalization':{
      const axis=Array.from({length:x.rank},(_,i)=>i).slice(a.axis);
      const {mean,variance}=tf.moments(x,axis,true);
      return x.sub(mean).mul(tf.rsqrt(variance.add(a.epsilon))).mul(y).add(z);
    }
    default:throw Error('未知美学运算 '+op);
  }
}
let previousPlan;
function releaseUnused(tf,phase){
  try{trimVisionCache(tf,phase);}catch{/* Optional on other runtime versions. */}
}
export async function predictTOPIQ(image){
  const {tf,values}=await loadTOPIQModel();
  const sw=image.videoWidth||image.naturalWidth||image.width,sh=image.videoHeight||image.naturalHeight||image.height;
  const [w,h]=shapes.reduce((best,cur)=>Math.abs(Math.log(cur[0]/cur[1]*sh/sw))<Math.abs(Math.log(best[0]/best[1]*sh/sw))?cur:best);
  const plan=await compiled(w+'x'+h);
  const {ops,uses}=plan,left={...uses},live=new Map();
  const nhwc=tf.getBackend()==='webgl'?new WeakSet():null;
  if(nhwc&&previousPlan&&plan!==previousPlan)releaseUnused(tf,'resize');
  const rgb=travelPixels(image,w,h);
  live.set('image',tf.tidy(()=>tf.tensor3d(rgb,[h,w,3],'float32').div(255).transpose([2,0,1]).expandDims()));
  try{
    for(const [kind,id,names,attrs] of ops){
      const inputs=names.map(name=>!name?null:name.startsWith('w')?values[Number(name.slice(1))]:live.get(name));
      const out=tf.tidy(()=>executeTOPIQStep(tf,kind,inputs,attrs,nhwc));live.set(id,out);
      for(const k of names){if(k&&k in left&&!--left[k]){live.get(k).dispose();live.delete(k);}}
    }
    const [raw,features]=await Promise.all([readTensor(live.get('mos')),readTensor(live.get('features'))]);
    if(nhwc){
      if(!previousPlan)releaseUnused(tf,'upload');
      previousPlan=plan;
    }
    return {mos:raw[0],features:new Float32Array(features),width:w,height:h,backend:tf.getBackend()};
  }finally{for(const t of live.values())t.dispose();}
}
