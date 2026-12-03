import {looks,controls,measureColor,recipeFor,recommendLook,colorTransform,applyColor,colorNote,isOriginal} from "./photo-color.mjs";
import {openSheet} from "./photo-interactions.mjs?edition=101";

const el=id=>document.getElementById(id),dialog=el("retouch");
const ctx=canvas=>canvas.getContext("2d",{alpha:false,willReadFrequently:true});
const saved=new WeakMap(),previews=new Map(),sliders=new Map();
const groupButtons=new Map();
const collections=new Map();
for(const look of looks.filter(look=>look.group)){
  if(!collections.has(look.group))collections.set(look.group,[]);
  collections.get(look.group).push(look.id);
}
let editor=null,paintId=0;
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
function tile(width,height){
  const c=document.createElement("canvas");c.width=width;c.height=height;return c;
}
function syncDivider() {
  const enabled=!el("ret-comparison").hidden;
  const v=enabled?Number(el("ret-compare").value):0;
  el("ret-frame").style.setProperty("--cut",v+"%");
  el("ret-line").hidden=!enabled||v===0||v===100;
  el("ret-compare-toggle").setAttribute("aria-pressed",String(enabled));
  const description=v===0?"整张精修":v===100?"整张原色":"左侧原色 "+v+"%，右侧精修";
  el("ret-split").textContent=enabled?"拖动照片上的分界线，对照原色与精修":"整张显示精修效果";
  el("ret-compare").setAttribute("aria-valuetext",description);
  el("ret-comparison").querySelector(".tag-before").hidden=v<18;
  el("ret-comparison").querySelector(".tag-after").hidden=v>82;
  el("ret-compare-toggle").textContent="原色对照";
}
function displayValue(control,value){
  if(control.key==="exposure")return (value>0?"+":"")+value.toFixed(2)+" EV";
  if(control.key==="strength")return value+"%";
  return (value>0?"+":"")+value;
}
function settingsChanged(){
  const v=editor;if(!v?.source)return;
  v.revision++;saved.set(v.pick,{...v.state});el("ret-status").textContent="";
  for(const [id,{button}] of previews)button.setAttribute("aria-pressed",String(id===v.state.id));
  const style=looks.find(look=>look.id===v.state.id);
  el("ret-current").textContent=style.name+(style.id==="original"?"":" · "+v.state.strength+"%");
  for(const [key,{input,out,control}] of sliders){
    const disabled=v.state.id==="mono" && (key==="saturation"||key==="warmth");
    input.disabled=disabled;input.value=String(v.state[key]);out.value=disabled?"黑白":displayValue(control,v.state[key]);
  }
  el("ret-note").textContent=colorNote(v.state,v.stats,v.pick);
  cancelAnimationFrame(paintId);
  paintId=requestAnimationFrame(()=>{
    if(editor!==v)return;
    const data=new ImageData(new Uint8ClampedArray(v.source.data),v.source.width,v.source.height);
    ctx(el("ret-result")).putImageData(applyColor(data,colorTransform(v.state),v.pick.faceBox),0,0);
  });
}
function choose(id,group){
  if(!editor?.stats)return;
  editor.state=recipeFor(id,editor.stats);
  if(group)showGroup(group);
  settingsChanged();
}
function showGroup(group){
  const v=editor;if(!v?.thumbSource)return;
  const suggested=recommendLook(v.pick,v.stats);
  const accents=v.pick.genre==="food"?["toast","market","leak","teal","pop"]:
    v.pick.genre==="portrait"?["petal","silver","garnet","leak","riso"]:["dusk","pine","infrared","neon","cyanotype"];
  const ids=group==="精选"?[...new Set([suggested,...accents,"original"])]:collections.get(group);
  for(const [key,b] of groupButtons)b.setAttribute("aria-pressed",String(key===group));
  el("ret-styles").replaceChildren(...ids.map(id=>{
    const {button,thumb}=previews.get(id);
    if(!v.drawn.has(id)){
      const source=v.thumbSource;
      thumb.width=source.width;thumb.height=source.height;
      const pixels=new ImageData(new Uint8ClampedArray(source.data),source.width,source.height);
      ctx(thumb).putImageData(applyColor(pixels,colorTransform(recipeFor(id,v.stats)),v.pick.faceBox),0,0);
      v.drawn.add(id);
    }
    return button;
  }));
}
for(const group of ["精选",...collections.keys()]){
  const button=document.createElement("button");button.type="button";button.textContent=group;
  button.onclick=()=>showGroup(group);el("ret-groups").append(button);groupButtons.set(group,button);
}
for(const look of looks){
  const button=document.createElement("button"),thumb=tile(86,52),name=document.createElement("span");
  button.type="button";button.className="ret-look";button.dataset.look=look.id;button.onclick=()=>choose(look.id);
  name.textContent=look.name;thumb.setAttribute("aria-hidden","true");button.append(thumb,name);
  previews.set(look.id,{button,thumb});
}
for(const control of controls){
  const row=document.createElement("label"),name=document.createElement("span"),out=document.createElement("output"),input=document.createElement("input");
  name.textContent=control.name;input.type="range";input.min=control.min;input.max=control.max;input.step=control.step;input.id="adj-"+control.key;
  row.htmlFor=input.id;row.append(name,out,input);input.oninput=()=>{
    if(!editor?.source)return;editor.state={...editor.state,[control.key]:input.valueAsNumber};settingsChanged();
  };
  el(control.key==="strength"?"ret-strength":"ret-sliders").append(row);sliders.set(control.key,{input,out,control});
}
const divider=el("ret-compare");
let grabOffset=0;
divider.oninput=syncDivider;
function setDividerFromPointer(event){
  const bounds=el("ret-frame").getBoundingClientRect();
  divider.value=String(Math.round(Math.min(1,Math.max(0,(event.clientX+grabOffset-bounds.left)/bounds.width))*100));
  syncDivider();
}
divider.onpointerdown=event=>{
  if(!event.isPrimary || event.button!==0)return;
  const bounds=el("ret-frame").getBoundingClientRect();
  const offset=bounds.left+bounds.width*Number(divider.value)/100-event.clientX;
  grabOffset=event.pointerType!=="mouse"&&Math.abs(offset)<=26?offset:0;
  event.preventDefault();divider.focus({preventScroll:true});divider.setPointerCapture(event.pointerId);
  setDividerFromPointer(event);
};
divider.onpointermove=event=>{if(divider.hasPointerCapture(event.pointerId))setDividerFromPointer(event);};
divider.onpointerup=event=>{
  if(divider.hasPointerCapture(event.pointerId)){setDividerFromPointer(event);divider.releasePointerCapture(event.pointerId);}
};
divider.addEventListener("lostpointercapture",()=>{grabOffset=0;});
el("ret-compare-toggle").onclick=()=>{el("ret-comparison").hidden=!el("ret-comparison").hidden;syncDivider();};
el("ret-auto").onclick=()=>{if(editor?.stats)choose(recommendLook(editor.pick,editor.stats),"精选");};
el("ret-reset").onclick=()=>choose("original","精选");
function teardown(){
  editor=null;cancelAnimationFrame(paintId);el("ret-save").disabled=true;
  el("ret-save").textContent="下载精修 JPG";
  for(const id of ["ret-base","ret-result"]){const c=el(id);c.width=c.height=1;}
}
dialog.addEventListener("close",()=>{if(!dialog.open)teardown();});
export function closeRetouch(){if(dialog.open)dialog.close();teardown();}

export async function openRetouch({pick,source,name,label,filename,timeLabel,opener}){
  closeRetouch();
  const v={pick,filename,url:source,revision:0,drawn:new Set()};editor=v;
  dialog.querySelector(".ret-controls").inert=true;
  el("ret-title").textContent="照片精修";el("ret-meta").textContent=timeLabel+" · "+label+" · "+pick.crop.w+" × "+pick.crop.h+" px";el("ret-meta").title=name;
  el("ret-status").textContent="正在读取原色照片…";el("ret-note").textContent="";el("ret-details").open=false;
  el("ret-comparison").hidden=false;el("ret-compare").value=50;syncDivider();el("ret-current").textContent="";
  el("ret-styles").replaceChildren();el("ret-save").disabled=true;openSheet(dialog,opener);
  try{
    v.img=new Image();v.img.src=source;await v.img.decode();
    if(v!==editor)return;
    const k=Math.min(1,740/Math.max(v.img.naturalWidth,v.img.naturalHeight));
    const w=Math.max(1,Math.round(v.img.naturalWidth*k)),h=Math.max(1,Math.round(v.img.naturalHeight*k));
    for(const id of ["ret-base","ret-result"]){el(id).width=w;el(id).height=h;}
    el("ret-frame").style.setProperty("--img-ratio",String(w/h));
    const original=ctx(el("ret-base"));original.drawImage(v.img,0,0,w,h);v.source=original.getImageData(0,0,w,h);
    v.stats=measureColor(v.source,pick.faceBox);v.state=saved.get(pick)||recipeFor(recommendLook(pick,v.stats),v.stats);
    const scale=Math.min(1,200/Math.max(w,h));
    const small=tile(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))),c=ctx(small);
    c.drawImage(el("ret-base"),0,0,small.width,small.height);v.thumbSource=c.getImageData(0,0,small.width,small.height);
    const previous=looks.find(style=>style.id===v.state.id);
    showGroup(saved.has(pick)&&previous.group?previous.group:"精选");
    dialog.querySelector(".ret-controls").inert=false;el("ret-save").disabled=false;settingsChanged();
  }catch{if(v===editor)el("ret-status").textContent="照片读取失败，请关闭后重新打开。";}
}
function jpeg(c){return new Promise((ok,fail)=>c.toBlob(b=>b?ok(b):fail(Error("浏览器未能编码 JPG。")),"image/jpeg",.96));}
el("ret-save").onclick=async()=>{
  const v=editor;if(!v?.source)return;
  const revision=v.revision,state={...v.state};el("ret-save").disabled=true;el("ret-save").textContent="正在导出…";el("ret-status").textContent="";
  let temporary=null,output;
  try {
    let href=v.url;
    if(!isOriginal(state)){
      await nextFrame();if(v!==editor)return;
      const w=v.img.naturalWidth,h=v.img.naturalHeight;output=tile(w,h);
      const c=ctx(output);c.drawImage(v.img,0,0);
      const transform=colorTransform(state),rows=Math.max(12,Math.floor(180000/w));
      for(let y=0;y<h;y+=rows){
        if(v!==editor || revision!==v.revision)return;
        const strip=c.getImageData(0,y,w,Math.min(h-y,rows));
        c.putImageData(applyColor(strip,transform,v.pick.faceBox,y,h),0,y);
        await nextFrame();
      }
      const blob=await jpeg(output);if(v!==editor || revision!==v.revision)return;
      temporary=URL.createObjectURL(blob);href=temporary;
    }
    if(v!==editor || revision!==v.revision)return;
    const a=document.createElement("a"),look=looks.find(l=>l.id===state.id);
    a.href=href;a.download=v.filename.replace(/\.jpg$/i,"")+"_"+(isOriginal(state)?"原色":look.id==="original"?"手动精修":look.name)+".jpg";
    document.body.append(a);a.click();a.remove();
    el("ret-status").textContent="已生成 "+v.img.naturalWidth+" × "+v.img.naturalHeight+" JPG。";
  }catch(error){if(v===editor)el("ret-status").textContent=error.message||"导出失败，请重试。";}
  finally{
    if(output)output.width=output.height=1;
    if(temporary)setTimeout(()=>URL.revokeObjectURL(temporary),60000);
    if(v===editor){el("ret-save").disabled=false;el("ret-save").textContent="下载精修 JPG";}
  }
};
