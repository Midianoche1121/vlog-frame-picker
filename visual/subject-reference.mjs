let model;
export function prepareReferences(spec){
  const dimension=spec.models[0].w.length;
  const packed=Int8Array.from(atob(spec.references),c=>c.charCodeAt(0));
  if(packed.length!==spec.source.length*dimension||spec.labels.length!==spec.source.length)throw Error("题材样例参数不完整");
  const references=spec.labels.map((labels,i)=>{
    const weights=packed.subarray(i*dimension,(i+1)*dimension);
    let sum=0;
    for(const w of weights)sum+=w*w;
    return {labels,weights,source:spec.source[i],norm:Math.sqrt(sum)||1};
  });
  return {...spec,references,sourceCount:Math.max(...spec.source)+1};
}
export function loadReferences(){
  model??=fetch(new URL("./reference-head.json",import.meta.url)).then(async response=>{
    if(!response.ok)throw Error("题材样例参数未载入");
    return prepareReferences(await response.json());
  }).catch(error=>{model=null;throw error;});
  return model;
}
export function supportedSubject(spec,vector,previous){
  if(!vector||!spec.classes.includes(previous)||previous==="portrait"||previous==="food")return previous;
  let sum=0;
  for(const v of vector)sum+=v*v;
  if(!Number.isFinite(sum)||sum<=0)return previous;
  const norm=Math.sqrt(sum);
  const probability=spec.models.map(({w,b})=>{
    let dot=0;
    for(let j=0;j<w.length;j++)dot+=w[j]*vector[j];
    return 1/(1+Math.exp(-(dot/norm+b)));
  });
  const [a,b]=probability.map((p,i)=>({p,i})).sort((l,r)=>r.p-l.p);
  const predicted=spec.classes[a.i];
  const [minimum,lead,agreement,margin]=spec.rule;
  if(predicted===previous||a.p<minimum||a.p-b.p<lead||!["portrait","food","detail"].includes(predicted)
      ||(predicted==="detail"&&previous!=="other"))return previous;
  const evidence=Array.from({length:spec.sourceCount},()=>Array(probability.length).fill(-1));
  for(const r of spec.references){
    let dot=0;
    for(let j=0;j<vector.length;j++)dot+=vector[j]*r.weights[j];
    const cosine=dot/(norm*r.norm);
    for(let i=0;i<probability.length;i++){
      if((r.labels&(1<<i))!==0)evidence[r.source][i]=Math.max(evidence[r.source][i],cosine);
    }
  }
  const support=probability.map((_,i)=>{
    const sorted=evidence.map(row=>row[i]).sort((a,b)=>b-a);
    return (sorted[0]+sorted[1])/2;
  });
  if(support[a.i]>=agreement&&support[a.i]-support[spec.classes.indexOf(previous)]>=margin&&support[a.i]>=Math.max(...support)-.025)return predicted;
  return previous;
}
export function placeSubject(head,vector,prior){
  if((prior!=="city"&&prior!=="landscape")||vector?.length!==head?.w?.length)return prior;
  let dot=0,norm=0;
  for(let j=0;j<vector.length;j++){dot+=vector[j]*head.w[j];norm+=vector[j]*vector[j];}
  if(!Number.isFinite(norm)||norm<=0)return prior;
  const prob=1/(1+Math.exp(-(head.b+dot/Math.sqrt(norm))));
  return prob>=head.threshold?"city":prob<=1-head.threshold?"landscape":prior;
}
