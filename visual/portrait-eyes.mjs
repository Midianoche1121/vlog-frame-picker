import {surface} from "./scan-surfaces.mjs?edition=109";
import {readTensor} from "./scan-scheduling.mjs?edition=108";
import {tensorRuntime} from "./model.mjs?edition=109";

let modelPromise;
function meshModel(){
  modelPromise??=tensorRuntime().then(tf=>tf.loadGraphModel(new URL("vendor/face-mesh/model.json",import.meta.url).href))
    .catch(error=>{modelPromise=null;throw error;});
  return modelPromise;
}

// Standard MediaPipe Face Mesh eyelid points. The far eye of a profile and
// a small face do not contain sufficient detail to judge a blink.
export async function eyeState(image,detection,width,height,models){
  if(models.eyeUnavailable||!detection?.landmarks?.length||(detection.probability?.[0]??0)<.88)return null;
  const w=image.videoWidth||image.width,h=image.videoHeight||image.height,sx=w/width,sy=h/height;
  const [l,t]=detection.topLeft,[r,b]=detection.bottomRight,fw=(r-l)*sx,fh=(b-t)*sy;
  if(Math.min(fw,fh)<65)return null;
  const [left,right]=detection.landmarks.slice(0,2).map(([x,y])=>[x*sx,y*sy]).sort((a,b)=>a[0]-b[0]);
  const dx=right[0]-left[0],dy=right[1]-left[1],angle=Math.atan2(dy,dx);
  if(Math.hypot(dx,dy)<22||Math.abs(angle)>.50)return null;
  let net;
  try{net=await meshModel();}catch{models.eyeUnavailable=true;return null;}
  const tf=globalThis.tf,canvas=surface();canvas.width=canvas.height=192;
  const ctx=canvas.getContext("2d",{willReadFrequently:true}),scale=192/(Math.max(fw,fh)*1.5);
  ctx.fillStyle="#777";ctx.fillRect(0,0,192,192);ctx.translate(96,96);ctx.scale(scale,scale);ctx.rotate(-angle);
  ctx.translate(-(l+r)*sx/2,-(t+b)*sy/2);ctx.drawImage(image,0,0,w,h);
  let out;
  try{
    out=tf.tidy(()=>net.execute(tf.browser.fromPixels(canvas).toFloat().div(255).expandDims(),["output_faceflag","output_mesh"]));
    const [[presence],v]=await Promise.all(out.map(o=>readTensor(o)));
    const d=(i,j)=>Math.hypot(v[i*3]-v[j*3],v[i*3+1]-v[j*3+1]);
    const a=d(33,133),b=d(362,263),nose=(v[3]-v[99])/(v[263*3]-v[99]);
    if(presence<.90)return null;
    const foreheadX=(v[30]-96)/scale,foreheadY=(v[31]-96)/scale;
    const forehead=[((l+r)*sx/2+foreheadX*Math.cos(angle)-foreheadY*Math.sin(angle))/w,
      ((t+b)*sy/2+foreheadX*Math.sin(angle)+foreheadY*Math.cos(angle))/h];
    if(Math.min(a,b)/Math.max(a,b)<.68||nose<.28||nose>.72)return {forehead};
    const e1=(d(160,144)+d(158,153))/(2*a),e2=(d(385,380)+d(387,373))/(2*b);
    return {forehead,closed:Math.max(e1,e2)<.15,open:Math.min(e1,e2)>.21,left:e1,right:e2};
  }catch{models.eyeUnavailable=true;return null;}
  finally{if(out)tf.dispose(out);canvas.width=canvas.height=1;}
}
