import {loadPhotoSemantics} from "./photo-semantic.mjs?edition=109";
import {loadTravelVision} from "./travel-vision.mjs?edition=109";
import {foodSubjectReviewer} from "./food-subject.mjs";

let classifier;
function loadReviewer(){
  classifier??=fetch(new URL("./vendor/scene-semantic/food-subject.json",import.meta.url))
    .then(async response=>{
      if(!response.ok)throw Error("餐食主体复核参数暂未能载入");
      return foodSubjectReviewer(await response.json());
    }).catch(error=>{classifier=null;throw error;});
  return classifier;
}
export async function reviewFinalFood(batch){
  const flags=Array(batch.length).fill(false);
  const positions=batch.flatMap((row,i)=>row.genre==="food"?[i]:[]);
  if(!positions.length)return flags;
  const [semantic,vision,assess]=await Promise.all([loadPhotoSemantics(),loadTravelVision(),loadReviewer()]);
  for(const i of positions){
    const crop=batch[i].image;
    const food=await semantic.inspectFood(crop,{regions:true});
    if(food?.source!=="local-food-model")continue;
    const embedding=batch[i].categoryEmbedding??(await vision.encode([crop]))[0];
    flags[i]=assess(embedding)?.conflict===true;
  }
  return flags;
}
