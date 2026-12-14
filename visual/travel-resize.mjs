import {surface} from "./scan-surfaces.mjs?edition=109";
// Separable triangle filter with widened support on downsampling. Training used
// PIL bilinear RGB images and rounded after each of the two passes.
function taps(src,dst){
  const step=src/dst,support=Math.max(step,1);
  const result=[];
  for(let x=0;x<dst;x++){
    const center=(x+.5)*step,lo=Math.max(0,Math.floor(center-support+.5));
    const hi=Math.min(src,Math.floor(center+support+.5));
    const weights=[];let sum=0;
    for(let k=lo;k<hi;k++){const value=Math.max(0,1-Math.abs((k+.5-center)/support));weights.push(value);sum+=value;}
    result.push({lo,weight:weights.map(v=>v/sum)});
  }
  return result;
}
export function travelPixels(image,w,h){
  const sw=image.videoWidth||image.naturalWidth||image.width,sh=image.videoHeight||image.naturalHeight||image.height;
  const canvas=surface();canvas.width=sw;canvas.height=sh;
  const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false});
  ctx.drawImage(image,0,0,sw,sh);
  const rgba=ctx.getImageData(0,0,sw,sh).data;
  canvas.width=canvas.height=1;
  const tx=taps(sw,w),ty=taps(sh,h),tmp=new Uint8Array(w*sh*3),out=new Uint8Array(w*h*3);
  for(let y=0;y<sh;y++)for(let x=0;x<w;x++){
    const q=tx[x],start=4*(y*sw+q.lo),i=3*(y*w+x);let r=0,g=0,b=0;
    for(let k=0;k<q.weight.length;k++){const v=q.weight[k],p=start+4*k;r+=v*rgba[p];g+=v*rgba[p+1];b+=v*rgba[p+2];}
    tmp[i]=Math.round(r);tmp[i+1]=Math.round(g);tmp[i+2]=Math.round(b);
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const q=ty[y],start=3*(q.lo*w+x),i=3*(y*w+x);let r=0,g=0,b=0;
    for(let k=0;k<q.weight.length;k++){const v=q.weight[k],p=start+3*k*w;r+=v*tmp[p];g+=v*tmp[p+1];b+=v*tmp[p+2];}
    out[i]=Math.round(r);out[i+1]=Math.round(g);out[i+2]=Math.round(b);
  }
  return out;
}
