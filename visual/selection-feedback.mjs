// A bounded correction learned from confirmed photo examples.
// Admission cannot increase. Explicit reason evidence is separate and is zero
// outside its visual support; it is not a general probability of obstruction.
export function feedbackScorer(model){
 const n=model.anchorCount,w=model.width;
 if(model.encoding!=="row-scaled-int16-le"||w!==1792||!Number.isInteger(n)||n<1||n>1024||
   !(model.radius>0&&model.radius<1)||model.power!==2||model.scales.length!==n||
   ["admission","first_use",...(model.heads?.people_obstruction?["people_obstruction"]:[])].some(k=>model.heads[k]?.length!==n||model.heads[k].some(v=>!Number.isFinite(v))))
  throw Error("选片校准模型不完整");
 const bytes=Uint8Array.from(atob(model.packed),c=>c.charCodeAt(0));
 if(bytes.length!==n*w*2)throw Error("选片校准数据不完整");
 const data=new DataView(bytes.buffer),anchors=[];
 for(let i=0;i<n;i++){
  const a=new Float32Array(w);let norm=0;
  for(let j=0;j<w;j++){a[j]=data.getInt16((i*w+j)*2,true)*model.scales[i];norm+=a[j]*a[j];}
  norm=Math.sqrt(norm);if(!(norm>0&&Number.isFinite(norm)))throw Error("选片校准特征无效");
  for(let j=0;j<w;j++)a[j]/=norm;anchors.push(a);
 }
 return x=>{
  let norm=0;for(const v of x)norm+=v*v;norm=Math.sqrt(norm)||1;
  let admission=0,firstUse=0,peopleObstructionEvidence=0,nearest=-1;
  for(let i=0;i<n;i++){
   let cos=0;const a=anchors[i];for(let j=0;j<w;j++)cos+=a[j]*x[j];cos/=norm;
   nearest=Math.max(nearest,cos);
   const k=Math.max(0,(cos-model.radius)/(1-model.radius))**model.power;
   admission+=k*model.heads.admission[i];firstUse+=k*model.heads.first_use[i];
   if(model.heads.people_obstruction)peopleObstructionEvidence+=k*model.heads.people_obstruction[i];
  }
  return {admission:Math.min(0,admission),firstUse:Math.min(0,firstUse),peopleObstructionEvidence:Math.max(0,Math.min(1,peopleObstructionEvidence)),nearest};
 };
}
