import {surface} from "./scan-surfaces.mjs?edition=109";
import {loadTravelVision} from "./travel-vision.mjs?edition=109";
let head;

function loadHead(){
  head ??= fetch(new URL("./subject-diagram-head.json", import.meta.url))
    .then(async response=>{
      if(!response.ok)throw Error("讲解图复核参数加载失败");
      const spec=await response.json();
      if(spec.dim!==768||["w","full","center","edge"].some(k=>spec[k]?.length!==spec.dim||!spec[k].every(Number.isFinite))||
         spec.prompts?.length!==9||spec.prompts.some(p=>p.length!==spec.dim||!p.every(Number.isFinite))||
         [spec.b,spec.localBias,spec.threshold,spec.prefilter,spec.semanticWeight,spec.localGain].some(v=>!Number.isFinite(v)))throw Error("讲解图复核参数不完整");
      return spec;
    }).catch(error=>{head=undefined;throw error;});
  return head;
}

export function diagramLogit(weights,bias,vector){
  if(vector?.length!==weights.length)throw Error("缺少裁图的视觉特征");
  let squared=0,score=0;
  for(let j=0;j<weights.length;j++){
    squared+=vector[j]*vector[j];
    score+=vector[j]*weights[j];
  }
  if(!Number.isFinite(score)||!Number.isFinite(squared)||squared<=0)throw Error("裁图视觉特征不完整");
  return score/Math.sqrt(squared)+bias;
}

function semanticMargin(spec,vector){
  const scores=spec.prompts.map(weights=>diagramLogit(weights,0,vector));
  return Math.max(...scores.slice(0,spec.positivePrompts))-Math.max(...scores.slice(spec.positivePrompts));
}

function square(){
  const canvas=surface();canvas.width=canvas.height=224;
  const ctx=canvas.getContext("2d",{alpha:false});ctx.imageSmoothingQuality="high";
  return [canvas,ctx];
}
function views(image){
  const [src,draw]=square(),[center,mid]=square(),[edge,outer]=square();
  try{
    draw.drawImage(image,0,0,224,224);
    mid.drawImage(src,39,32,146,149,0,0,224,224);
    for(let i=0;i<4;i++){
      const x=i%2*168,y=Math.floor(i/2)*112;
      outer.drawImage(src,x,y,56,112,i%2*112,y,112,112);
    }
  }finally{src.width=src.height=1;}
  return [center,edge];
}

export async function reviewSubjectBlocks(rows){
  const spec=await loadHead();
  const flags=rows.map(()=>false);
  const missing=rows.filter(row=>!row.categoryEmbedding);
  if(missing.length){
    const encoder=await loadTravelVision();
    const vectors=await encoder.encode(missing.map(row=>row.image));
    missing.forEach((row,i)=>{row.categoryEmbedding=vectors[i];});
  }
  const wanted=rows.flatMap((row,i)=>diagramLogit(spec.w,spec.b,row.categoryEmbedding)>=spec.prefilter?[i]:[]);
  if(!wanted.length)return flags;
  const vision=await loadTravelVision();
  for(const i of wanted){
    const pair=views(rows[i].image);
    try{
      const [center,edges]=await vision.encode(pair);
      const local=diagramLogit(spec.full,spec.localBias,rows[i].categoryEmbedding)+
        diagramLogit(spec.center,0,center)+diagramLogit(spec.edge,0,edges);
      const both=Math.min(semanticMargin(spec,rows[i].categoryEmbedding),semanticMargin(spec,center));
      const delta=Math.min(.03,Math.max(-.03,both-semanticMargin(spec,edges)));
      flags[i]=local+spec.semanticWeight*both+spec.localGain*delta>=spec.threshold;
    }finally{for(const image of pair)image.width=image.height=1;}
  }
  return flags;
}
