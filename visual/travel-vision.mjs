import {tensorRuntime} from "./model.mjs?edition=101";
let loading;
const root=new URL("./vendor/travel-vision/",import.meta.url);
export function loadTravelVision(){
 loading??=(async()=>{
  const tf=await tensorRuntime();
  const response=await fetch(new URL("weights.json",root));
  if(!response.ok)throw Error("旅行画面模型读取失败");
  const spec=await response.json();
  if(spec.version!==1||spec.size!==768)throw Error("旅行画面模型版本不匹配");
  const parts=[];
  for(let i=0;i<spec.shards.length;i+=4){
   parts.push(...await Promise.all(spec.shards.slice(i,i+4).map(async s=>{
    const r=await fetch(new URL(s.name,root));if(!r.ok)throw Error("旅行画面模型文件缺失");
    const b=await r.arrayBuffer();if(b.byteLength!==s.bytes)throw Error("旅行画面模型文件不完整");return b;
   })));
  }
  const all=new Uint8Array(spec.bytes);let at=0;
  for(const p of parts){all.set(new Uint8Array(p),at);at+=p.byteLength;}
  const weights={};
  for(const [name,s] of Object.entries(spec.weights)){
   const n=s.shape.reduce((a,b)=>a*b,1);let values;
   if(s.dtype==="i8"){
    const q=new Int8Array(all.buffer,s.offset,n),scales=new Float32Array(all.buffer,s.scale_offset,s.shape[0]);
    const width=n/s.shape[0];values=new Float32Array(n);
    for(let i=0;i<n;i++)values[i]=q[i]*scales[Math.floor(i/width)];
   }else values=new Float32Array(all.buffer,s.offset,n);
   weights[name]=tf.tensor(values,s.shape,"float32");
  }
  const patch=weights["embeddings.patch_embedding.weight"].transpose([2,3,1,0]);
  weights["embeddings.patch_embedding.weight"].dispose();weights["embeddings.patch_embedding.weight"]=patch;
  const h="head.attention.";
  for(const suffix of ["weight","bias"]){
   const v=weights[h+"in_proj_"+suffix],xs=tf.split(v,3,0);
   for(let i=0;i<3;i++)weights[h+["q","k","v"][i]+"."+suffix]=xs[i];
   v.dispose();delete weights[h+"in_proj_"+suffix];
  }
  const W=n=>{if(!weights[n])throw Error("视觉模型参数缺失："+n);return weights[n];};
  const dense=(x,n)=>{
   const shape=x.shape,flat=x.reshape([-1,shape.at(-1)]);
   return tf.matMul(flat,W(n+".weight"),false,true).add(W(n+".bias")).reshape([...shape.slice(0,-1),W(n+".bias").shape[0]]);
  };
  const norm=(x,n)=>{
   const {mean,variance}=tf.moments(x,-1,true);
   return x.sub(mean).mul(tf.rsqrt(variance.add(spec.eps))).mul(W(n+".weight")).add(W(n+".bias"));
  };
  const gelu=x=>x.mul(.5).mul(x.add(x.pow(3).mul(.044715)).mul(.7978845608028654).tanh().add(1));
  const mlp=(x,n)=>dense(gelu(dense(x,n+".fc1")),n+".fc2");
  const attend=(q,k,v)=>{
   const b=q.shape[0],qn=q.shape[1],kn=k.shape[1],heads=spec.heads,d=spec.size/heads;
   q=q.reshape([b,qn,heads,d]).transpose([0,2,1,3]);
   k=k.reshape([b,kn,heads,d]).transpose([0,2,1,3]);
   v=v.reshape([b,kn,heads,d]).transpose([0,2,1,3]);
   const scores=tf.matMul(q,k,false,true).mul(1/Math.sqrt(d)).softmax(-1);
   return tf.matMul(scores,v).transpose([0,2,1,3]).reshape([b,qn,spec.size]);
  };
  let busy=Promise.resolve();
  async function inference(inputs,{pixels=false}={}){
   let x;
   try{
    x=tf.tidy(()=>{
     const im=pixels?tf.tensor4d(inputs.data,inputs.shape).toFloat():tf.stack(inputs.map(i=>{
      const p=tf.browser.fromPixels(i);return p.shape[0]===224&&p.shape[1]===224?p:tf.image.resizeBilinear(p,[224,224],false,true);
     })).toFloat();
     const rgb=im.div(127.5).sub(1);
     return tf.conv2d(rgb,W("embeddings.patch_embedding.weight"),16,"valid")
       .add(W("embeddings.patch_embedding.bias")).reshape([-1,196,768]).add(W("embeddings.position_embedding.weight"));
    });
    for(let i=0;i<spec.layers;i++){
     const old=x,n="encoder.layers."+i;
     x=tf.tidy(()=>{
      const y=norm(old,n+".layer_norm1"),a=attend(dense(y,n+".self_attn.q_proj"),dense(y,n+".self_attn.k_proj"),dense(y,n+".self_attn.v_proj"));
      const z=old.add(dense(a,n+".self_attn.out_proj"));
      return z.add(mlp(norm(z,n+".layer_norm2"),n+".mlp"));
     });old.dispose();
    }
    const result=tf.tidy(()=>{
     const z=norm(x,"post_layernorm"),probe=W("head.probe").tile([z.shape[0],1,1]);
     const a=attend(dense(probe,h+"q"),dense(z,h+"k"),dense(z,h+"v"));
     const residual=dense(a,h+"out_proj");
     const f=residual.add(mlp(norm(residual,"head.layernorm"),"head.mlp")).reshape([-1,768]);
     return f.div(f.square().sum(1,true).sqrt().maximum(1e-12));
    });
    try{return await result.array();}finally{result.dispose();}
   }finally{x?.dispose();}
  }
  return {spec,backend:tf.getBackend(),encode(inputs,options){
   const run=busy.then(()=>inference(inputs,options));busy=run.catch(()=>{});return run;
  }};
 })().catch(e=>{loading=null;throw e;});
 return loading;
}
