import {loadTravelVision} from "./travel-vision.mjs?edition=109";
import {semanticScorer} from "./subject-semantics.mjs?edition=101";
import {feedbackScorer} from "./selection-feedback.mjs?edition=101";
let loading;
const sigmoid=n=>1/(1+Math.exp(-Math.max(-40,Math.min(40,n))));
export function loadSelectionReview(){
 loading??=Promise.all([loadTravelVision(),...["selection-linear.json","selection-reasons.json","selection-first-use.json","subject-semantics.json","selection-feedback.json"].map(async name=>{
  const r=await fetch(new URL("./"+name+"?edition="+(name==="selection-feedback.json"?"101":"100"),import.meta.url));if(!r.ok)throw Error("选片模型读取失败");return r.json();
 })]).then(([vision,linear,model,firstUse,semanticModel,feedbackModel])=>{
  const semantic=semanticScorer(semanticModel),feedback=feedbackScorer(feedbackModel);
  if(linear.width!==1792||firstUse.width!==1792||model.width!==1792||model.outputs[0]!=="admission")throw Error("选片模型版本不匹配");
  const first=model.w1.map(r=>Float32Array.from(r)),last=model.w2.map(r=>Float32Array.from(r));
  return async (images,descriptor,semanticVectors)=>{
   const features=semanticVectors??await vision.encode(images);
   return features.map((sig,i)=>{
    const old=descriptor.subarray(i*1024,(i+1)*1024);let norm=0;for(const v of old)norm+=v*v;norm=Math.sqrt(norm)||1;
    const x=new Float32Array(1792);
    for(let j=0;j<1024;j++)x[j]=old[j]/norm/Math.SQRT2;
    for(let j=0;j<768;j++)x[j+1024]=sig[j]/Math.SQRT2;
    let lg=linear.b;for(let j=0;j<x.length;j++)lg+=linear.w[j]*x[j];
    const hidden=first.map((row,k)=>{let z=model.b1[k];for(let j=0;j<x.length;j++)z+=row[j]*x[j];return Math.max(0,z);});
    const values=last.map((row,k)=>{let z=model.b2[k];for(let j=0;j<hidden.length;j++)z+=row[j]*hidden[j];return sigmoid(z);});
    const out=Object.fromEntries(model.outputs.map((name,k)=>[name,values[k]]));
    // Admission is trained on the same poster-to-crop input used in this browser.
    // Auxiliary reasons rank; they are not blanket topic vetoes.
    const correction=feedback(x);
    out.peopleObstructionEvidence=correction.peopleObstructionEvidence;
    out.updatedAdmission=sigmoid(lg+correction.admission);
    out.firstUse=sigmoid(x.reduce((s,v,j)=>s+firstUse.w[j]*v,firstUse.b)+correction.firstUse);
    out.semantics=semantic(sig);
    out.admission=out.updatedAdmission;out.version="reason-aware-9";out.score=.8*out.admission+.2*out.rank-.12*out.weakSubject;
    out.threshold=.85;
    out.contentprint=Array.from({length:192},(_,j)=>Math.round(sig[j*4]*256));
    if(globalThis.__selectionFeatureCollector)out.__feature=globalThis.__selectionFeatureCollector(x);
    return out;
   });
  };
 }).catch(e=>{loading=null;throw e;});
 return loading;
}
