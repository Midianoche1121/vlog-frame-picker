// Both inference paths use identical drawing code. A worker has no DOM.
export function surface(){
  return typeof document==="undefined" ? new OffscreenCanvas(1,1) : document.createElement("canvas");
}
export async function previewImage(url){
  if(typeof Image==="function"){
    return new Promise((resolve,reject)=>{
      const image=new Image();
      image.onload=()=>resolve(image);
      image.onerror=()=>reject(Error("片段缩略图读取失败"));
      image.src=url;
    });
  }
  // Only decode the JPEG data URLs from the segment inspector. No external fetch.
  const data=url.slice(url.indexOf(",")+1);
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),c=>c.charCodeAt(0));
  const image=await createImageBitmap(new Blob([bytes],{type:"image/jpeg"}));
  try{
    const canvas=new OffscreenCanvas(image.width,image.height);
    canvas.getContext("2d",{alpha:false,willReadFrequently:true}).drawImage(image,0,0);
    return canvas;
  }finally{image.close();}
}
export async function posterURL(canvas,quality){
  if(canvas.toDataURL)return canvas.toDataURL("image/jpeg",quality);
  const blob=await canvas.convertToBlob({type:"image/jpeg",quality});
  return new FileReaderSync().readAsDataURL(blob);
}
