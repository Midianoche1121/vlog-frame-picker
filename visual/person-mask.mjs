import {readTensor} from "./scan-scheduling.mjs?edition=108";
import {tensorRuntime} from "./model.mjs?edition=109";

let loading;
export function loadPersonMask(){
  loading??=tensorRuntime().then(tf=>tf.loadGraphModel(new URL("vendor/body-pix/model.json",import.meta.url).href))
    .catch(error=>{loading=null;throw error;});
  return loading;
}

function segmentationInput(tf,image){
  const w=image.videoWidth||image.width,h=image.videoHeight||image.height;
  const scale=384/Math.max(w,h),aligned=n=>Math.max(33,16*Math.round((n*scale-1)/16)+1);
  return tf.image.resizeBilinear(tf.browser.fromPixels(image),[aligned(h),aligned(w)],true)
    .toFloat().div(127.5).sub(1).expandDims();
}

// Run BodyPix's person segmentation head once per frame. Keep the source
// aspect ratio so a single mask measures all five real crop windows.
export async function personMask(image,model){
  if(!model)return null;
  const tf=globalThis.tf;
  const logits=tf.tidy(()=>model.execute(segmentationInput(tf,image),"float_segments").squeeze([0,3]));
  try{
    const [height,width]=logits.shape;
    return {width,height,values:await readTensor(logits)};
  }finally{logits.dispose();}
}

// BodyPix channels 0 and 1 describe the two halves of the head. Check the
// source image, inside this person's upper body, when a tight body enters at
// an edge and the face detector supplies no reliable anatomical landmarks.
export async function hasHeadParts(image,model,body){
  if(!model)return false;
  const tf=globalThis.tf;
  const mask=tf.tidy(()=>{
    const [person,parts]=model.execute(segmentationInput(tf,image),["float_segments","float_part_heatmaps"]);
    return parts.argMax(3).less(2).logicalAnd(person.squeeze([3]).greater(.4)).squeeze([0]);
  });
  try{
    const [height,width]=mask.shape,values=await readTensor(mask);
    const left=Math.max(0,Math.floor(body.x*width)),right=Math.min(width,(body.x+body.w)*width);
    const top=Math.max(0,Math.floor(body.y*height)),bottom=Math.min(height,(body.y+.48*body.h)*height);
    let count=0;
    for(let y=top;y<bottom;y++)for(let x=left;x<right;x++)if(values[y*width+x]&&++count>=2)return true;
    return false;
  }finally{mask.dispose();}
}

// Each mask sample represents a source-image tile. Weight partially covered
// tiles at crop boundaries, particularly for a narrow plate or a small face.
export function personCoverage(mask,rect){
  if(!mask||!rect?.w||!rect.h)return 0;
  const {width,height,values}=mask,left=Math.max(0,rect.x*width),top=Math.max(0,rect.y*height);
  const right=Math.min(width,(rect.x+rect.w)*width),bottom=Math.min(height,(rect.y+rect.h)*height);
  if(left>=right||top>=bottom)return 0;
  let covered=0;
  for(let y=Math.floor(top);y<Math.ceil(bottom);y++){
    for(let x=Math.floor(left);x<Math.ceil(right);x++){
      if(values[y*width+x]<.4)continue;
      covered+=(Math.min(right,x+1)-Math.max(left,x))*(Math.min(bottom,y+1)-Math.max(top,y));
    }
  }
  return covered/((right-left)*(bottom-top));
}

export function foregroundObstructs(genre,mask,rect,dish){
  const total=personCoverage(mask,rect);
  if(genre==="landscape"){
    if(total>.25)return true;
    if(total<.035)return false;
    const foot=personCoverage(mask,{x:rect.x,y:rect.y+.81*rect.h,w:rect.w,h:.19*rect.h});
    const middle=personCoverage(mask,{x:rect.x,y:rect.y+.24*rect.h,w:rect.w,h:.5*rect.h});
    // A row of cropped heads intruding from below differs from a complete figure in the landscape.
    return foot>.27&&middle<.03&&foot>3.4*total;
  }
  if(genre==="city")return total>.37;
  if(genre!=="food"||total<=.23)return false;
  const center={x:rect.x+.25*rect.w,y:rect.y+.25*rect.h,w:.5*rect.w,h:.5*rect.h};
  return total>.45||personCoverage(mask,center)>.23||personCoverage(mask,dish)>.40;
}
