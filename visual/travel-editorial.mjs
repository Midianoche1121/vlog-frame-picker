import {surface} from "./scan-surfaces.mjs?edition=109";
import {readTensor} from "./scan-scheduling.mjs?edition=108";
import {loadSelectionReview} from "./selection-review.mjs?edition=109";
import {loadTravelDescriptor} from "./travel-descriptor.mjs?edition=109";
import {loadTravelAesthetic} from "./travel-aesthetic.mjs?edition=110";

// Compact, whitened scene embeddings let us compare framing and foreground across shots.
function viewProjector(spec, size){
  if(!spec)return null;
  const {centers,gamma,scales,bias,deviations}=spec;
  const rows=new Int8Array(Uint8Array.from(atob(spec.packed),s=>s.charCodeAt(0)).buffer);
  if(rows.length!==size*spec.size||[scales,bias,deviations].some(v=>v.length!==spec.size)||
    centers.some(row=>row.length!==spec.size))throw Error("旅行画面特征不完整");
  const gains=deviations.map(v=>1/Math.sqrt(v));
  return (vector,norm)=>{
    const z=new Float32Array(spec.size);
    let length=0;
    for(let i=0;i<z.length;i++){
      let value=0;
      const start=i*size;
      for(let j=0;j<size;j++)value+=vector[j]*rows[start+j];
      z[i]=(value*scales[i]/norm-bias[i])*gains[i];
      length+=z[i]*z[i];
    }
    length=Math.sqrt(length)||1;
    for(let i=0;i<z.length;i++)z[i]/=length;
    const radial=centers.map(row=>Math.exp(gamma*(row.reduce((sum,w,i)=>sum+w*z[i],0)-1)));
    return {radial,viewprint:Array.from(z,v=>Math.round(96*v))};
  };
}

let loading;
export function travelReviewer(){
  loading??=Promise.all([loadSelectionReview(),loadTravelDescriptor(),loadTravelAesthetic(),fetch(new URL("./travel-head.json?edition=100",import.meta.url)).then(response=>{
    if(!response.ok)throw Error("旅行选片模型读取失败");
    return response.json();
  })]).then(async([selectionReview,encode,score,spec])=>{
    const heads=Object.entries(spec.heads),album=spec.album;
    if(spec.version!==1||spec.size!==1024||heads.some(([,h])=>h.w.length!==spec.size||!(h.threshold>0&&h.threshold<1)))throw Error("旅行选片模型版本不匹配");
    if(!album||album.keys.some(key=>key!=="rating"&&!spec.heads[key])||
      [album.keep,album.reject].some(output=>output.w.length!==album.keys.length))throw Error("照片推荐模型不完整");
    const project=viewProjector(spec.projection,spec.size);
    if(heads.some(([,h])=>h.radial&&(!project||h.radial.length!==spec.projection.centers.length)))throw Error("照片比较模型不完整");
    const tf=globalThis.tf,response=await fetch(new URL("./travel-title.bin?edition=100",import.meta.url));
    if(!response.ok)throw Error("片头识别模型读取失败");
    const weights=new Float32Array(await response.arrayBuffer());
    const count=spec.title.layers.reduce((n,l)=>n+l.shape.reduce((a,b)=>a*b)+l.shape[3],0);
    if(weights.length!==count)throw Error("片头识别模型不完整");
    let offset=0;
    const title=spec.title.layers.map(({shape,stride})=>{
      const end=offset+shape.reduce((a,b)=>a*b),kernel=tf.tensor4d(weights.subarray(offset,end),shape);
      const bias=tf.tensor1d(weights.subarray(end,end+shape[3]));offset=end+shape[3];return {kernel,bias,stride};
    });
    return async images=>{
      if(!images.length)return [];
      const titleScores=tf.tidy(()=>{
        const rgb=tf.stack(images.map(im=>tf.browser.fromPixels(im))).toFloat().div(127.5).sub(1);
        let mask=tf.image.resizeBilinear(rgb.mul(tf.tensor1d([.299,.587,.114])).sum(3,true),[96,160],false,true);
        for(const [i,layer] of title.entries()){
          mask=tf.conv2d(mask.pad([[0,0],[1,1],[1,1],[0,0]]),layer.kernel,layer.stride,"valid").add(layer.bias);
          if(i<title.length-1)mask=mask.relu();
        }
        mask=tf.avgPool(mask.sigmoid().slice([0,2,2,0],[-1,8,16,1]),[2,5],[1,1],"valid").max([1,2,3]);
        return mask;
      });
      try{
        const [context,titles]=await Promise.all([encode(images),readTensor(titleScores)]);
        const features=context.descriptor;
        const [ratings,reviews]=await Promise.all([score(images,context),selectionReview(images,features,context.semantic)]);
        return images.map((_,i)=>{
          const vector=features.subarray(i*spec.size,(i+1)*spec.size);
          let norm=0;for(const v of vector)norm+=v*v;
          norm=Math.sqrt(norm)||1;
          const view=project?.(vector,norm);
          const result={rating:ratings[i],title:titles[i],review:reviews[i]};
          if(view)result.viewprint=view.viewprint;
          // Center each logit at its independently calibrated decision threshold.
          for(const [key,head] of heads){
            let sum=0;for(let j=0;j<vector.length;j++)sum+=vector[j]*head.w[j];
            const local=head.radial?head.radial.reduce((s,w,j)=>s+w*view.radial[j],0):0;
            const logit=sum/norm+local+head.b-Math.log(head.threshold/(1-head.threshold));
            result[key]=1/(1+Math.exp(-logit));
          }
          for(const [key,output] of [["albumKeep",album.keep],["albumReject",album.reject]]){
            const logit=album.keys.reduce((sum,feature,j)=>sum+result[feature]*output.w[j],output.b);
            result[key]=1/(1+Math.exp(-logit));
          }
          return result;
        });
      }finally{titleScores.dispose();}
    };
  }).catch(error=>{loading=null;throw error;});
  return loading;
}

// Each crop is resized in the same RGB space as the pooled features used during training.
// Batch unique rectangles so a full-width view need not be measured a second time.
const measuredImages=new WeakMap();
export async function measureViews(review,image,asset,rects,known){
  let cached=measuredImages.get(image);
  if(!cached||cached.review!==review||cached.width!==asset.width||cached.height!==asset.height){cached={review,width:asset.width,height:asset.height,results:new Map()};measuredImages.set(image,cached);}
  const results=cached.results,unique=new Map(),full=[0,0,asset.width,asset.height].join("/");
  if(known)results.set(full,known);
  for(const rect of rects){
    const key=[rect.x,rect.y,rect.w,rect.h].join("/");
    if(!results.has(key))unique.set(key,rect);
  }
  const entries=[...unique],sx=image.width/asset.width,sy=image.height/asset.height;
  for(let offset=0;offset<entries.length;offset+=4){
    const batch=entries.slice(offset,offset+4),images=batch.map(([,r])=>{
      const c=surface();c.width=c.height=224;
      const ctx=c.getContext("2d",{alpha:false});ctx.imageSmoothingQuality="high";
      ctx.drawImage(image,r.x*sx,r.y*sy,r.w*sx,r.h*sy,0,0,224,224);return c;
    });
    try{const scores=await review(images);batch.forEach(([key],i)=>results.set(key,scores[i]));}
    finally{for(const c of images)c.width=c.height=1;}
  }
  return rects.map(r=>results.get([r.x,r.y,r.w,r.h].join("/")));
}

const activityObjects=new Set(["boat","horse","surfboard","skis","snowboard","kite","sports ball","skateboard","bicycle","frisbee"]);
const watersideStructures=new Set(["lock_chamber","aqueduct","viaduct","bridge","canal/urban","dam","moat/water","promenade","harbor"]);
const area=b=>b.w*b.h;
export function travelSubject(original,scene,boxes,signal,proof){
  if(!signal||original.semanticSubject||original.genre==="food"||proof?.damaged)return original;
  // A sustained deliberate portrait keeps its own framing and head checks.
  if(original.genre==="portrait"&&proof?.accepted&&(proof.face||proof.environmental))return original;
  const people=boxes.filter(b=>b.label==="person"&&area(b)>.003);
  const large=people.some(p=>area(p)>.46);
  const action=boxes.some(b=>activityObjects.has(b.label)&&area(b)>.014);
  const activity=people.length>0&&(action||people.length>1||signal.documentary>=.55);
  if(activity&&!large&&signal.documentary>=(action ? .23 : .45)&&signal.food<.62){
    return {genre:"documentary",confidence:Math.max(.48,signal.documentary),people:[],evidence:"旅行中的人物与活动",action};
  }
  const posedGroup=people.filter(p=>area(p)>.008&&area(p)<.28&&p.x>.005&&p.x+p.w<.995);
  if(posedGroup.length>=2&&!large&&signal.storyIntent>.53&&signal.food<.50&&
    (signal.documentary>.24||signal.portraitIntent>.58)){
    return {genre:"documentary",confidence:Math.max(.46,signal.storyIntent),people:[],action:true,
      evidence:"同一场景中的人物互动",candidateOnly:signal.documentary<.24};
  }
  if(original.genre==="portrait"&&proof?.stable&&!proof.closed&&!proof.incidental&&
    signal.storyIntent>.52&&signal.portraitIntent>.44&&people.some(p=>area(p)<.25)){
    return {genre:"documentary",confidence:signal.storyIntent,people:[],candidateOnly:true,evidence:"人物与周围环境"};
  }
  if(original.genre==="portrait"||large)return original;
  const tableware=boxes.filter(b=>["bowl","wine glass","cup"].includes(b.label)&&area(b)>.065).sort((a,b)=>area(b)-area(a))[0];
  if(original.genre==="other"&&tableware&&signal.food>.64&&!people.some(p=>area(p)>area(tableware)*3))
    return {genre:"food",dish:{dish:tableware},confidence:signal.food,people:[],evidence:"餐桌上的食物"};
  const wildlife=boxes.filter(b=>["bird","cat","dog","horse","cow","sheep","elephant","bear","zebra","giraffe","airplane"].includes(b.label)&&b.score>.52&&area(b)>.018&&area(b)<.70)
    .sort((a,b)=>b.score*area(b)-a.score*area(a))[0];
  if(wildlife&&signal.keep>.30&&!people.length&&signal.food<.32)
    return {genre:"detail",subject:wildlife,confidence:wildlife.score,people:[],evidence:"旅途中拍到的主体"};
  if(original.genre==="other"&&!people.length&&signal.food<.30&&signal.placeIntent>.47&&signal.city>.18){
    const nearby=(scene.sceneLabels||[]).slice(0,4).filter(r=>watersideStructures.has(r.label));
    const support=nearby.reduce((sum,r)=>sum+r.score,0);
    if(nearby.length>=2&&support>.48)return {genre:"city",confidence:support,people:[],evidence:"水岸建筑与城市景观"};
  }
  if(original.genre==="other"&&signal.landmarkIntent>.72&&signal.city>.40&&signal.placeIntent>.46&&signal.food<.34)
    return {genre:"city",confidence:Math.min(signal.landmarkIntent,Math.max(.46,signal.city)),people:[],evidence:"城市建筑与街景"};
  if(original.genre==="other"&&signal.landscape>.44&&signal.food<.38&&Math.max(signal.sunset,signal.night)>.39)
    return {genre:"landscape",confidence:signal.landscape,people:[],evidence:signal.sunset>signal.night?"暮色风景":"夜间风景"};
  if(original.genre==="other"&&!people.length&&signal.detail>.56&&signal.keep>.42&&signal.food<.4)
    return {genre:"detail",confidence:signal.detail,people:[],evidence:"旅行细节"};
  if(original.genre==="other"&&!people.length&&signal.detailIntent>.67&&signal.food<.33&&signal.keep>.31)
    return {genre:"detail",confidence:signal.detailIntent,people:[],candidateOnly:signal.detail<.36,evidence:"具有独立主体的旅行细节"};
  return original;
}

export function lightingLandscape(source,crop,boxes){
  if(!source||!crop||boxes.some(b=>b.label==="person"&&area(b)>.22))return false;
  return Math.min(source.landscape,crop.landscape)>.40&&Math.max(crop.night,crop.sunset)>.47&&
    crop.food<.31&&crop.reject<.64;
}
