import {albumFormat,albumSnapshot} from "./album-policy.mjs";
import {graphicsLost} from "./model.mjs?edition=101";
import {bindScanReport,scanStatus} from "./scan-diagnostics.mjs";
import {readSelection} from "./selection-draft.mjs";
import {finalQueueVersion,refineFinalAlbum} from "./photo-final-aesthetic.mjs?edition=104";
import {photoRatios,choicesFor} from "./photo-rank.mjs?edition=101";
import {destinations,recommendedFormat} from "./photo-destinations.mjs";
import {analyzePhotos,originalFrame} from "./photo-analysis.mjs?edition=101";
import {prepareImport,releaseVideo,scanPlayer,seekVideo} from "./video-io.mjs";
import {film,chapters,originalLink,isCaseFile} from "./photo-sample.mjs";
import {discoverSegments,readCovers} from "./photo-segments.mjs?edition=104";
import {closeRetouch} from "./photo-retouch.mjs?edition=101";
import {openSheet,refreshSegments} from "./photo-interactions.mjs?edition=101";
import {assessCrops} from "./photo-aesthetic.mjs?edition=102";
import {inspectPart,overviewAlbum,overviewModels,subjects as genreLabels} from "./photo-overview.mjs?edition=102";
import {sourceKey,manualRanges,saveRanges,readTime,shotOrder,recallIndex,rememberIndex} from "./photo-library.mjs?edition=102";
import {makeGallery} from "./photo-gallery.mjs?edition=102";
import {adjacentPrint} from "./album-lines.mjs?edition=119";
import {createPreferenceStudio} from "./preference-studio.mjs?edition=102";
import {localPreferences,temporaryPreferences} from "./preference-store.mjs?edition=102";
import {attachChapterPreview,createRangeStrip} from "./photo-segment-controls.mjs?edition=101";
import {attachAtlas,attachSheetHandle,coverImport,uncoverImport,formatLabels,createFormatPreviews} from "./photo-desk-panels.mjs?edition=104";
import {readGenreEdits,correctedPhoto,includeGenreEdits} from "./photo-edits.mjs?edition=102";
import {loadTravelVision} from "./travel-vision.mjs";
import {prepareTOPIQWeights} from "./topiq-weights.mjs";
import {modelDownloadProgress,observeModelDownloads} from "./model-download.mjs";

import {quickLook} from "./quick-look.mjs?edition=108";
import {connectVision} from "./vision-channel.mjs?edition=108";

const $ = id => document.getElementById(id);
const defaultTitle=document.title;
const away=()=>document.hidden||!document.hasFocus();
function updateTab(){
  const title=active?.tabProgress&&(active.tabBusy||active.awaitFocus)?active.tabProgress+" · 帧致":defaultTitle;
  if(document.title!==title)document.title=title;
}
const stamp = value => sourceClock(value);
const sourceClock=value=>{
  const ms=Math.round(value*1000);
  return Math.floor(ms/60000)+":"+((ms%60000)/1000).toFixed(3).padStart(6,"0");
};
const partLabel = p => sourceClock(p.start)+"–"+sourceClock(p.end);
const initial=new URLSearchParams(location.search);
const newSession=()=>({preferences:temporaryPreferences(),hintDismissed:false});
const entrySession=initial.get("fresh")==="1"?newSession():null;
let active,currentPart,organizing,scanning,developing,showing,overviewBookmark,topicBookmark,mode="auto",topic="auto";
observeModelDownloads(model=>{if(!active?.compute)weightChanged(model);});
function weightChanged(model,state=modelDownloadProgress()){
  if(active&&model?.phase==="failed")active.failedWeightModel=model.name;
  if(active&&model?.phase==="ready"&&state.models.every(item=>item.phase==="ready")){
    const asset=active;
    asset.showWeightsReady=true;
    setTimeout(()=>{asset.showWeightsReady=false;if(asset===active)renderModelDownload();},1800);
  }
  renderModelDownload();
}

function renderModelDownload(){
  const panel=$("model-download");
  if(!active||active.graphicsError){panel.hidden=true;return;}
  const {models,loaded,total,percent}=active.weightState??modelDownloadProgress();
  const names=phase=>models.filter(model=>model.phase===phase).map(model=>model.name).join("、");
  const reading=names("downloading"),starting=names("preparing"),initializing=names("initializing");
  const failed=models.find(model=>model.phase==="failed"&&model.name===active.failedWeightModel);
  let mode="active",title,detail;
  if(failed){
    mode="error";title="视觉模型加载中断";
    detail=failed.name+"未能就绪，重试时会复用本页已校验的分片。";
  }else if(reading){
    title="正在下载视觉模型权重";
    detail=active.preparingScan&&reading.includes("、")?"两套模型就绪后自动扫描":"正在读取"+reading+"权重";
  }else if(initializing){
    title="正在初始化视觉模型";detail=initializing+"权重已读取";
  }else if(starting){
    title="正在准备视觉模型";detail="准备读取"+starting+"权重";
  }else if(active.warming){
    title="正在分析第一个镜头";
    detail=["正在读取原片画面","正在识别主体与场景","正在评估构图和清晰度","正在核对不同画幅的取景"][active.reviewStage];
  }else if(active.showWeightsReady){
    title="视觉模型权重已就绪";detail=active.preparingScan?"即将扫描原片":"场景识别和照片精评权重已读取";
  }else if(active.preparingScan){
    title=percent===100?"视觉模型权重已就绪":"正在准备视觉模型";
    detail=percent===100?"即将扫描原片":"两套权重就绪后会自动扫描原片";
  }else{
    panel.hidden=true;return;
  }
  if(active.preparingScan&&!active.indexError){
    active.tabBusy=!failed;
    active.tabProgress=failed?"加载中断":percent===null?"准备模型":"准备模型 "+percent+"%";
    updateTab();
  }
  $("weight-actions").hidden=!failed;
  $("weight-again").textContent=failed?.name==="照片精评"&&!$("retry-aesthetic").hidden?"重试精评":"继续下载";
  $("weight-progress").hidden=$("weight-bytes").hidden=$("weight-percent").hidden=!!active.warming;
  panel.dataset.mode=mode;
  if($("weight-title").textContent!==title)$("weight-title").textContent=title;
  $("weight-stage").textContent=detail;
  $("weight-bytes").textContent=total
    ? "已读取 "+(loaded/1e6).toFixed(1)+" / "+(total/1e6).toFixed(1)+" MB"
    : loaded ? "已读取 "+(loaded/1e6).toFixed(1)+" MB" : "";
  $("weight-percent").textContent=percent===null?"":percent+"%";
  if(percent===null)$("weight-progress").removeAttribute("value");
  else $("weight-progress").value=percent;
  panel.hidden=false;
}
function notice(message,problem=false){
  const node=$("draft-notice");
  if(!message&&!node.hasAttribute("data-problem"))return;
  node.textContent=message;node.hidden=!message;node.toggleAttribute("data-problem",problem);
}
const narrow=matchMedia("(max-width:780px)");
function placeBasket(){
  const node=$("basket-actions"),refresh=$("refresh-picks");
  if(narrow.matches){
    $("work-area").prepend(node);$("waiting-prints").before(refresh);
  }else{
    $("chapters").prepend(node);$("whole-film").before(refresh);
  }
}
narrow.addEventListener("change",placeBasket);placeBasket();
// On small screens the progress and the selection tools are separate sticky
// rows. Measure the rail, including wrapped text, instead of hardcoding a height.
if(typeof ResizeObserver==="function"){
  const layout=$("chapters").parentElement;
  const resize=new ResizeObserver(()=>{
    const rail=$("chapters");
    if(narrow.matches&&!rail.hidden&&!$("index-state").hidden&&!$("index-progress").hidden)
      layout.style.setProperty("--scan-rail",rail.offsetHeight+"px");
    else layout.style.removeProperty("--scan-rail");
  });
  resize.observe($("chapters"));resize.observe($("index-progress"));
}

let destination=destinations.find(p=>p.id===initial.get("platform"))||destinations[0];
const player=$("source-video"), dialog=$("origin");
const closeChapterPreview=attachChapterPreview($("chapter-list"),$("chapter-peek"));
const strip=createRangeStrip({player,readTime,formatTime:sourceClock,onSeek:value=>{if(active)active.playerTarget=value;}});
const photoDialog=$("photo-preview");
const formatPreviews=createFormatPreviews(),viewerFormats=createFormatPreviews();
const refreshAtlas=attachAtlas({getAsset:()=>active,openAll:()=>{
  if(currentPart?.whole)$("work-area").scrollIntoView({block:"start"});else if(active)selectPart(active,active.parts[0]);
},openTime:t=>{if(active){if(!currentPart?.whole)selectPart(active,active.parts[0]);openAt(t,true);}},
  openPart:part=>{if(active){selectPart(active,part);openAt(part.coverTime??part.start,true);}},
  onClose:()=>{if(active?.dirty)refreshOverview(active,true);}});
for(const id of ["taste-dialog","basket-dialog"])attachSheetHandle($(id));
$("platform").replaceChildren(...destinations.map(d=>new Option(d.name+" · "+d.placement,d.id)));
$("platform").value=destination.id;

const gallery=makeGallery({getDestination:()=>destination.id,notice,resetTopic:()=>filterTopic("auto"),seek:t=>openAt(t,true),origin:showOriginal,tryFormats:openFrameFormats,onGenre:applyFilter,getProfile:()=>taste.model,
  getAnswers:()=>taste.answers,ratePhoto:(...args)=>taste.ratePhoto(...args),showAllKept:()=>openPersonalAlbum("kept"),
  refine:chapter=>{const p=active?.parts.find(s=>s.chapter===chapter);if(p)selectPart(active,p);},
  onClose:()=>{
    if(active?.railDirty&&!photoDialog.open)showChapters();
    if(active?.dirty)refreshOverview(active,true);
  }});
const taste=createPreferenceStudio({getAsset:()=>active,initialStore:entrySession?.preferences||localPreferences,getFormat:()=>({albumFormat:active?finalFormat(active):null,ratio:formatFor(currentPart?.results?.[mode]).ratio,platform:destination.name,mode}),onProfile:(profile,changed,previous)=>gallery.profileChanged(changed,previous),
  onApply:()=>{if(active){gallery.resume();gallery.usePersonal();}},
  onClose:()=>{
    gallery.resume();
    if(active?.dirty)refreshOverview(active,true);
  }});
async function prepareScanWeights(a,signal){
  const local=async()=>{
    const [models]=await Promise.all([overviewModels(),loadTravelVision(),prepareTOPIQWeights()]);
    signal.throwIfAborted();
    return models;
  };
  if(a.connecting)await a.connecting;
  signal.throwIfAborted();
  return a.compute?a.compute("prepare",null,signal,null,local):local();
}
function inspectShot(a,part,models,signal,supplemental){
  const onStage=a.warming?stage=>{
    if(a===active&&a.warming&&!signal.aborted&&stage>a.reviewStage){
      a.reviewStage=stage;renderModelDownload();
    }
  }:null;
  const local=async()=>{
    if(!Object.hasOwn(models,"objects"))Object.assign(models,await prepareScanWeights(a,signal));
    return inspectPart(a,part,models,signal,{supplemental,onStage});
  };
  return a.compute?a.compute("inspect",{part,supplemental,report:!!onStage},signal,onStage,local):local();
}
function startIndex(asset,cached){
  return organize(asset,cached).finally(()=>taste.indexed(asset));
}

function openPersonalAlbum(view="recommend"){
  if(!active||!taste.model)return;
  $("find-part").value="";
  if(!currentPart?.whole)selectPart(active,active.parts[0]);
  else if(active.dirty)refreshOverview(active);
  if(view==="kept")gallery.useKept();else gallery.usePersonal();
}

function formatFor(result){
  const genre=mode==="auto"||currentPart?.whole?result?.picks?.portrait?.genre:mode;
  const suggested=recommendedFormat(destination,genre);
  return {suggested,ratio:photoRatios.find(r=>r.key===(active?.formats[destination.id]||suggested))};
}
function automaticFraming(){
  return !!currentPart?.whole&&!active?.formats[destination.id];
}
function syncFormat(result){
  const {suggested,ratio}=formatFor(result);
  const automatic=automaticFraming(),upright=!!active?.upright?.[destination.id];
  const label=automatic?(upright?"竖图优先":"自动取景"):ratio.label;
  $("upright-field").hidden=!currentPart?.whole;
  $("upright").checked=automatic&&upright;
  $("portrait-priority").hidden=!currentPart?.whole;
  $("waiting-prints").style.setProperty("--placeholder-aspect",ratio.w+"/"+ratio.h);
  $("format-caption").textContent=destination.name+" · "+label;
  $("publication-options").querySelector(":scope > summary").setAttribute("aria-label","设置发布平台与画幅，当前"+destination.name+" "+label);
  const hadFocus=$("formats").contains(document.activeElement);
  const formats=platformRatios();
  if(currentPart?.whole)formats.unshift({key:"auto",label:"自动"});
  $("formats").replaceChildren(...formatLabels(formats,automatic?"auto":ratio.key,suggested,"format"));
  if($("publication-options").open)fillFormatMenu();
  if(hadFocus)$("formats").querySelector("input:checked")?.focus({preventScroll:true});
  const usage={portrait:"保留人物上下留白，适合竖版图文。",square:"方图适合居中的主体，留意人物左右两侧。",classic:"横图留出人物周围的环境，也适合山景。",wide:"宽幅能保留山脊、街道和地平线的两侧。",vertical:"竖屏构图优先保留人物，上下空间更充足。"};
  $("platform-note").querySelector("span").textContent=ratio.label+" · "+usage[ratio.key];
  const source=$("platform-note").querySelector("a");source.href=destination.source;source.textContent=destination.sourceLabel;
}
function platformRatios(){return destination.formats.map(key=>photoRatios.find(r=>r.key===key));}
function fillFormatMenu(){
  if(!active?.width)return;
  const item=gallery.formatReference()||{ratio:null,pick:{time:active.posterTime??0,seek:active.posterTime??0,exact:false,crop:{x:0,y:0,w:active.width,h:active.height}}};
  formatPreviews.fill($("formats"),active,item,platformRatios());
}
function openFrameFormats(item,opener){
  const panel=$("format-dialog");
  $("frame-formats").replaceChildren(...formatLabels(platformRatios(),destination.formats.includes(item.ratio.key)?item.ratio.key:formatFor().ratio.key,formatFor().suggested,"frame-format"));
  $("format-time").textContent=destination.name+" · "+sourceClock(item.pick.time);
  openSheet(panel,opener);viewerFormats.fill($("frame-formats"),active,item,platformRatios());
}
$("format-dialog").addEventListener("close",()=>viewerFormats.close());
$("apply-frame-format").onclick=()=>{
  const key=$("frame-formats").querySelector("input:checked")?.value;if(!active||!destination.formats.includes(key))return;
  active.formats[destination.id]=key;$("format-dialog").close();if(photoDialog.open)photoDialog.close();syncFormat(currentPart?.results?.[mode]);applyFilter();
};
const clockShort=value=>Math.floor(value/60)+":"+String(Math.floor(value%60)).padStart(2,"0");
function listed(a){return a.parts.filter(p=>p.chapter).sort(shotOrder);}
function previewPart(part){
  const show=Boolean(part?.poster && $("selection").hidden);
  $("develop-preview").hidden=!show;
  if(show){
    $("develop-image").src=part.poster;
    $("develop-title").textContent=part.name||"当前片段";
  }else $("develop-image").removeAttribute("src");
}
function showChapters(){
  const a=active;
  if(!a)return [];
  // Keep indexing while reviewing a photo, and commit the latest rail once on return.
  if(photoDialog.open){a.railDirty=true;return [];}
  a.railDirty=false;
  const indexed=listed(a),query=$("find-part").value.trim(),time=readTime(query);
  let parts=indexed,nearby=false;
  if(query&&Number.isFinite(time)){
    const within=indexed.filter(p=>p.start<=time&&time<p.end);
    parts=within.length?within:time<=a.duration?indexed.slice().sort((a,b)=>Math.min(Math.abs(a.start-time),Math.abs(a.end-time))-Math.min(Math.abs(b.start-time),Math.abs(b.end-time))).slice(0,2).sort(shotOrder):[];
    nearby=!within.length&&!!parts.length;
  }else if(query)parts=indexed.filter(p=>p.name.includes(query)||p.overview?.some(item=>
    genreLabels[item.genre]?.includes(query)||Object.values(item.ratios||{}).some(r=>genreLabels[r.genre]?.includes(query))));
  $("rail-empty").hidden=!query||!!parts.length;
  $("chapters").hidden=!a.duration;
  $("whole-film").hidden=!currentPart||!!currentPart.whole;
  const cover=$("asset-poster");
  if(cover.hidden){
    const poster=indexed.find(p=>p.poster)?.poster;
    if(poster){cover.src=poster;cover.hidden=false;}
  }
  $("chapter-count").textContent=(nearby?"邻近 ":"")+(query?parts.length+" / ":"")+indexed.length+" 段";
  $("case-source").hidden=!a.sample;
  if(a.sample){
    const source=$("case-source");
    source.href=originalLink(currentPart?.start||0);
    source.textContent=film.author+" · 原作";
    source.title=film.author+" · 在 B 站查看本段原片";
    source.setAttribute("aria-label",source.title);
  }
  const list=$("chapter-list");
  const count=new Map(),sequence=new Map();
  for(const p of indexed)count.set(p.name,1+(count.get(p.name)||0));
  const previous=new Map([...list.children].map(button=>[button.dataset.chapter,button]));
  for(const [order,part] of parts.entries()){
    let button=previous.get(part.chapter);
    if(!button){
      button=document.createElement("button");button.type="button";button.dataset.chapter=part.chapter;
      const image=new Image();image.alt="";image.decoding="async";image.loading="lazy";
      const label=document.createElement("strong"),time=document.createElement("small");
      label.textContent=part.name;time.textContent=clockShort(part.start)+" – "+clockShort(part.end);
      button.append(image,time,label);
    }
    previous.delete(part.chapter);
    const image=button.firstElementChild;
    if(part.poster && image.getAttribute("src")!==part.poster)image.src=part.poster;
    sequence.set(part.name,1+(sequence.get(part.name)||0));
    const label=button.querySelector("strong"),time=button.querySelector("small");
    const caption=part.name+(count.get(part.name)>1?" · "+sequence.get(part.name):"");
    const stamp=clockShort(part.start)+" – "+clockShort(part.end);
    if(label.textContent!==caption)label.textContent=caption;
    if(time.textContent!==stamp)time.textContent=stamp;
    button.onclick=()=>{closeChapterPreview();a.autoBrowse=false;selectPart(a,part);};
    if(button.dataset.start!==String(part.start))button.dataset.start=part.start;
    if(button.dataset.end!==String(part.end))button.dataset.end=part.end;
    const pressed=String(currentPart===part);
    if(button.getAttribute("aria-pressed")!==pressed)button.setAttribute("aria-pressed",pressed);
    if(list.children[order]!==button)list.insertBefore(button,list.children[order]||null);
  }
  previous.forEach(button=>button.remove());
  refreshAtlas();
  return parts;
}
$("chapter-list").onkeydown=e=>{
  if(!["ArrowRight","ArrowLeft","ArrowDown","ArrowUp","Home","End"].includes(e.key))return;
  const buttons=[...$("chapter-list").children],i=buttons.indexOf(e.target);
  if(i<0)return;
  const next=e.key==="Home"?0:e.key==="End"?buttons.length-1:i+(["ArrowRight","ArrowDown"].includes(e.key)?1:-1);
  e.preventDefault();buttons[Math.max(0,Math.min(buttons.length-1,next))].focus();
};
function applyFilter(){
  if(!active||!currentPart)return;
  const a=active,scope=finalFormat(a).scope;
  gallery.persist();
  if(a.formatScoring&&a.formatScoring.scope!==scope)a.formatScoring.cancel();
  if(a.indexDone&&!a.indexError&&!organizing&&!a.finalScoring&&a.finalAssessment?.scope!==scope){
    finishAesthetics(a,a.controller.signal).then(()=>{
      if(a===active){recognitionState(a,a.missing||[]);refreshOverview(a);}
    }).catch(error=>{if(!a.controller.signal.aborted)console.warn("画幅精评未完成",error);});
  }
  if(currentPart.whole){syncFormat();refreshOverview(active);return;}
  selectPart(active,currentPart);
}
function filterTopic(next){
  if(currentPart?.whole){
    if(topic==="auto"&&next!=="auto")topicBookmark=gallery.bookmark();
    if(next==="auto"&&topicBookmark){gallery.restoreBookmark(topicBookmark);topicBookmark=null;}
  }
  setMode(next);applyFilter();
}
function setMode(m){topic=m;mode=["human_nature","people","portraits"].includes(m)?"auto":m;$("genre").querySelector('[value="'+m+'"]').checked=true;$("genre-caption").textContent=({people:"含人物",portraits:"人像优先"})[m]||genreLabels[m];$("genre-menu").open=false;refreshSegments();}
function status(message, canRetry=false) {
  $("status-line").classList.remove("summarized");
  $("status").textContent=message;
  $("retry").hidden=!canRetry||(!$("model-download").hidden&&!$("weight-actions").hidden&&!!active?.indexError);
}
function busy() {
  const on=!!(scanning||developing);
  $("status-line").classList.toggle("working",on);
  $("selection").setAttribute("aria-busy",String(on));$("stop").hidden=!on;
}
function hideResults(){
  if(photoDialog.open)photoDialog.close();
  gallery.clearView();previewPart(currentPart);
}
function closeOrigin() {
  showing?.abort(); showing=null;
  if(dialog.open) dialog.close();
  $("origin-frame").querySelector("canvas")?.remove();
}
function clearScan() {
  scanning?.abort();scanning=null;developing?.abort();developing=null;busy();
}
function newAsset(name,file,session) {
  strip.hide();closeChapterPreview();
  for(const id of ["atlas-dialog","format-dialog"])if($(id).open)$(id).close();
  viewerFormats.close();formatPreviews.close();
  if($("subject-dialog").open)$("subject-dialog").close();
  closeOrigin();closeRetouch();clearScan();organizing?.abort();organizing=null;
  if(active) {
    active.controller.abort();
    releaseVideo(player);
    if(active.url?.startsWith("blob:"))URL.revokeObjectURL(active.url);
    for(const part of active.parts)releasePart(part);
    releasePart(active.removed);
  }
  $("draft-notice").hidden=true;$("draft-notice").removeAttribute("data-problem");
  active={name,sample:null,session,report:bindScanReport($("scan-report")),blob:file,controller:new AbortController(),parts:[],formats:{},upright:{},url:file?URL.createObjectURL(file):null};
  $("index-detail").hidden=true;updateTab();renderModelDownload();
  document.querySelector(".asset-tools .fresh-exit").hidden=!session;
  topicBookmark=null;gallery.reset(active);$("retry-aesthetic").hidden=true;$("index-state").hidden=true;$("retry-models").hidden=true;$("index-progress").value=0;$("index-progress").max=1;$("index-message").textContent="";$("chapters").removeAttribute("data-expanded");$("rail-toggle").textContent="展开";$("rail-toggle").setAttribute("aria-expanded","false");setMode("auto");
  active.initialChoice=-1;document.body.classList.add("has-film");previewPart(null);
  currentPart=null;overviewBookmark=null;$("find-part").value="";$("rail-empty").hidden=true;$("remove-range").hidden=true;$("undo-range").hidden=true;
  document.querySelector(".asset").hidden=false;
  $("intake").hidden=true;$("intake-error").hidden=true;$("import").hidden=false;
  $("chapters").hidden=true;$("chapter-list").replaceChildren();$("work-area").hidden=false;
  $("asset-name").textContent=name;$("asset-kind").textContent=file?.name.match(/\.([a-z0-9]{1,6})$/i)?.[1].toUpperCase()||"视频";
  $("asset-size").textContent="";$("asset-duration").textContent="";
  $("asset-poster").hidden=true;$("asset-poster").removeAttribute("src");$("publication-options").open=false;
  $("range-open").hidden=true;$("range-open").disabled=true;$("range-open").textContent="查看原片与范围";$("range-open").setAttribute("aria-expanded","false");
  $("range-panel").hidden=true;$("range-caption").textContent="";$("range-error").textContent="";
  $("parts").replaceChildren();hideResults();syncFormat();status("正在读取视频…");
  return active;
}

async function ensureMedia(a){
  if(!a.url)throw Error("请先导入本地视频。");
}
function assetReady(a,width,height,duration) {
  if(!Number.isFinite(duration)||duration<=0||!width||!height)throw Error("视频没有可读取的尺寸或时长。");
  Object.assign(a,{width,height,duration});
  $("asset-size").textContent=width+" × "+height;$("asset-duration").textContent=clockShort(duration);
  $("range-panel").style.setProperty("--source-aspect",String(width/height));
  $("range-open").disabled=false;$("range-open").hidden=false;
  const full={name:"全片照片",start:0,end:duration,whole:true,results:{}};a.parts.push(full);
  return full;
}
function showRange(a,part) {
  $("quick-look").hidden=true;
  $("waiting-prints").hidden=true;
  currentPart=part;
  if(!part.whole&&topic==="portraits")setMode("portrait");
  showChapters();
  if(!$("range-panel").hidden&&player.readyState&&(player.currentTime<part.start||player.currentTime>=part.end)){
    player.pause();player.currentTime=part.start;
  }
  $("result-title").textContent=part.whole?"全片照片":part.name||"本段照片";
  $("remove-range").hidden=!part.manual;
  syncPartMenu(a);
  $("start").value=sourceClock(part.start);$("end").value=sourceClock(part.end);$("range-name").value=part.manual?part.name:"";
  strip.sync(a);
  $("range-name").hidden=true;$("rename-range").setAttribute("aria-expanded","false");
  $("range-error").textContent="";$("range-caption").textContent=clockShort(part.start)+" – "+clockShort(part.end);
  $("origin-note").textContent="";
}
function syncPartMenu(a){
  $("parts").replaceChildren(...[a.parts[0],...listed(a)].map(p=>new Option(p.name+" · "+partLabel(p),String(a.parts.indexOf(p)))));
  $("parts").value=String(a.parts.indexOf(currentPart));
}
function refreshOverview(a,background=false){
  if(a!==active||!currentPart?.whole)return;
  // A completed first album can be shown behind the calibration sheet.
  // Keep other dialogs and previously displayed personal lists stable.
  const firstAlbum=$("taste-dialog").open&&!taste.model&&a.indexDone&&!a.finalScoring&&
    a.finalAssessment?.phase==="complete"&&!document.querySelector("dialog[open]:not(#taste-dialog)");
  if(document.hidden||(!firstAlbum&&document.querySelector("dialog[open]"))){a.dirty=true;return;}
  a.dirty=false;$("develop-preview").hidden=true;
  const album=albumSnapshot(a,finalFormat(a)),{ratio,options}=album;
  const parts=listed(a),finished=a.indexDone;
  $("range-caption").textContent=parts.length+" 个片段";
  gallery.render({options,album,background,ratio,mode:"auto",topic,thumbs:[],overview:true,scope:"whole/"+album.scope+"/"+topic,platform:destination.name,title:a.name});
  if(options.length||finished||a.indexError||gallery.hasKept){a.stopPreview?.();a.stopPreview=null;}
  $("quick-look").hidden=!a.stopPreview;
  $("waiting-prints").hidden=!!a.stopPreview||!!options.length||!!finished||!!a.indexError||gallery.hasKept;
  $("status-line").classList.toggle("summarized",options.length>0);
  if(a.indexError){status(a.indexError.message||"全片整理未完成。",!a.graphicsError);return;}
  $("status").textContent=options.length||gallery.hasKept||a.stopPreview?"":a.preparingScan?"两套模型权重就绪后将自动扫描原片。":finished?"这个画幅和题材下暂无初选照片。可切换题材或自行添加片段。":"正在从原片整理可选照片…";
}
function queuePaint(a){
  if(document.hidden){a.dirty=true;return;}
  if(a.paintTimer)return;
  a.paintTimer=setTimeout(()=>{
    a.paintTimer=null;if(a!==active)return;
    if(document.hidden){a.dirty=true;return;}
    showChapters();refreshOverview(a,true);
  },a.firstPaint?650:0);
  a.firstPaint=true;
}
function indexMessage(a,text,done,total,tab=text,checked=null){
  if(a!==active)return;
  a.tabBusy=!!total||!!a.warming;
  a.awaitFocus=!a.tabBusy&&away();
  a.tabProgress=tab;updateTab();
  $("index-state").hidden=false;
  if($("index-message").textContent!==text)$("index-message").textContent=text;
  const detail=$("index-detail");
  detail.textContent=checked===null?"":a.warming?"正在分析首批画面":"已检查 "+checked+" 段";
  detail.hidden=!detail.textContent;
  const meter=$("index-progress");
  meter.hidden=!total;
  if(total){meter.max=total;meter.value=done;}
}
function partTitle(part){
  const counts=new Map();
  for(const p of part.overview||[])if(p.genre!=="other")counts.set(p.genre,(counts.get(p.genre)||0)+1);
  const key=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0];
  const observed=part.overview?.find(p=>p.genre===key);
  return observed?.evidence||({portrait:"人物镜头",food:"餐食特写"}[key])||genreLabels[key]||"旅行片段";
}
function indexedPart(part,overview){
  const indexed={...part,overview};
  delete indexed.previews;
  indexed.name=partTitle(indexed);
  // Keep the sidebar cover connected to an actual selectable moment.
  const representative=overview.find(item=>item.time===part.coverTime&&item.genre!=="other")||
    overview.find(item=>item.genre!=="other")||overview[0];
  indexed.coverTime=representative.time;indexed.poster=representative.poster;
  return indexed;
}
function finalFormat(a){return albumFormat(a,destination);}
async function finishAesthetics(a,signal){
  if(a.finalScoring)return a.finalScoring;
  const run=async()=>{
    while(a===active&&!signal.aborted){
      const f=finalFormat(a),local=new AbortController();
      const same=()=>a===active&&finalFormat(a).scope===f.scope&&!local.signal.aborted;
      const cancel=()=>local.abort();a.formatScoring={scope:f.scope,cancel};
      const parent=a.controller.signal;
      signal.addEventListener("abort",cancel,{once:true});parent.addEventListener("abort",cancel,{once:true});
      if(signal.aborted||parent.aborted)cancel();
      $("retry-aesthetic").hidden=true;
      let persisted=-1;
      try{
        const assessment=await refineFinalAlbum(a,f,local.signal,same,(n,total,phase)=>{
          if(same())indexMessage(a,(phase==="extension"?"正在补评更多画面 ":"正在精评首次推荐 ")+n+" / "+total,n,total,(phase==="extension"?"补评 ":"精评 ")+n+"/"+total);
        },async snapshot=>{
          if(!same())return;
          // An open preview defers repaint in refreshOverview. An ongoing
          // personal album is refreshed after the final batch.
          if(!taste.model||snapshot.extensionDone===0)refreshOverview(a,true);
          if(!a.session&&a.key&&!a.pendingRecognition?.length&&
            (persisted<0||snapshot.phase==="complete"||snapshot.extensionDone-persisted>=36)){
            const saved=await rememberIndex(a.key,listed(a).filter(p=>!p.manual&&!p.legacy),a.sampled,snapshot);
            if(saved&&snapshot.phase==="complete")a.persistedFinal=snapshot;
            persisted=snapshot.extensionDone;
          }
        });
        if(!same())continue;
        a.finalAssessment=assessment;a.finalAestheticError=false;
        return true;
      }catch(e){
        signal.throwIfAborted();if(a!==active||parent.aborted)return false;if(!same())continue;
        if(a.finalAssessment?.version!==finalQueueVersion||a.finalAssessment.scope!==f.scope)a.finalAssessment=null;
        if(organizing&&(graphicsLost.aborted||/compile (fragment|vertex) shader|context lost/i.test(e?.message)))throw e;
        a.finalAestheticError=true;console.warn("旅行照片精评暂未完成",e);
        return false;
      }finally{
        signal.removeEventListener("abort",cancel);parent.removeEventListener("abort",cancel);
        if(a.formatScoring?.cancel===cancel)a.formatScoring=null;
      }
    }
    signal.throwIfAborted();return false;
  };
  a.finalScoring=run().finally(()=>{a.finalScoring=null;});return a.finalScoring;
}
function recognitionState(a,missing){
  if(a!==active)return;
  a.missing=missing;
  a.report.finish(missing.length?"RECOGNITION_PENDING":a.finalAestheticError?"SCORE_PENDING":"OK");
  indexMessage(a,missing.length?"基础整理完成 · "+missing.join("、")+"识别待补":"已检查 "+a.sampled+" 处"+(a.finalAestheticError?" · 照片精评未完成":""),null,null,
    missing.length?"识别待补":a.finalAestheticError?"精评待补":"选片完成");
  $("index-progress").hidden=true;$("retry-models").hidden=!missing.length;$("retry-aesthetic").hidden=!a.finalAestheticError;
}
async function retryRecognition(a){
  if(organizing||!a?.pendingRecognition?.length)return;
  const control=new AbortController(),signal=control.signal;
  organizing=control;$("retry-models").hidden=true;indexMessage(a,"重新载入识别模型…");
  try{
    const models=await prepareScanWeights(a,signal);signal.throwIfAborted();
    if(models.missing.includes("旅行选片"))throw Error("选片模型加载未完成，请重试。");
    if(!a.missing.some(name=>!models.missing.includes(name))){recognitionState(a,models.missing);return;}
    const updated=new Map();
    for(const [index,part] of a.pendingRecognition.entries()){
      indexMessage(a,"正在补全题材 "+(index+1)+" / "+a.pendingRecognition.length,index,a.pendingRecognition.length);
      const overview=await inspectShot(a,part,models,signal,part.supplemental);signal.throwIfAborted();
      if(overview.length)updated.set(part.chapter,indexedPart(part,overview));
    }
    const retained=[];
    for(const part of a.parts){
      if(part.whole||part.manual||part.legacy){if(!part.whole)part.recognitionChanged=true;retained.push(part);continue;}
      const replacement=updated.get(part.chapter);
      if(replacement){Object.assign(part,replacement,{results:part.results,recognitionChanged:true});updated.delete(part.chapter);retained.push(part);}
      else releasePart(part);
    }
    a.parts=[...retained,...updated.values()];
    a.finalAssessment=null;
    if(!models.missing.length)a.pendingRecognition=null;
    await finishAesthetics(a,signal);signal.throwIfAborted();
    if(!models.missing.length&&!a.session)await rememberIndex(a.key,listed(a).filter(p=>!p.manual&&!p.legacy),a.sampled,a.finalAssessment);
    signal.throwIfAborted();recognitionState(a,models.missing);showChapters();
    if(!a.parts.includes(currentPart))selectPart(a,a.parts[0]);
    else if(currentPart?.recognitionChanged&&!document.querySelector("dialog[open]"))selectPart(a,currentPart);
    else refreshOverview(a);
  }catch(error){
    if(!signal.aborted&&a===active){indexMessage(a,"补全中断 · 可再次尝试");$("index-progress").hidden=true;$("retry-models").hidden=false;}
  }finally{if(organizing===control)organizing=null;}
}
async function organize(a,cached){
  const control=new AbortController();organizing=control;
  const signal=control.signal,pending=[],alternates=[];let working=null,ended=false,done=0,total=0;
  function interrupted(){
    if(a!==active||signal.aborted)return;
    control.abort();
    a.graphicsError=true;a.preparingScan=false;a.warming=false;a.indexDone=true;
    a.report.finish("GRAPHICS_RESET");
    a.indexError=Error(a.savedProgress
      ?"图形加速中断。请刷新页面，重新导入同一视频后选择继续扫描或复用扫描结果。"
      :"图形加速中断。请先导出需要的照片，再刷新页面并重新导入视频。");
    renderModelDownload();
    indexMessage(a,a.savedProgress?"图形加速中断 · 进度已保存":"图形加速中断",null,null,"选片中断");
    refreshOverview(a,true);status(a.indexError.message);
  }
  graphicsLost.addEventListener("abort",interrupted,{once:true});
  try{
    signal.throwIfAborted();
    a.savedProgress=!!(cached?.checkpoint||cached?.parts?.length);
    if(graphicsLost.aborted){interrupted();return;}
    if(!cached?.parts?.length||cached.checkpoint){
      a.report.step("weights");a.preparingScan=true;renderModelDownload();
    }
    if(!a.compute){
      a.connecting=connectVision(a,(model,state)=>{
        if(a!==active)return;
        a.weightState=state;
        weightChanged(model,state);
      });
      await a.connecting;
      signal.throwIfAborted();
    }
    if(cached?.parts?.length&&!cached.checkpoint){
      a.report.step("index");
      a.parts.push(...cached.parts.map(p=>({...p,results:{}})));a.indexDone=true;a.sampled=cached.sampled;
      a.finalAssessment=cached.finalAssessment||null;
      showChapters();refreshOverview(a);
      a.report.step("score");
      const scored=await finishAesthetics(a,signal);signal.throwIfAborted();
      if(!a.session&&(cached.finalAssessment?.scope!==a.finalAssessment?.scope||cached.finalAssessment?.version!==a.finalAssessment?.version))
        await rememberIndex(a.key,listed(a).filter(p=>!p.manual&&!p.legacy),a.sampled,a.finalAssessment);
      recognitionState(a,[]);
      if(scored)indexMessage(a,"已恢复索引 · "+cached.sampled+" 处");
      refreshOverview(a);return;
    }
    renderModelDownload();refreshOverview(a);
    $("index-progress").hidden=true;
    const models=await prepareScanWeights(a,signal);
    signal.throwIfAborted();
    if(models.missing.includes("旅行选片"))throw Error("选片模型加载未完成，请重试。");
    if(models.missing.length)a.pendingRecognition=[];
    a.report.step("warm");
    a.preparingScan=false;a.warming=true;a.reviewStage=0;renderModelDownload();refreshOverview(a);
    indexMessage(a,"正在准备扫描原片");
    // The first inference now contributes to the album. Do not decode and
    // score a throwaway frame before starting discovery.
    function ready(){
      if(!a.warming)return;
      a.warming=false;a.showWeightsReady=false;renderModelDownload();
      a.report.step("scan");
    }
    let sampled=0,sampleTotal=1;
    function scanProgress(){
      const {label,tab}=scanStatus(sampled,sampleTotal,done);
      indexMessage(a,label,sampled,sampleTotal,a.warming?"分析首批画面":tab,done);
    }
    function pump(){
      if(working)return;
      working=(async()=>{
        while(pending.length||alternates.length){
          signal.throwIfAborted();const supplemental=!pending.length,part=supplemental?alternates.shift():pending.shift();
          if(a.pendingRecognition)a.pendingRecognition.push(part);
          const overview=await inspectShot(a,part,models,signal,supplemental);signal.throwIfAborted();
          ready();
          if(overview.length){
            a.parts.push(indexedPart(part,overview));queuePaint(a);taste.candidates(a);
          }
          done++;
          if(document.hidden)a.report.backgroundCheck();
          if(ended)indexMessage(a,"辨认题材 "+done+" / "+total,done,total);
          else scanProgress();
        }
      })();
      // Store rejections so that a failed inference cannot become an unhandled event while decoding continues.
      working.then(()=>{working=null;if(pending.length||alternates.length)pump();},err=>{a.indexError=err;working=null;});
    }
    scanProgress();
    const found=await discoverSegments(a,signal,(i,n)=>{
      sampled=i;sampleTotal=n;scanProgress();
    },batch=>{
      if(a.indexError)throw a.indexError;
      pending.push(...batch);total+=batch.length;pump();return working;
    },batch=>{
      if(a.indexError)throw a.indexError;
      alternates.push(...batch);total+=batch.length;pump();return working;
    },a.session||models.missing.length?null:{
      checkpoint:cached?.checkpoint,
      restore(checkpoint){
        signal.throwIfAborted();
        a.parts.push(...cached.parts.map(p=>({...p,results:{}})));
        total=done=checkpoint.checked;
        ready();a.report.step("resume");
        showChapters();refreshOverview(a);
      },
      async save(state){
        if(a.indexError||signal.aborted||a.scanSaveFailed)return;
        const rows=listed(a).filter(p=>!p.manual&&!p.legacy);
        const saved=await rememberIndex(a.key,rows,state.sampled,null,{...state,checked:done});
        if(saved)a.savedProgress=true;
        if(!saved&&a===active){
          a.scanSaveFailed=true;
          notice("扫描可以继续，本机暂时无法保存扫描进度。",true);
        }
      }
    },{collect:false});
    ended=true;
    while(working){await working;}
    if(a.indexError)throw a.indexError;
    signal.throwIfAborted();ready();a.indexDone=true;a.refining=true;a.sampled=found.sampled;
    const discovered=listed(a).filter(p=>!p.manual&&!p.legacy);
    showChapters();refreshOverview(a,true);
    // Keep the completed index independently of the more expensive scoring pass.
    // A graphics reset on the first crop must not discard a long scan.
    if(!models.missing.length&&!a.session){
      a.savedProgress=await rememberIndex(a.key,discovered,found.sampled)||a.savedProgress;
      signal.throwIfAborted();
    }
    a.report.step("score");
    await finishAesthetics(a,signal);signal.throwIfAborted();
    a.refining=false;recognitionState(a,models.missing);refreshOverview(a,true);
    if(!models.missing.length&&!a.session&&a.persistedFinal!==a.finalAssessment)await rememberIndex(a.key,discovered,found.sampled,a.finalAssessment);
  }catch(e){
    if(graphicsLost.aborted||/compile (fragment|vertex) shader|context lost/i.test(e?.message)){
      interrupted();return;
    }
    if(!signal.aborted&&a===active){control.abort();a.indexDone=true;a.warming=false;
      a.indexError??=e;
      a.report.finish(a.preparingScan?"WEIGHTS_FAILED":"SCAN_FAILED");
      indexMessage(a,a.preparingScan?"模型准备中断，尚未开始扫描":"整理中断 · 已保留可用片段");$("index-progress").hidden=true;
      refreshOverview(a);status(a.indexError.message||"全片整理未完成。",true);}
  }finally{
    a.refining=false;graphicsLost.removeEventListener("abort",interrupted);
    a.preparingScan=false;a.warming=false;if(a===active)renderModelDownload();
    if(organizing===control)organizing=null;
  }
}
let importTicket=0,pendingSource=null,pendingChoice=null,reusePersonalPreference=false;
function finishChoice(answer){
  const resolve=pendingChoice;pendingChoice=null;
  if(resolve)resolve(answer);
}
function endImport(){
  document.body.classList.remove("importing");$("import-state").hidden=true;
}
function cancelImport(){
  ++importTicket;pendingSource?.close();pendingSource=null;finishChoice("cancel");endImport();uncoverImport();
  $(active?"import":"intake-import").focus({preventScroll:true});
}
$("cancel-import").onclick=cancelImport;
$("start-fresh").onclick=()=>finishChoice("fresh");
$("continue-import").onclick=()=>finishChoice("resume");
$("import-state").onkeydown=e=>{if(e.key==="Escape"){e.preventDefault();cancelImport();}};
function chooseImport(known,draft,cached){
  $("import-message").textContent=known?"本机有这段视频的选片记录。全新体验会重新整理，单独记录本次偏好。":"这是一段新视频。全新体验从通用推荐开始，也可以沿用你之前选好的偏好。";
  if(known){
    const count=draft?.photos.length||0;
    const progress=cached?.checkpoint;
    const details=[count?"已选 "+count+" 张":"",draft?.platform?.name,
      progress?"扫描至 "+Math.floor(progress.pos*100/progress.times.length)+"%":cached?"扫描已完成":""].filter(Boolean);
    $("import-message").textContent=(details.join(" · ")||"本机有这段视频的记录")+"。全新体验仅在本页有效，不覆盖已有记录。";
  }
  $("continue-import").textContent=draft?"继续上次选片":cached?.checkpoint?"继续扫描":cached?"复用扫描结果":known?"沿用本机记录":"沿用选片偏好";
  $("import-decisions").hidden=false;
  $("start-fresh").classList.toggle("primary",!known);
  $("continue-import").classList.toggle("primary",known);
  $(known?"continue-import":"start-fresh").focus({preventScroll:true});
  return new Promise(resolve=>{pendingChoice=resolve;});
}
async function openAsset(file,deepLink=false,resume=false,source=prepareImport(file)){
  pendingSource?.close();pendingSource=source;
  finishChoice("cancel");
  const ticket=++importTicket;let a,video;
  let session=active?.session||entrySession;
  const fromStudio=$("taste-dialog").open;
  $("import-state").hidden=false;document.body.classList.add("importing");$("import-decisions").hidden=true;
  $("import-filename").textContent=file.name;$("import-message").textContent="正在读取视频…";
  if(!fromStudio)$("cancel-import").focus({preventScroll:true});
  $("source-error").hidden=true;$("intake-error").hidden=true;
  try{
    video=await source.ready;
    if(ticket!==importTicket)return;
    let sample,key,width,height,duration,poster,posterTime;
    width=video.videoWidth;height=video.videoHeight;duration=video.duration;
    if(!Number.isFinite(duration)||duration<=0||!width||!height)throw Error("视频没有可读取的画面");
    const thumb=document.createElement("canvas"),scale=Math.min(1,360/Math.max(width,height));
    thumb.width=Math.max(1,Math.round(width*scale));thumb.height=Math.max(1,Math.round(height*scale));
    thumb.getContext("2d").drawImage(video,0,0,thumb.width,thumb.height);poster=thumb.toDataURL("image/jpeg",.84);posterTime=video.currentTime;
    [sample,key]=await Promise.all([isCaseFile(file,duration),sourceKey(file)]);
    if(ticket!==importTicket)return;
    let cached=null,draft=null,ranges=[],storageError=false;
    if(!session){
      [cached,draft]=await Promise.all([recallIndex(key),readSelection(key,width,height,duration).catch(()=>{storageError=true;return null;}),initialProfile.then(()=>taste.loadProfile()).catch(()=>{})]);
      if(ticket!==importTicket)return;
      ranges=manualRanges(key,duration);
      const filmKey=sample?film.id:key;
      const known=!!draft||!!cached?.checkpoint||!!cached?.parts?.length||!!ranges.length||taste.answers.some(row=>row.film===filmKey);
      if(!resume&&!fromStudio&&(known||taste.model&&!reusePersonalPreference)){
        const choice=await chooseImport(known,draft,cached);
        if(ticket!==importTicket||choice==="cancel")return;
        if(choice==="fresh"){session=newSession();cached=null;draft=null;ranges=[];}
        else reusePersonalPreference=!!taste.model;
      }
    }
    if(resume&&session&&file===active?.blob){
      draft=gallery.snapshot();
      ranges=active.parts.filter(p=>p.manual).map(({name,start,end,chapter,manual,poster,coverTime})=>({name,start,end,chapter,manual,poster,coverTime,results:{}}));
    }else if(gallery.unsaved&&!confirm("更换视频会清除本次体验中的已选照片和调色记录。仍要更换吗？")){
      cancelImport();return;
    }
    if(session&&!active?.session){destination=destinations[0];$("platform").value=destination.id;}
    if(!fromStudio)await coverImport();
    if(ticket!==importTicket)return;
    pendingSource=null;
    taste.useStore(session?.preferences||localPreferences);
    a=newAsset(file.name.replace(/\.[^./]+$/,""),file,session);a.sample=sample?film:null;a.key=key;
    a.genreEdits=readGenreEdits(a);a.posterTime=posterTime;
    assetReady(a,width,height,duration);a.parts.push(...ranges);$("asset-poster").src=poster;$("asset-poster").hidden=false;
    if(draft){
      if(draft.platform&&!(deepLink&&initial.has("platform")))destination=draft.platform;
      $("platform").value=destination.id;
      a.formats=draft.formats;a.upright=draft.upright;
      if(!session)notice("已恢复 "+draft.photos.length+" 张已选照片"+(draft.missing?"，另有 "+draft.missing+" 张取景无法匹配。":"，沿用上次的取景设置。"),!!draft.missing);
    }else if(session)notice("全新体验仅在本页有效，不保存选片草稿。");
    else if(storageError)notice("本机记录暂时无法读取，请在离开前导出已选照片。",true);
    if(session&&draft)notice("已保留本次选择。全新体验仅在本页有效，请在离开前导出照片。");
    a.hasDraft=!!draft;
    gallery.restore(draft);
    a.draftReady=!storageError;
    endImport();uncoverImport();
    if(!fromStudio){$("asset-name").focus({preventScroll:true});window.scrollTo({top:0,behavior:"instant"});}
    if(a.sample){a.name=film.title;$("asset-name").textContent=a.name;}
    if(!cached?.parts?.length&&!draft?.photos?.length)a.stopPreview=quickLook(a,$("quick-look"),poster,openAt);
    deepLink=deepLink&&!session;
    const requested=deepLink?initial.get("mode"):null;
    if(Object.hasOwn(genreLabels,requested))setMode(requested);
    if(deepLink&&destination.formats.includes(initial.get("ratio")))a.formats[destination.id]=initial.get("ratio");
    if(!requested)setMode("auto");
    const legacy=a.sample&&deepLink?chapters.find(p=>p.id===initial.get("chapter")):null;
    if(legacy){
      const part={...legacy,chapter:legacy.id,legacy:true,results:{}};a.parts.push(part);
      a.initialChoice=initial.has("pick")?Math.max(0,Number(initial.get("pick"))-1):-1;
      selectPart(a,part);
    }else selectPart(a,a.parts[0]);
    if(deepLink&&initial.get("view")==="kept")openPersonalAlbum("kept");
    if(a.parts.some(p=>p.chapter))readCovers(a,listed(a),()=>{if(a===active)showChapters();}).catch(()=>{});
    if($("taste-dialog").open)taste.start();
    a.scanPlayer=scanPlayer(video);
    await startIndex(a,cached);
  }catch(e){
    if(ticket!==importTicket||a?.controller.signal.aborted)return;
    endImport();uncoverImport();
    if(a&&a===active){a.controller.abort();URL.revokeObjectURL(a.url);active=null;currentPart=null;taste.useStore(entrySession?.preferences||localPreferences);gallery.reset(null);showIntake();}
    const message=$(active?"source-error":"intake-error");
    message.textContent=(e.message||"文件读取失败")+"。请重新选择可播放的视频文件。";message.hidden=false;
    taste.importError(message.textContent);
  }finally{
    // No new requests after this point. Wait for any native frame already in use.
    if(a?.scanPlayer){
      const acquire=a.scanPlayer;
      delete a.scanPlayer;
      const last=await acquire();
      last.release();
    }
    if(pendingSource===source)pendingSource=null;
    source.close();
  }
}
function saveManualParts(a){return !!a.session||saveRanges(a.key,a.parts);}
function releasePart(part){
  for(const result of Object.values(part?.results||{}))releaseResult(result);
}
function releaseResult(result){
  for(const list of Object.values(result.thumbs||{}))
    for(const url of list)if(url?.startsWith("blob:"))URL.revokeObjectURL(url);
}
function showPartOverview(a,part,ratio){
  const options=overviewAlbum({...a,parts:[part],partScope:part},ratio,mode);
  if(!options.length&&!taste.model)return false;
  $("develop-preview").hidden=true;
  gallery.render({options,ratio,mode,topic,part,thumbs:[],scope:part.chapter+"/"+topic+"/"+ratio.key,platform:destination.name,title:part.name});
  return true;
}

async function selectPart(a,part,rescan=false) {
  if(currentPart?.whole&&!part.whole){
    overviewBookmark={album:gallery.bookmark(),topic,destination,format:a.formats[destination.id],query:$("find-part").value};
  }else if(currentPart&&!currentPart.whole&&part.whole&&overviewBookmark){
    const saved=overviewBookmark;overviewBookmark=null;
    setMode(saved.topic);destination=saved.destination;$("platform").value=destination.id;
    if(saved.format)a.formats[destination.id]=saved.format;else delete a.formats[destination.id];
    $("find-part").value=saved.query;gallery.restoreBookmark(saved.album);
  }
  closeOrigin();closeRetouch();if(photoDialog.open)photoDialog.close();clearScan();showRange(a,part);
  if(part.whole){syncFormat();status("");refreshOverview(a);return;}
  if(part.recognitionChanged){
    for(const previous of Object.values(part.results))releaseResult(previous);
    part.results={};part.scans={};delete part.recognitionChanged;
  }
  const choice=mode;
  if(part.results[choice]&&!rescan){await showFormat(a,part);return;}
  const controller=new AbortController();scanning=controller;
  hideResults();syncFormat();if(!showPartOverview(a,part,formatFor().ratio))previewPart(part);busy();status("正在比较片段内的相邻画面…");
  try {
    await ensureMedia(a);controller.signal.throwIfAborted();
    const scanMode=part.target && choice==="portrait"?"portrait":"auto";
    part.scans??={};
    if(rescan){
      delete part.scans[scanMode];
      for(const cached of Object.values(part.results))releaseResult(cached);
      part.results={};
    }
    if(!part.scans[scanMode]){
      status("正在准备选片模型…");
      await prepareScanWeights(a,controller.signal);controller.signal.throwIfAborted();
      status("正在比较片段内的相邻画面…");
    }
    const result=part.scans[scanMode]||await analyzePhotos(a,part,{signal:controller.signal,mode:scanMode,progress:message=>{
      if(scanning===controller)status(message);
    }});
    controller.signal.throwIfAborted();
    part.scans[scanMode]=result;
    result.aestheticCache??=new Map();
    part.results[choice]={...result,selected:{},images:{},thumbs:{},reviewed:{}};scanning=null;
    await showFormat(a,part);
  } catch(error) {
    if(scanning===controller && !controller.signal.aborted){showPartOverview(a,part,formatFor().ratio);status(error.message||"本段选片未完成。",true);}
  } finally {
    if(scanning===controller){scanning=null;busy();}
  }
}

async function showFormat(a,part){
  const result=part.results[mode];if(!result)return;
  developing?.abort();developing=null;syncFormat(result);
  const {ratio}=formatFor(result),raw=choicesFor(result.picks[ratio.key]);
  const options=result.reviewed[ratio.key]??raw.filter(p=>mode==="auto"||p.genre===mode||mode==="food"&&p.genre==="landscape");
  if(!options.length){
    result.reviewed[ratio.key]=[];showChapters();
    if(showPartOverview(a,part,ratio)){busy();status("当前画幅没有新增精选。");return;}
    hideResults();busy();updateAddress(a,part,ratio,0);
    const genre=mode==="auto"?"照片":genreLabels[mode];
    const reason=raw.some(p=>mode==="auto"||p.genre===mode)?"原色裁图未通过本次精选。":"未找到主体和取景都合适的画面。";
    status("本段留下 0 张"+ratio.label+" "+genre+"。"+reason+"可换画幅或片段。");return;
  }
  if(result.thumbs[ratio.key]){render(a,part,result,ratio,options);busy();return;}
  const control=new AbortController();developing=control;
  if(!showPartOverview(a,part,ratio))hideResults();busy();status("正在从源帧裁出 "+ratio.label+" 的候选…");
  try{
    await ensureMedia(a);control.signal.throwIfAborted();
    const reviewed=await assessCrops(a,options,control.signal,(i,n)=>status("评估 "+ratio.label+" 原色裁图 "+i+" / "+n),result.aestheticCache,mode);
    control.signal.throwIfAborted();
    result.reviewed[ratio.key]=reviewed.map(row=>row.pick);showChapters();
    result.thumbs[ratio.key]=reviewed.map(row=>URL.createObjectURL(row.blob));
    result.images[ratio.key]=Array(reviewed.length).fill(null);
    if(reviewed.length)render(a,part,result,ratio,result.reviewed[ratio.key]);
    else if(showPartOverview(a,part,ratio))status("当前画幅没有新增精选。");
    else{updateAddress(a,part,ratio,0);status("本段留下 0 张 "+ratio.label+" 照片。原色裁图未通过本次精选。可换画幅或片段。");}
  }catch(error){if(developing===control&&!control.signal.aborted)status(error.message||"候选图读取失败。",true);}
  finally{if(developing===control){developing=null;busy();}}
}

function updateAddress(a,part,ratio,index){
  const url=new URL(location.href);
  for(const k of ["sample","chapter","platform","ratio","pick","mode"])url.searchParams.delete(k);
  if(a.sample){
    if(part.chapter)url.searchParams.set("chapter",part.chapter);
    url.searchParams.set("platform",destination.id);
    url.searchParams.set("ratio",ratio.key);
    url.searchParams.set("mode",topic);
    if(index>0 && part.chapter)url.searchParams.set("pick",String(index+1));
  }
  if(url.href!==location.href)history.replaceState(null,"",url);
}

function render(a,part,result,ratio,options){
  status("");$("status-line").classList.add("summarized");$("develop-preview").hidden=true;
  const shown=[],thumbs=[];
  options.forEach((p,i)=>{
    const pick=correctedPhoto(a,ratio,{...p,chapter:p.chapter||part.chapter,partName:part.name});
    if(mode!=="auto"&&pick.genre!==mode)return;
    shown.push(pick);thumbs.push(result.thumbs[ratio.key]?.[i]);
  });
  const earlier=overviewAlbum({...a,parts:[part],partScope:part},ratio,mode).filter(p=>!shown.some(other=>other.genre===p.genre&&Math.abs(other.time-p.time)<.6));
  gallery.render({options:includeGenreEdits(a,ratio,mode,[...shown,...earlier],part),ratio,mode,topic,part,thumbs,scope:part.chapter+"/"+topic+"/"+ratio.key,platform:destination.name,title:part.name});
  if(a.initialChoice>=0){const i=a.initialChoice;a.initialChoice=-1;gallery.openFirst(i);}
}
async function showOriginal(a,ratio,pick,opener) {
  showing?.abort();const check=new AbortController();showing=check;
  const box=$("origin-frame");box.hidden=true;box.querySelector("canvas")?.remove();
  $("origin-title").textContent=ratio.label+" 的原帧取景";$("origin-note").textContent="正在读取原帧…";
  if(!dialog.open)openSheet(dialog,opener);
  try {
    await ensureMedia(a);check.signal.throwIfAborted();
    const image=await originalFrame(a,pick,check.signal);
    check.signal.throwIfAborted();
    image.setAttribute("aria-label","所选时刻的原始画面与裁框");box.prepend(image);
    const c=pick.crop, outline=$("crop-outline");
    Object.assign(outline.style,{left:100*c.x/a.width+"%",top:100*c.y/a.height+"%",width:100*c.w/a.width+"%",height:100*c.h/a.height+"%"});
    box.hidden=false;$("origin-note").textContent=(pick.exact?"":"约 ")+stamp(pick.time)+" · 亮框内是下载的照片。";
  } catch(error){if(!check.signal.aborted)$("origin-note").textContent=error.message||"原帧读取失败，可关闭后重试。";}
}
dialog.addEventListener("close",()=>{if(!dialog.open)closeOrigin();});
async function openAt(time,focus=false){
  const a=active;if(!a?.url)return;
  syncPartMenu(a);player.pause();
  const panel=$("range-panel");panel.hidden=false;$("range-open").setAttribute("aria-expanded","true");$("range-open").textContent="收起原片";
  a.playerTarget=Number(time)||0;
  if(player.getAttribute("src")!==a.url){
    player.src=a.url;player.volume=.40;player.load();
    if(player.readyState<1)await new Promise(resolve=>{
      const done=()=>{clearTimeout(timer);player.removeEventListener("loadedmetadata",done);player.removeEventListener("error",done);resolve();};
      const timer=setTimeout(done,8000);player.addEventListener("loadedmetadata",done);player.addEventListener("error",done);
    });
  }
  if(a!==active||panel.hidden)return;
  strip.sync(a);
  try{await seekVideo(player,a.playerTarget);}catch(e){if(a===active)$("range-error").textContent=e.message;}
  if(focus)panel.scrollIntoView({block:"nearest"});
}
// Both entry points operate the same player, including when a timestamp opens it.
const coverButton=$("poster-open"),rangeButton=$("range-open");
function syncPoster(){
  coverButton.disabled=rangeButton.hidden||rangeButton.disabled;
  coverButton.setAttribute("aria-expanded",rangeButton.getAttribute("aria-expanded"));
  coverButton.setAttribute("aria-label",rangeButton.textContent);
}
new MutationObserver(syncPoster).observe(rangeButton,{attributes:true,attributeFilter:["hidden","disabled","aria-expanded"],childList:true});
coverButton.onclick=()=>rangeButton.click();
$("range-open").onclick=()=>{
  if($("range-panel").hidden){openAt(currentPart?.start||0);return;}
  $("range-panel").hidden=true;strip.hide();$("range-open").setAttribute("aria-expanded","false");$("range-open").textContent="查看原片与范围";player.pause();
};
$("whole-film").onclick=()=>{
  if(!active||currentPart?.whole)return;
  selectPart(active,active.parts[0]);
  $("result-title").focus({preventScroll:true});
};
$("rename-range").onclick=()=>{
  const field=$("range-name");field.hidden=!field.hidden;
  $("rename-range").setAttribute("aria-expanded",String(!field.hidden));
  if(!field.hidden){field.focus();field.select();}
};
$("find-part").oninput=()=>showChapters();
$("find-part").onkeydown=e=>{
  if(e.key==="Enter")$("chapter-list").querySelector("button")?.click();
  if(e.key==="Escape"){$("find-part").value="";showChapters();}
};
$("remove-range").onclick=()=>{
  const a=active,p=currentPart;if(!p?.manual)return;
  releasePart(a.removed);
  a.parts=a.parts.filter(other=>other!==p);a.removed=p;saveManualParts(a);selectPart(a,a.parts[0]);
  $("undo-range").hidden=false;$("album-status").textContent="已移除「"+p.name+"」。";
};
$("undo-range").onclick=()=>{
  const a=active,p=a?.removed;if(!p)return;
  if(!a.parts.some(other=>other.chapter===p.chapter))a.parts.push(p);
  saveManualParts(a);a.removed=null;$("undo-range").hidden=true;$("album-status").textContent="已恢复自选片段。";showChapters();syncPartMenu(a);
};
$("rail-toggle").onclick=()=>{
  const value=$("chapters").toggleAttribute("data-expanded");$("rail-toggle").setAttribute("aria-expanded",String(value));$("rail-toggle").textContent=value?"收起":"展开";
};
$("add-range").onclick=async()=>{
  if(!active?.duration)return;
  const source=active;
  const t=!$("range-panel").hidden&&player.readyState?player.currentTime:currentPart?.start||0;
  const begin=Math.min(t,Math.max(0,active.duration-.5));
  await openAt(begin,true);if(active!==source||$("range-panel").hidden)return;
  $("start").value=sourceClock(begin);$("end").value=sourceClock(Math.min(active.duration,begin+12));strip.sync(active);
  $("range-name").value="";$("start").focus({preventScroll:true});$("start").select();
};
$("parts").onchange=()=>{const p=active?.parts[Number($("parts").value)];if(p)selectPart(active,p);};
for(const [button,field] of [["pin-start","start"],["pin-end","end"]]){
  $(field).addEventListener("change",()=>strip.sync(active));
  $(button).onclick=()=>{if(player.readyState){
    $(field).value=sourceClock(player.currentTime);$("range-error").textContent="";strip.sync(active);
    $(button).setAttribute("data-applied","");setTimeout(()=>$(button).removeAttribute("data-applied"),550);
  }};
}
const marking=$("subject-dialog"),surface=$("subject-frame");
let mark;
function drawMark(){
  const ctx=surface.getContext("2d");
  ctx.drawImage(mark.image,0,0);
  if(!mark.point)return;
  const {x,y}=mark.point,r=Math.max(10,surface.width*.022);
  ctx.beginPath();ctx.arc(x*surface.width,y*surface.height,r,0,2*Math.PI);
  ctx.strokeStyle="#19261b";ctx.lineWidth=6;ctx.stroke();
  ctx.strokeStyle="#ccfc96";ctx.lineWidth=3;ctx.stroke();
}
$("subject-open").onclick=()=>{
  if(player.readyState<2 || !currentPart){$("range-error").textContent="请先播放或定位到能看清主角的画面。";return;}
  player.pause();
  const time=player.currentTime,part=currentPart;
  if(time<part.start-.001 || time>part.end+.001){$("range-error").textContent="请先将播放位置移到当前片段内。";return;}
  const scale=Math.min(1,720/player.videoWidth);surface.width=Math.max(1,Math.round(player.videoWidth*scale));surface.height=Math.max(1,Math.round(player.videoHeight*scale));
  const image=document.createElement("canvas");image.width=surface.width;image.height=surface.height;
  image.getContext("2d").drawImage(player,0,0,image.width,image.height);
  mark={asset:active,part,image,time,point:null};
  $("subject-apply").disabled=true;$("range-error").textContent="";drawMark();openSheet(marking,$("subject-open"));surface.focus();
};
function markAt(x,y){
  if(!mark)return;
  mark.point={x:Math.min(1,Math.max(0,x)),y:Math.min(1,Math.max(0,y))};
  $("subject-apply").disabled=false;drawMark();
}
surface.onclick=e=>{const box=surface.getBoundingClientRect();markAt((e.clientX-box.left)/box.width,(e.clientY-box.top)/box.height);};
surface.onkeydown=e=>{
  if(!mark)return;
  const delta={ArrowLeft:[-.025,0],ArrowRight:[.025,0],ArrowUp:[0,-.025],ArrowDown:[0,.025]}[e.key];
  const p=mark.point||{x:.5,y:.5};
  if(delta){e.preventDefault();markAt(p.x+delta[0],p.y+delta[1]);}
  if(e.key==="Enter"){e.preventDefault();if(mark.point)$("subject-apply").click();else markAt(.5,.5);}
};
$("subject-apply").onclick=()=>{
  if(!mark?.point || mark.asset!==active || currentPart!==mark.part)return;
  const t=mark.time,parent=mark.part,part={name:"指定人物 · "+clockShort(t),chapter:"subject-"+Math.round(t*1000),start:Math.max(parent.start,t-3),end:Math.min(parent.end,t+3),target:{time:t,...mark.point},results:{}};
  marking.close();active.parts.push(part);setMode("portrait");
  $("range-panel").hidden=true;strip.hide();$("range-open").textContent="查看原片与范围";$("range-open").setAttribute("aria-expanded","false");
  selectPart(active,part);
};
marking.onclose=()=>{mark=null;};
$("range-form").onsubmit=e=>{
  e.preventDefault();
  const a=active;if(!a?.duration)return;
  a.autoBrowse=false;
  const start=readTime($("start").value);let end=readTime($("end").value);
  if(Math.abs(end-a.duration)<.00051)end=a.duration;
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>a.duration||end<=start){
    $("range-error").textContent="请输入分:秒或秒数，结束时间须晚于开始且在原片内。";return;
  }
  let part=a.parts.find(p=>p.manual&&Math.abs(p.start-start)<.001&&Math.abs(p.end-end)<.001);
  const name=$("range-name").value.trim()||clockShort(start)+" – "+clockShort(end);
  if(part)part.name=name;
  else{part={start,end,name,manual:true,chapter:"user-"+Math.round(start*1000)+"-"+Math.round(end*1000),results:{},coverTime:(start+end)/2};a.parts.push(part);}
  const saved=saveManualParts(a);$("range-panel").hidden=true;strip.hide();player.pause();$("range-open").textContent="查看原片与范围";$("range-open").setAttribute("aria-expanded","false");
  selectPart(a,part);if(!saved)$("album-status").textContent="片段已加入本次选片，本机存储空间不足。";
  readCovers(a,[part],()=>{if(active===a)showChapters();}).catch(()=>{});
};
$("retry").onclick=()=>{if(active&&currentPart){if(currentPart.whole)openAsset(active.blob,false,true);else selectPart(active,currentPart,true);}};
$("weight-again").onclick=()=>{
  if(!active)return;
  if(!$("retry-aesthetic").hidden&&!active.indexError)$("retry-aesthetic").click();
  else openAsset(active.blob,false,true);
};
$("weight-change").onclick=()=>$("file").click();
$("retry-models").onclick=()=>retryRecognition(active);
$("retry-aesthetic").onclick=async()=>{
  const a=active;if(!a?.indexDone||organizing||a.finalScoring)return;
  const signal=a.controller.signal;
  try{
    await finishAesthetics(a,signal);signal.throwIfAborted();
    if(a!==active)return;
    recognitionState(a,a.missing||[]);refreshOverview(a);
    if(!a.missing?.length&&!a.session)
      await rememberIndex(a.key,listed(a).filter(p=>!p.manual&&!p.legacy),a.sampled,a.finalAssessment);
  }catch(e){if(!signal.aborted&&a===active)recognitionState(a,a.missing||[]);}
};
$("stop").onclick=()=>{clearScan();status("本段选片已停止。",true);};
$("platform").onchange=e=>{destination=destinations.find(d=>d.id===e.target.value)||destinations[0];syncFormat(currentPart?.results[mode]);applyFilter();};
$("upright").onchange=e=>{
  if(!active||!currentPart?.whole)return;
  active.upright[destination.id]=e.target.checked;
  delete active.formats[destination.id];syncFormat();applyFilter();
};
$("formats").onchange=e=>{
  if(!active)return;
  active.upright[destination.id]=false;
  if(e.target.value==="auto"&&currentPart?.whole)delete active.formats[destination.id];
  else if(destination.formats.includes(e.target.value))active.formats[destination.id]=e.target.value;
  else return;
  syncFormat(currentPart?.results[mode]);$("publication-options").open=false;applyFilter();
};
$("genre").onchange=e=>{filterTopic(e.target.value);$("genre-menu").querySelector("summary").focus({preventScroll:true});};
const genreMenu=$("genre-menu");
$("genre").addEventListener("click",e=>{if(e.target.matches("input")&&e.target.value===topic){genreMenu.open=false;genreMenu.querySelector("summary").focus({preventScroll:true});}});
genreMenu.addEventListener("keydown",e=>{if(e.key==="Escape"){genreMenu.open=false;genreMenu.querySelector("summary").focus();}});
document.addEventListener("pointerdown",e=>{if(genreMenu.open&&!genreMenu.contains(e.target))genreMenu.open=false;});
const publicationOptions=$("publication-options");
publicationOptions.addEventListener("toggle",()=>{if(publicationOptions.open)fillFormatMenu();else formatPreviews.close();});
document.addEventListener("pointerdown",event=>{
  if(publicationOptions.open&&!publicationOptions.contains(event.target))publicationOptions.open=false;
});
publicationOptions.addEventListener("keydown",event=>{
  if(event.key==="Escape" && publicationOptions.open){
    event.preventDefault();publicationOptions.open=false;publicationOptions.querySelector("summary").focus();
  }
});
publicationOptions.addEventListener("focusout",event=>{
  if(event.relatedTarget && !publicationOptions.contains(event.relatedTarget))publicationOptions.open=false;
});
export function importVideo(file,source){return openAsset(file,!active,false,source);}

document.addEventListener("keydown",event=>{
  if($("selection").hidden || document.querySelector("dialog[open]:not(#photo-preview)") || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)return;
  if(event.target.closest("input,select,textarea,video,[contenteditable=true],#range-panel,#formats,#genre"))return;
  const inGrid=Boolean(event.target.closest(".choice"));
  if(!photoDialog.open&&!inGrid)return;
  let step;
  if(event.key==="ArrowLeft")step=-1;
  else if(event.key==="ArrowRight")step=1;
  else if(inGrid && (event.key==="ArrowUp"||event.key==="ArrowDown")){
    const current=event.target.closest(".album-row");
    if(!current)return;
    event.preventDefault();
    adjacentPrint(current,event.key==="ArrowUp"?-1:1)?.querySelector(".choice")?.focus();
    return;
  }else return;
  event.preventDefault();gallery.navigate(step,inGrid);
});
function showIntake(){
  document.title=defaultTitle;
  strip.hide();closeChapterPreview();
  $("model-download").hidden=true;
  document.body.classList.remove("has-film");previewPart(null);
  $("fresh-intro").hidden=!entrySession;
  document.querySelector(".asset").hidden=true;
  $("asset-name").textContent="从视频里挑照片";$("asset-kind").textContent="";$("asset-size").textContent="";$("asset-duration").textContent="";
  $("intake").hidden=false;$("work-area").hidden=true;$("range-open").hidden=true;$("import").hidden=true;
  $("chapters").hidden=true;$("chapter-list").replaceChildren();$("range-panel").hidden=true;
}
showIntake();
const initialProfile=taste.loadProfile().catch(()=>{});
function restoreProgress(){
  if(document.hidden||!active)return;
  if(document.hasFocus())active.awaitFocus=false;
  updateTab();
  // A hidden page can accumulate results, or be frozen before a pending UI
  // timer runs. Flush the current state on return without restarting the scan.
  if(active.dirty||active.paintTimer){
    clearTimeout(active.paintTimer);active.paintTimer=null;
    showChapters();refreshOverview(active,true);
  }
}
for(const link of document.querySelectorAll(".fresh-exit"))link.addEventListener("click",e=>{
  if(gallery.unsaved&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!confirm("退出后，本次体验中的已选照片和调色记录将被清除。仍要退出吗？"))e.preventDefault();
});
window.addEventListener("focus",restoreProgress);
window.addEventListener("pageshow",restoreProgress);
document.addEventListener("freeze",()=>{
  if(active?.tabBusy){active.wasFrozen=true;active.report.frozen();}
});
document.addEventListener("resume",()=>{
  if(active?.wasFrozen){
    active.wasFrozen=false;
    if(active.tabBusy&&!$("index-state").hidden){
      const detail=$("index-detail");
      detail.hidden=false;detail.textContent="浏览器已恢复，继续处理";
    }
  }
  restoreProgress();
});
document.addEventListener("visibilitychange",()=>{
  restoreProgress();
  if(!document.hidden&&active){taste.candidates(active);taste.loadProfile().catch(()=>{});}
});
initialProfile.then(()=>{
  if(!entrySession&&!importTicket&&(initial.get("view")==="calibrate"||initial.get("view")==="taste"&&!taste.model))taste.open();
});
