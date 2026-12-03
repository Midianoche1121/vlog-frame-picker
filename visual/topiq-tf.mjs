import {tensorRuntime} from './model.mjs?edition=101';
import {travelPixels} from './travel-resize.mjs';
const asset=name=>new URL('./vendor/topiq-tf/'+name,import.meta.url);
const shapes=[[512,384],[384,512],[384,384],[672,384],[384,672]];
const plans=new Map();
let weights;
async function read(name,json=false){
  const r=await fetch(asset(name));if(!r.ok)throw Error('美学权重不可用 '+name);
  return json?r.json():r.arrayBuffer();
}
async function init(){
  const [tf,spec]=await Promise.all([tensorRuntime(),read('weights.json',true)]);
  const buf=new Uint8Array(spec.size);let index=0,offset=0;
  const jobs=spec.parts.map(([name,size])=>{const at=offset;offset+=size;return {name,size,at};});
  async function next(){while(index<jobs.length){const j=jobs[index++];const bytes=new Uint8Array(await read(j.name));if(bytes.length!==j.size)throw Error('美学权重分片不完整');buf.set(bytes,j.at);}}
  await Promise.all([next(),next(),next()]);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!==spec.sha256)throw Error('美学模型校验失败');
  const values=spec.weights.map(s=>{
    if(s.shapeOnly)return s.value;
    const count=s.shape.reduce((a,b)=>a*b,1);
    if(s.value)return tf.tensor(s.value,s.shape);
    if(s.f!==undefined)return tf.tensor(new Float32Array(buf.buffer,s.f,count),s.shape);
    const dim=s.shape.at(-1),scale=new Float32Array(buf.buffer,s.scale,dim),q=new Int8Array(buf.buffer,s.q,count);
    const vals=new Float32Array(count);for(let i=0;i<count;i++)vals[i]=q[i]*scale[i%dim];
    return tf.tensor(vals,s.shape);
  });
  return {tf,values};
}
function compiled(key){
  if(!plans.has(key))plans.set(key,read(key+'.json',true).then(({ops})=>{
    const uses={};
    for(const [, , inputs] of ops)for(const k of inputs){if(k&&!k.startsWith('w'))uses[k]=(uses[k]||0)+1;}
    return {ops,uses};
  }).catch(e=>{plans.delete(key);throw e;}));
  return plans.get(key);
}
function execute(tf,op,v,a){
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
    case 'Conv':case 'AveragePool':case 'MaxPool':{
      const p=a.pads,r=x.transpose([0,2,3,1]);
      const input=p.some(n=>n)?tf.pad(r,[[0,0],[p[0],p[2]],[p[1],p[3]],[0,0]],op==='MaxPool'?-1e15:0):r;
      const out=op==='Conv'?tf.conv2d(input,y,a.strides,'valid').add(z):op==='MaxPool'?tf.maxPool(input,a.kernel_shape,a.strides,'valid'):tf.avgPool(input,a.kernel_shape,a.strides,'valid');
      return out.transpose([0,3,1,2]);
    }
    default:throw Error('未知美学运算 '+op);
  }
}
export async function predictTOPIQ(image){
  const {tf,values}=await(weights??=init().catch(e=>{weights=null;throw e;}));
  const sw=image.videoWidth||image.naturalWidth||image.width,sh=image.videoHeight||image.naturalHeight||image.height;
  const [w,h]=shapes.reduce((best,cur)=>Math.abs(Math.log(cur[0]/cur[1]*sh/sw))<Math.abs(Math.log(best[0]/best[1]*sh/sw))?cur:best);
  const {ops,uses}=await compiled(w+'x'+h),left={...uses},live=new Map();
  const rgb=travelPixels(image,w,h);
  live.set('image',tf.tidy(()=>tf.tensor3d(rgb,[h,w,3],'float32').div(255).transpose([2,0,1]).expandDims()));
  try{
    for(const [kind,id,names,attrs] of ops){
      const inputs=names.map(name=>!name?null:name.startsWith('w')?values[Number(name.slice(1))]:live.get(name));
      const out=tf.tidy(()=>execute(tf,kind,inputs,attrs));live.set(id,out);
      for(const k of names){if(k&&k in left&&!--left[k]){live.get(k).dispose();live.delete(k);}}
    }
    const [raw,features]=await Promise.all([live.get('mos').data(),live.get('features').data()]);
    return {mos:raw[0],features:new Float32Array(features),width:w,height:h,backend:tf.getBackend()};
  }finally{for(const t of live.values())t.dispose();}
}
