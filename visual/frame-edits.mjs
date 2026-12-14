import {surface} from "./scan-surfaces.mjs?edition=109";
import {readTensor} from "./scan-scheduling.mjs?edition=108";
import {tensorRuntime} from "./model.mjs?edition=109";
import {acquireVideo,sampleNeighbors} from "./video-io.mjs?edition=109";

function canvas(width,height){
  const c=surface();
  c.width=width;c.height=height;
  return c.getContext("2d",{alpha:false,willReadFrequently:true});
}
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const sigmoid=x=>1/(1+Math.exp(-x));
export function insetFeatures(ctx){
  const {width:w,height:h}=ctx.canvas;
  let rgba=ctx.getImageData(0,0,w,h).data;
  const dx=new Float32Array(w),dy=new Float32Array(h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4;
    if(Math.max(rgba[i],rgba[i+1],rgba[i+2])<15){dx[x]++;dy[y]++;}
  }
  function border(a,samples,reverse){
    const max=Math.floor(a.length/8);
    let k=0;while(k<max&&a[reverse?a.length-1-k:k]/samples>.965)k++;
    return k;
  }
  const left=border(dx,h,false),right=border(dx,h,true),top=border(dy,w,false),bottom=border(dy,w,true);
  if(left||right||top||bottom){
    const inner=canvas(w,h);
    inner.drawImage(ctx.canvas,left,top,w-left-right,h-top-bottom,0,0,w,h);
    rgba=inner.getImageData(0,0,w,h).data;
    inner.canvas.width=inner.canvas.height=1;
  }
  const y0=Math.round(.15*h),y1=Math.round(.82*h),n=y1-y0;
  const gray=new Float32Array(w*h);
  for(let i=0;i<gray.length;i++)gray[i]=(rgba[4*i]+rgba[4*i+1]+rgba[4*i+2])/3;
  const profile=new Float32Array(w-2),cols=new Float32Array(w-1),votes=new Float32Array(w-1);
  for(let y=y0;y<y1;y++)for(let x=0;x<w-1;x++){
    const i=y*w+x,step=Math.abs(gray[i+1]-gray[i]);
    cols[x]+=step/n;if(step>15)votes[x]+=1/n;
    if(x>0&&y>y0&&y<y1-1)profile[x-1]+=Math.abs(4*gray[i]-gray[i-1]-gray[i+1]-gray[i-w]-gray[i+w])/(n-2);
  }
  const bounds=[0,.12,.24,.36,.64,.76,.88,1].map(n=>Math.round(n*profile.length));
  const z=bounds.slice(1).map((end,i)=>mean(profile.subarray(bounds[i],end)));
  const outer=(z[0]+z[6])/2;
  z.push(Math.max(z[0],z[6])/(z[3]+1),outer/(z[3]+1),z[3]/(outer+1));
  for(const reverse of [false,true]){
    const line=reverse?Float32Array.from(cols).reverse():cols;
    const vote=reverse?Float32Array.from(votes).reverse():votes;
    let peak=-1,pick=[0,0,0];
    for(let i=Math.round(.05*w);i<Math.round(.44*w);i++){
      const local=Array.from(line.subarray(i-4,i+5)).sort((a,b)=>a-b);
      const ratio=line[i]/(1+local[4]),score=ratio*(.15+vote[i]);
      if(score>peak){peak=score;pick=[ratio,vote[i],i/w];}
    }
    z.push(...pick);
  }
  z.push(Math.abs(z[12]-z[15]),Math.min(z[11],z[14]),Math.min(z[10],z[13]));
  return z;
}
function treeRisk(model,z){
  let sum=model.base;
  for(const tree of model.trees){
    let node=tree[0];
    while(node[0]>=0)node=tree[z[node[0]]<=node[1]?node[2]:node[3]];
    sum+=model.rate*node[4];
  }
  return sigmoid(sum);
}
async function resource(name,type){
  const response=await fetch(new URL(name,import.meta.url));
  if(!response.ok)throw Error("画面筛选模型读取失败");
  return response[type]();
}
let loading;
export function editReviewer(){
  loading??=Promise.all([resource("frame-edits.json","json"),resource("frame-edits.bin","arrayBuffer"),resource("inset-model.json","json"),tensorRuntime()])
    .then(([spec,raw,insets])=>{
      const tf=globalThis.tf,weights=new Float32Array(raw);
      let offset=0;
      function param(shape){
        const count=shape.reduce((a,b)=>a*b,1);
        const result=tf.tensor(weights.subarray(offset,offset+count),shape);
        offset+=count;return result;
      }
      const layers=spec.layers.map(shape=>({w:param(shape),b:param([shape[3]])}));
      const head=param([5*9*48,4]),bias=param([4]);
      if(offset!==weights.length)throw Error("画面筛选模型不完整");
      return async image=>{
        const ctx=canvas(spec.width,spec.height);
        ctx.imageSmoothingQuality="high";
        ctx.drawImage(image,0,0,spec.width,spec.height);
        const structure=insetFeatures(ctx);
        const framed=structure[3]>7.5&&structure[7]<.43&&Math.max(structure[1],structure[5])/(1+structure[3])<.40&&
          structure[16]<.055&&structure[17]>.20&&structure[18]>1.36;
        const insetStructure=framed||treeRisk(insets,structure)>=insets.threshold;
        const prob=tf.tidy(()=>{
          let x=tf.browser.fromPixels(ctx.canvas).toFloat().div(127.5).sub(1).expandDims();
          for(const l of layers)x=tf.conv2d(x.pad([[0,0],[1,1],[1,1],[0,0]]),l.w,2,"valid").add(l.b).relu();
          return tf.softmax(x.reshape([1,-1]).matMul(head).add(bias));
        });
        try{
          const p=await readTensor(prob);
          if(p[1]>=spec.thresholds[0]||p[1]>.75&&insetStructure)return "inset";
          if(p[2]>=(spec.confirmationTitleThreshold??spec.thresholds[1]))return "title";
          return null;
        }finally{prob.dispose();ctx.canvas.width=ctx.canvas.height=1;}
      };
    }).catch(e=>{loading=null;throw e;});
  return loading;
}
function sample(ctx,image){
  ctx.drawImage(image,0,0,40,24);
  const data=ctx.getImageData(2,2,36,19).data;
  const v=new Float32Array(36*19*3),means=[0,0,0];
  for(let i=0;i<v.length;i++){
    const channel=i%3;
    v[i]=data[Math.floor(i/3)*4+channel]/255;
    means[channel]+=v[i]/(36*19);
  }
  for(let i=0;i<v.length;i++)v[i]-=means[i%3];
  return v;
}
export function dissolved(a,c,b){
  let dot=0,squared=0;
  for(let i=0;i<c.length;i++){
    const d=b[i]-a[i];dot+=(c[i]-a[i])*d;squared+=d*d;
  }
  const amplitude=Math.sqrt(squared/c.length),alpha=dot/Math.max(1e-9,squared);
  if(amplitude<.075||alpha<.14||alpha>.86)return false;
  let residual=0,da=0,db=0,grad=0,ga=0,gb=0;
  for(let i=0;i<c.length;i++){
    const r=c[i]-a[i]-alpha*(b[i]-a[i]);
    residual+=Math.abs(r);da+=Math.abs(c[i]-a[i]);db+=Math.abs(c[i]-b[i]);
    if(Math.floor(i/3)%36===35)continue;
    const j=i+3;
    grad+=Math.abs(r-(c[j]-a[j]-alpha*(b[j]-a[j])));
    ga+=Math.abs((c[i]-c[j])-(a[i]-a[j]));
    gb+=Math.abs((c[i]-c[j])-(b[i]-b[j]));
  }
  const error=residual/Math.max(1e-6,Math.min(da,db)),edgeError=grad/Math.max(1e-6,Math.min(ga,gb));
  return (error<.43||amplitude>.14&&error<.56)&&edgeError<.91;
}
export function transitionReviewer(asset,signal){
  let ctx,unavailable=false;
  return {
    async test(image,time){
      if(!asset.url||time<.44||time+.44>=asset.duration||unavailable)return false;
      let reader;
      try{
        reader=await acquireVideo(asset,signal);
        const {video}=reader;
        ctx??=canvas(40,24);
        ctx.imageSmoothingQuality="high";
        const current=sample(ctx,image);
        const [before,after]=await sampleNeighbors(video,[time-.42,time+.42],signal,frame=>sample(ctx,frame));
        return dissolved(before,current,after);
      }catch(error){signal.throwIfAborted();unavailable=true;return false;}
      finally{reader?.release();}
    },
    close(){if(ctx)ctx.canvas.width=ctx.canvas.height=1;}
  };
}
