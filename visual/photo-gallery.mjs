import {photoKey,groupedMoments} from "./photo-library.mjs?edition=102";
import {photoRatios} from "./photo-destinations.mjs";
import {shownSubject,filterSubjectGroups} from "./display-subject.mjs?edition=102";
import {subjects,photoThumbnail,overviewAlbum} from "./photo-overview.mjs?edition=102";
import {analyzePhotos,extractPhotos} from "./photo-analysis.mjs?edition=101";
import {choicesFor,pickReason} from "./photo-rank.mjs?edition=101";
import {assessCrops} from "./photo-aesthetic.mjs?edition=102";
import {correctedPhoto,genreRecord,writeGenreEdit,rankDifference} from "./photo-edits.mjs?edition=102";
import {createLighttable} from "./photo-lighttable.mjs?edition=102";
import {openSheet,returnTo,settleSheet} from "./photo-interactions.mjs?edition=101";
import {openRetouch} from "./photo-retouch.mjs?edition=101";
import {zip} from "./zip.mjs";
import {baselineGroups,personalizedGroups,preferenceSummary} from "./preference-rank.mjs?edition=102";
import {preferenceFeatures} from "./preference-photos.mjs?edition=102";
import {editorialMerit} from "./photo-quality.mjs?edition=102";
import {filmId,cropId,filmChoices} from "./preference-decks.mjs?edition=102";

const $=id=>document.getElementById(id);
const reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
function el(name,cls,content){const n=document.createElement(name);if(cls)n.className=cls;if(content)n.textContent=content;return n;}
const safe=text=>text.replace(/[<>:"/\\|?*]/g,"-");
const stamp=t=>{const ms=Math.round(t*1000);return Math.floor(ms/60000)+":"+((ms%60000)/1000).toFixed(3).padStart(6,"0");};
function fileName(asset,item){
  const {ratio,pick,platform}=item;
  return safe(asset.name)+"_"+platform+"_"+ratio.w+"x"+ratio.h+"_"+pick.time.toFixed(3)+"s"+(pick.framing?"_"+pick.framing:"")+".jpg";
}
export function makeGallery({seek,origin,refine,onClose,getProfile,getAnswers,showAllKept,ratePhoto,tryFormats,onGenre}){
  const dialog=$("photo-preview"),grid=$("choices"),stage=$("picks");
  let ctx=null,latest=null,deferred=null,focusIndex=0,visible=[],groups=[],viewControl,exportControl,asset;
  const basket=new Map(),urls=new Map();
  const developed=new Set();
  let manualOrder=false,lastView=null,genreUndo=null,genreTimer,tagOpener=null,auditControl=null;
  const previews=new Map(),thumbnailItems=new WeakMap(),pendingThumbs=new Map();
  let thumbJob=null;
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const img=entry.target,item=thumbnailItems.get(img);
      if(!entry.isIntersecting||!item){pendingThumbs.delete(img);continue;}
      pendingThumbs.set(img,item);
    }
    if(pendingThumbs.size&&!thumbJob)loadThumbnails();
  },{rootMargin:"100px"});
  function displayThumbnail(img,url){
    img.removeAttribute("style");img.src=url;
  }
  async function loadThumbnails(){
    const source=asset,control=new AbortController();thumbJob=control;
    try{
      while(pendingThumbs.size){
        control.signal.throwIfAborted();
        const batch=[...pendingThumbs].slice(0,6);
        for(const [img] of batch){pendingThumbs.delete(img);observer.unobserve(img);}
        for(const exact of [true,false]){
          const group=batch.filter(([img,item])=>img.isConnected&&Boolean(item.pick.exact)===exact);
          if(!group.length)continue;
          const images=await smallImages(source,group.map(([,item])=>item),control.signal);
          for(const [img,item] of group)if(img.isConnected&&images.has(keyOf(item)))displayThumbnail(img,images.get(keyOf(item)));
        }
      }
    }catch{/* The index preview remains available if a particular frame cannot be decoded. */}
    finally{if(thumbJob===control){thumbJob=null;if(pendingThumbs.size)loadThumbnails();}}
  }
  let tab="recommend",personal=[],pool=[],choices={kept:[],seen:new Set(),feedback:new Map()},keptLoad,personalFeatures=null;
  let ranking,rankMessage="",interimScope=null,pendingProfile=false,displayModel=null;
  let pageLength=12,personalReady=false,showingPersonal=false,pendingReturn=null,feedbackModel=null;
  let feedbackJob=null,receiptDue=false,receiptTimer,fadeTab=false,gridPass=0;
  let hintDismissed=false;
  function preferenceEntry(){
    const familiar=!!getAnswers?.()?.length;
    $("taste-entry-label").textContent=familiar?"调整选片偏好":"设置选片偏好";
    $("taste-open").classList.toggle("configured",familiar);
    $("gallery-hint").hidden=familiar||hintDismissed||!visible.length||!ctx?.overview;
    if($("gallery-hint").hidden)$("taste-open").removeAttribute("aria-describedby");
    else $("taste-open").setAttribute("aria-describedby","gallery-hint");
  }
  $("hide-preference-hint").onclick=()=>{
    hintDismissed=true;
    if(asset?.session)asset.session.hintDismissed=true;
    else try{localStorage.setItem("frames/preference-guide-dismissed","1");}catch{}
    preferenceEntry();$("taste-open").focus({preventScroll:true});
  };
  const autoPersonal=()=>tab==="recommend"&&!!displayModel;
  function paintRank(){if(!dialog.open)draw();}

  function clearReceipt(){
    clearTimeout(receiptTimer);receiptDue=false;
    $("rank-receipt").hidden=true;$("rank-receipt").textContent="";
  }
  function announceRank(){
    if(!receiptDue||document.querySelector("dialog[open]"))return;
    receiptDue=false;
    if($("rank-changes").hidden)return;
    const receipt=$("rank-receipt");receipt.hidden=false;receipt.textContent="推荐已更新 · 看变化";
    clearTimeout(receiptTimer);receiptTimer=setTimeout(clearReceipt,6500);
  }
  $("rank-receipt").onclick=()=>{
    const details=$("rank-changes");if(details.hidden)return;
    $("taste-open").click();details.open=true;
    details.querySelector("summary").focus({preventScroll:true});details.scrollIntoView({block:"nearest"});
  };
  function cancelFeedbackJob(){
    feedbackJob?.control.abort();feedbackJob=null;
  }
  async function calculateRank(source,snapshot,model,seen,signal,onProgress,prior){
    const interim=snapshot.overview&&!source.indexDone&&!source.indexError;
    if(interim&&snapshot.options.length<6&&!prior)return null;
    let candidates=(snapshot.overview?overviewAlbum(source,snapshot.ratio,snapshot.mode,{includeNearby:true}):snapshot.options)
      .filter(p=>{const merit=editorialMerit(p);return merit!==null&&merit>=.47;});
    if(interim)candidates=candidates.slice(0,20);
    const groups=groupedMoments(candidates);
    const unseenBy=history=>groups.map(g=>g.filter(i=>!history.has(cropId(candidates[i])))).filter(g=>g.length);
    const unseen=unseenBy(seen),former=prior?.model?unseenBy(prior.seen):[];
    const required=[...new Set([...(model?unseen.flat():[]),...former.flat()])];
    const features=required.length?await preferenceFeatures(source,required.map(i=>candidates[i]),signal,onProgress):new Map();
    signal.throwIfAborted();
    const personal=(list,profile)=>personalizedGroups(list,candidates,features,profile,filmId(source),snapshot.overview,source);
    const next=model?personal(unseen,model):[];
    let report=null;
    if(prior){
      // Use the same frame set for both profiles, including the real generic shortlist at cold start.
      const all=candidates.slice(),indices=new Map(all.map((p,i)=>[cropId(p),i]));
      const baseline=()=>{
        const selected=baselineGroups(groupedMoments(snapshot.options),snapshot.options,snapshot.overview);
        return selected.map(group=>{
          const p=snapshot.options[group[0]],key=cropId(p);
          if(!indices.has(key)){indices.set(key,all.length);all.push(p);}
          return indices.get(key);
        });
      };
      const before=prior.model?personal(former,prior.model).map(g=>g[0]):baseline();
      const after=model?next.map(g=>g[0]):baseline();
      const range=(snapshot.overview?"全片":snapshot.title)+" · "+snapshot.ratio.label+" · "+(subjects[snapshot.mode]||subjects.auto);
      report={...rankDifference(before,after,all,cropId,range),before:before.length,after:after.length,ratio:snapshot.ratio,platform:snapshot.platform};
    }
    return {candidates,features,groups:next,interim,report};
  }
  function showReport(report){
    const panel=$("rank-changes"),list=$("changes-photos");
    lighttable.empty(list);panel.hidden=false;
    const n=Math.min(8,report.before,report.after);
    $("changes-scope").textContent=report.range+" · "+(report.rows.length?"本次推荐顺序的变化":n?"前 "+n+" 张的次序相同":"这次比较没有入选照片");
    for(const {item,from,to} of report.rows){
      const row=el("div","rank-move");row.setAttribute("role","listitem");
      const detail=el("div");detail.append(el("b",null,stamp(item.time)),el("small",null,from&&to?"第 "+from+" 名 → 第 "+to+" 名":to?"本次进入第 "+to+" 名":"原第 "+from+" 名 · 本次退出"));
      row.append(lighttable.mini({pick:item,ratio:report.ratio,platform:report.platform}),detail);list.append(row);
    }
    receiptDue=true;announceRank();
  }
  function stopRanking(){
    ranking?.abort();ranking=null;personal=[];pool=[];personalFeatures=null;rankMessage="";interimScope=null;personalReady=false;showingPersonal=false;
    $("taste-rank-state").hidden=true;
  }
  async function runPersonal(){
    if(!displayModel||(!autoPersonal()&&feedbackModel!==displayModel)||!ctx||ranking||personalReady)return;
    const control=new AbortController(),source=asset,snapshot=ctx,model=displayModel;
    ranking=control;
    if(snapshot.overview&&!source.indexDone&&!source.indexError)interimScope=snapshot.scope;
    const job=feedbackJob;
    try{
      const progress=feedbackModel===model?"正在按反馈调整推荐":"正在匹配你的偏好";
      rankMessage=progress;paintRank();
      const result=await (job?.snapshot===snapshot&&job.model===model?job.promise:calculateRank(source,snapshot,model,choices.seen,control.signal,(i,n)=>{
        if(!control.signal.aborted&&autoPersonal()&&!dialog.open)$("taste-rank-state").textContent=progress+" "+Math.round(100*i/n)+"%"+(visible.length?" · 暂列初选照片":"");
      }));
      control.signal.throwIfAborted();
      if(!result){ranking=null;rankMessage="正在整理新片，稍后会自动按你的偏好推荐。";paintRank();return;}
      pool=result.candidates;personalFeatures=result.features;personal=result.groups;
      personalReady=true;ranking=null;
      rankMessage=personal.length?"按你的偏好排列 · "+preferenceSummary(model)+(result.interim?" · 全片整理中":""):"当前范围的照片已经看过，或暂未达到推荐条件。";
      if(feedbackModel===model&&!result.interim)feedbackModel=null;
      paintRank();announceRank();
    }catch(e){if(!control.signal.aborted){ranking=null;rankMessage=(e.message||"推荐读取失败")+"。点「为你推荐」重试。";paintRank();}}
    finally{if(job&&feedbackJob===job&&!control.signal.aborted)feedbackJob=null;}
  }
  function selectTab(next){
    pendingReturn=null;
    if(!ctx){tab=next;return;}
    if(next!==tab){pageLength=12;fadeTab=true;}
    tab=next;draw();
    if(autoPersonal()&&!ranking&&!personalReady)runPersonal();
    if(tab==="kept")loadKeptImages();
  }
  function usePersonal(){selectTab("recommend");}
  $("shortlist").onclick=usePersonal;
  $("kept-picks").onclick=showAllKept;
  function profileChanged(changed,previous){
    preferenceEntry();
    if(changed){auditControl?.abort();cancelFeedbackJob();clearReceipt();}
    feedbackModel=changed?getProfile?.():null;
    if(!latest)return;
    if(changed&&previous){
      const snapshot=latest,source=asset,control=new AbortController(),model=getProfile?.();
      auditControl=control;
      const seen=filmChoices(source,getAnswers()).seen,prior={model:previous.model,seen:filmChoices(source,previous.answers).seen};
      const promise=calculateRank(source,snapshot,model,seen,control.signal,undefined,prior);
      feedbackJob={control,promise,snapshot,model};
      promise.then(result=>{
        if(control===auditControl&&source===asset&&!control.signal.aborted&&result?.report)showReport(result.report);
      }).catch(()=>{});
    }
    if(document.querySelector("dialog[open]")){
      pendingProfile=true;
      ranking?.abort();ranking=null;
      return;
    }
    pendingProfile=false;render(latest,true);
  }
  function resume(){
    if(document.querySelector("dialog[open]"))return;
    if(deferred||pendingProfile){const next=deferred||latest;deferred=null;pendingProfile=false;if(next)render(next,true);}
    announceRank();
  }
  function clearView(){
    stopRanking();
    feedbackJob=null;fadeTab=false;gridPass++;
    observer.disconnect();pendingThumbs.clear();thumbJob?.abort();thumbJob=null;
    keptLoad?.control.abort();keptLoad=null;
    viewControl?.abort();if(dialog.open)dialog.close();stage.replaceChildren();
    ctx=null;latest=null;deferred=null;visible=[];grid.replaceChildren();$("selection").hidden=true;$("album-tabs").hidden=true;updateBasket();
    $("gallery-hint").hidden=true;
  }
  function reset(next){
    tab="recommend";pendingProfile=false;feedbackModel=null;pendingReturn=null;
    auditControl?.abort();cancelFeedbackJob();clearReceipt();lighttable.reset();developed.clear();lastView=null;manualOrder=false;
    hideGenre();clearTimeout(genreTimer);genreUndo=null;$("tag-receipt").hidden=true;
    $("rank-changes").open=false;$("rank-changes").hidden=true;lighttable.empty($("changes-photos"));
    clearView();exportControl?.abort();exportControl=null;basket.clear();urls.forEach(x=>URL.revokeObjectURL(x));urls.clear();
    previews.forEach(url=>URL.revokeObjectURL(url));previews.clear();
    asset=next;pageLength=12;choices={kept:[],seen:new Set(),feedback:new Map()};$("album-status").textContent="";updateBasket();
    hintDismissed=!!next?.session?.hintDismissed;
    if(next&&!next.session)try{hintDismissed=localStorage.getItem("frames/preference-guide-dismissed")==="1";}catch{}
    preferenceEntry();
  }
  function itemAt(i){
    if(tab==="kept"){
      const pick=choices.kept[i],ratio=photoRatios.find(r=>r.key===pick.ratioKey)||ctx.ratio;
      return {pick:correctedPhoto(asset,ratio,pick),ratio,platform:pick.platform||ctx.platform};
    }
    const pick=showingPersonal?pool[i]:ctx.options[i];
    const ratio=photoRatios.find(r=>r.key===pick.framingRatioKey)||ctx.ratio;
    return {pick,ratio,platform:ctx.platform};
  }
  const keyOf=item=>photoKey(item.ratio.key,item.pick);
  function orderedBasket(){
    const items=[...basket.values()];return manualOrder?items:items.sort((a,b)=>a.pick.time-b.pick.time);
  }
  function moveInBasket(key,destination){
    if(exportControl)return;
    const items=orderedBasket(),index=items.findIndex(item=>keyOf(item)===key);
    if(index<0||destination<0||destination>=items.length||index===destination)return;
    const [item]=items.splice(index,1);items.splice(destination,0,item);
    manualOrder=true;basket.clear();items.forEach(p=>basket.set(keyOf(p),p));updateBasket();
  }
  function cachedImage(item){
    const key=keyOf(item),url=urls.get(key)||previews.get(key);
    if(url||ctx?.ratio.key!==item.ratio.key||!ctx.thumbs?.length)return url;
    const i=ctx.options.findIndex(p=>photoKey(item.ratio.key,p)===key);
    return ctx.thumbs[i];
  }
  async function smallImages(source,items,signal){
    const result=new Map(),missing=new Map();
    for(const item of items){
      const key=keyOf(item),url=cachedImage(item);
      if(url)result.set(key,url);else missing.set(key,item);
    }
    for(const exact of [true,false]){
      const batch=[...missing.values()].filter(item=>Boolean(item.pick.exact)===exact);if(!batch.length)continue;
      const blobs=await extractPhotos(source,batch.map(item=>item.pick),signal,640);signal.throwIfAborted();
      batch.forEach((item,i)=>{
        const key=keyOf(item);
        if(!previews.has(key))previews.set(key,URL.createObjectURL(blobs[i]));
        result.set(key,previews.get(key));
      });
    }
    for(const [key,url] of previews){
      if(previews.size<=110)break;
      if(!result.has(key)){URL.revokeObjectURL(url);previews.delete(key);}
    }
    return result;
  }
  async function neighborItems(item,signal){
    const source=asset,{pick,ratio,platform}=item,t=pick.time;
    const part=source.parts.find(p=>p.chapter&&p.chapter===pick.chapter)||
      source.parts.find(p=>p.chapter&&p.start<=t&&t<p.end);
    if(!part)return [item];
    const alternatives=new Map([[keyOf(item),item]]);
    function append(p){
      if(!p?.crop||p.time<part.start||p.time>part.end||p.chapter&&p.chapter!==part.chapter)return;
      const row={ratio,platform,pick:correctedPhoto(source,ratio,{...p,chapter:part.chapter,partName:part.name})};
      if(!alternatives.has(keyOf(row)))alternatives.set(keyOf(row),row);
    }
    if(ctx?.ratio.key===ratio.key)ctx.options.forEach(append);
    overviewAlbum({...source,parts:[part],partScope:part},ratio,"auto",{includeNearby:true}).forEach(append);
    for(const result of Object.values(part.results||{}))(result.reviewed?.[ratio.key]||[]).forEach(append);
    if(alternatives.size<2){
      const scan=part.scans?.auto||await analyzePhotos(source,part,{signal,progress:()=>{},mode:"auto"});
      signal.throwIfAborted();(part.scans??={}).auto=scan;
      const raw=choicesFor(scan.picks[ratio.key]);
      if(raw.length){
        const reviewed=await assessCrops(source,raw,signal,()=>{},scan.aestheticCache??=new Map(),"auto");
        signal.throwIfAborted();reviewed.forEach(({pick})=>append(pick));
      }
    }
    return [...alternatives.values()];
  }
  const lighttable=createLighttable({getAsset:()=>asset,keyOf,stamp,cached:cachedImage,smallImages,alternatives:neighborItems,
    ordered:orderedBasket,move:moveInBasket,remember:item=>{basket.set(keyOf(item),item);updateBasket();},
    remove:key=>{if(!exportControl){basket.delete(key);updateBasket();}},
    async fullImage(source,item,signal){await sourceImages(source,[item],signal);signal.throwIfAborted();return urls.get(keyOf(item));},
    onClose(){resume();onClose?.();}
  });
  function formatReference(){
    if(!ctx)return null;
    if(lastView?.scope===ctx.scope)return lastView.item;
    if(visible[0]?.length)return itemAt(visible[0][0]);
    return ctx.options[0]?{pick:ctx.options[0],ratio:ctx.ratio,platform:ctx.platform}:null;
  }
  const tagEditor=$("tag-editor");
  if(!tagEditor.showPopover)tagEditor.hidden=true;
  function hideGenre(){
    if(tagEditor.hidePopover)tagEditor.hidePopover();else tagEditor.hidden=true;
    tagOpener?.setAttribute("aria-expanded","false");tagOpener=null;
  }
  tagEditor.addEventListener("toggle",e=>{if(e.newState==="closed"){tagOpener?.setAttribute("aria-expanded","false");tagOpener=null;}});
  document.addEventListener("pointerdown",e=>{if(!tagEditor.showPopover&&tagOpener&&!tagEditor.contains(e.target)&&!tagOpener.contains(e.target))hideGenre();});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&tagOpener&&!tagEditor.hidePopover){const opener=tagOpener;hideGenre();opener.focus();}});
  function updateGenre(key,record){
    const stored=writeGenreEdit(asset,key,record),item=basket.get(key);
    if(item){
      const {detectedGenre,overviewReason,...pick}=item.pick;
      basket.set(key,{...item,pick:correctedPhoto(asset,item.ratio,{...pick,genre:detectedGenre??pick.genre})});
    }
    onGenre?.();return stored;
  }
  function tagReceipt(message,undo){
    clearTimeout(genreTimer);const notice=$("tag-receipt");
    notice.querySelector("output").textContent=message;$("tag-undo").hidden=!undo;notice.hidden=false;
    genreTimer=setTimeout(()=>{notice.hidden=true;genreUndo=null;},6500);
  }
  $("tag-undo").onclick=()=>{
    if(!genreUndo||genreUndo.source!==asset)return;
    const saved=updateGenre(genreUndo.key,genreUndo.previous);genreUndo=null;
    tagReceipt(saved?"已撤销题材更正":"已在本次选片撤销",false);
  };
  function openGenre(item,opener){
    if(tagOpener===opener){hideGenre();return;}
    hideGenre();const source=asset,key=keyOf(item),options=[];
    for(const genre of Object.keys(subjects).filter(g=>g!=="auto"&&g!=="human_nature")){
      const b=el("button",null,subjects[genre]);b.type="button";
      b.dataset.genre=genre;b.setAttribute("aria-pressed",String(shownSubject(item.pick)===genre));
      b.onclick=()=>{
        if(asset!==source)return;
        const previous=source.genreEdits.get(key)||null;hideGenre();
        if(shownSubject(item.pick)===genre){opener.focus();return;}
        genreUndo={source,key,previous};
        const stored=updateGenre(key,genreRecord(item,genre));
        tagReceipt((stored?"已改为":"本次已改为")+"「"+subjects[genre]+"」",true);
        const next=grid.querySelector('[data-key="'+CSS.escape(key)+'"] .genre-label')||$("genre-menu").querySelector("summary");
        next?.focus({preventScroll:true});
      };options.push(b);
    }
    tagEditor.querySelector("div").replaceChildren(...options);tagOpener=opener;opener.setAttribute("aria-expanded","true");
    if(tagEditor.showPopover)tagEditor.showPopover();else tagEditor.hidden=false;
    const r=opener.getBoundingClientRect(),box=tagEditor.getBoundingClientRect(),gap=8;
    tagEditor.style.left=Math.max(gap,Math.min(innerWidth-box.width-gap,r.right-box.width))+"px";
    tagEditor.style.top=Math.max(gap,r.bottom+box.height+gap<=innerHeight?r.bottom+gap:r.top-gap-box.height)+"px";
    tagEditor.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
  }
  function bookmark(){
    const anchor=grid.getBoundingClientRect().top<=0?[...grid.children].find(row=>row.getBoundingClientRect().bottom>0):null;
    return {tab,pageLength,y:window.scrollY,key:anchor?.dataset.key,offset:anchor?.getBoundingClientRect().top};
  }
  function restoreBookmark(saved){
    if(saved){pendingReturn=saved;tab=saved.tab==="generic"?"recommend":saved.tab;pageLength=saved.pageLength;}
  }
  function updateBasket(){
    if(!basket.size)manualOrder=false;
    const keys=ctx?visible.map(group=>keyOf(itemAt(group[0]))):[];
    for(const box of grid.querySelectorAll("input[type=checkbox]"))box.checked=basket.has(box.dataset.key);
    const previewAdd=stage.querySelector(".viewer-add");
    if(previewAdd)previewAdd.textContent=basket.has(previewAdd.dataset.key)?"从已选移除":"加入已选";
    $("select-all").hidden=!keys.length;
    const selected=keys.length>0&&keys.every(k=>basket.has(k));
    const caption=selected?"取消本页全选":"全选当前 "+keys.length+" 张";
    $("select-all").setAttribute("aria-label",caption);
    $("select-all").replaceChildren(el("span","scope-wide",caption),el("span","scope-small",selected?"取消全选":"全选"));
    $("basket-actions").hidden=!basket.size;$("basket-count").textContent="已选 "+basket.size+" 张";
    $("album-download").disabled=!!exportControl;$("album-download").textContent=exportControl?"导出中…":"导出原图";
    lighttable.sync(!!exportControl);
  }
  $("select-all").onclick=()=>{
    const items=visible.map(g=>itemAt(g[0])),remove=items.every(i=>basket.has(keyOf(i)));
    items.forEach(item=>{const k=keyOf(item);if(remove)basket.delete(k);else basket.set(k,item);});updateBasket();
  };
  $("basket-clear").onclick=()=>{basket.clear();updateBasket();};
  async function sourceImages(source,items,signal){
    const missing=items.filter(item=>!urls.has(keyOf(item)));
    // Exact demuxed and native-preview timestamps can coexist in the same export.
    for(const exact of [true,false]){
      const entries=missing.filter(item=>Boolean(item.pick.exact)===exact);
      if(!entries.length)continue;
      const blobs=await extractPhotos(source,entries.map(item=>item.pick),signal);
      signal.throwIfAborted();
      entries.forEach((item,i)=>{if(!urls.has(keyOf(item)))urls.set(keyOf(item),URL.createObjectURL(blobs[i]));});
    }
  }
  async function loadKeptImages(){
    const source=asset,items=choices.kept.map((_,i)=>itemAt(i));
    const id=items.map(keyOf).join("|");
    if(keptLoad?.id===id)return;
    keptLoad?.control.abort();keptLoad=null;
    const missing=items.filter(item=>!urls.has(keyOf(item)));
    if(!missing.length)return;
    const control=new AbortController();keptLoad={id,control};
    try{
      for(let i=0;i<missing.length;i+=6){
        await sourceImages(source,missing.slice(i,i+6),control.signal);
        for(const row of grid.querySelectorAll('[data-origin="kept"]')){
          const url=urls.get(row.dataset.key),img=row.querySelector("img");
          if(url&&!img.hasAttribute("src"))img.src=url;
        }
      }
    }catch(e){
      if(!control.signal.aborted&&tab==="kept"){$("album-status").textContent="部分原图未能读取。可点开照片重试。";}
    }finally{if(keptLoad?.control===control)keptLoad=null;}
  }
  $("album-download").onclick=async()=>{
    if(!asset||!basket.size||exportControl)return;
    const source=asset,items=orderedBasket(),control=new AbortController();
    exportControl=control;updateBasket();$("album-status").textContent="";
    try{
      await sourceImages(source,items,control.signal);
      const entries=[];
      for(const [i,item] of items.entries()){
        const response=await fetch(urls.get(keyOf(item)),{signal:control.signal});
        entries.push([String(i+1).padStart(Math.max(2,String(items.length).length),"0")+"_"+fileName(source,item),new Uint8Array(await response.arrayBuffer())]);
      }
      if(source.sample)entries.push(["素材来源.txt",[source.sample.title,source.sample.author,source.sample.source].join("\n")]);
      control.signal.throwIfAborted();
      const url=URL.createObjectURL(new Blob([zip(entries)],{type:"application/zip"}));
      const link=el("a");link.href=url;link.download=safe(source.name)+"_"+items.length+"张.zip";document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);$("album-status").textContent="已导出 "+items.length+" 张原色照片。";
    }catch(e){if(!control.signal.aborted)$("album-status").textContent=e.message||"导出失败，请重试。";}
    finally{if(exportControl===control){exportControl=null;updateBasket();}}
  };
  function draw(){
    if(!ctx)return;
    const {options,ratio,thumbs,topic}=ctx;
    const chosen=filterSubjectGroups(baselineGroups(groups,options,ctx.overview),options,topic);
    const candidates=filterSubjectGroups(groups,options,topic);
    const matchingPersonal=filterSubjectGroups(personal,pool,topic);
    const saved=tab==="kept",personalView=autoPersonal();
    const showAll=tab==="all";
    showingPersonal=personalView&&personalReady;
    if(saved)visible=choices.kept.map((_,i)=>[i]);
    else if(showingPersonal)visible=matchingPersonal.slice(0,pageLength);
    else visible=showAll?candidates.slice().sort((a,b)=>options[a[0]].time-options[b[0]].time):chosen;
    $("more-picks").hidden=!showingPersonal||pageLength>=matchingPersonal.length;
    const message=saved?"本片留图 · 按原片时间排列":personalView?rankMessage+(!personalReady&&visible.length?" · 暂列初选照片":""):
      topic&&topic!=="auto"&&!visible.length&&(!personalView||personalReady)?"当前题材暂无照片，可切换题材。":
      !showAll&&!chosen.length&&candidates.length?"这个范围暂时没有推荐照片，可查看全部候选。":"";
    $("taste-rank-state").hidden=!message;$("taste-rank-state").textContent=message;
    const recommendation=$("shortlist");
    recommendation.textContent=displayModel?"为你推荐"+(personalReady?" "+matchingPersonal.length:""):"通用推荐 "+chosen.length;
    recommendation.setAttribute("aria-pressed",String(tab==="recommend"));
    $("kept-picks").hidden=!choices.kept.length;$("kept-picks").textContent="我留过的 "+choices.kept.length;
    $("kept-picks").setAttribute("aria-pressed",String(saved));
    document.querySelector(".gallery-settings").hidden=saved;
    $("all-picks").textContent="全部候选 "+candidates.length;
    $("all-picks").setAttribute("aria-pressed",String(showAll));
    $("album-tabs").hidden=false;
    const previous=document.activeElement?.closest(".album-row"),restore=previous?[previous.dataset.key,document.activeElement.tagName]:null;
    observer.disconnect();pendingThumbs.clear();
    const rows=visible.map(group=>{
      const i=group[0],item=itemAt(i),p=item.pick,key=keyOf(item),at=stamp(p.time);
      const row=el("article","album-row"),b=el("button","choice"),frame=el("span","thumb-frame"),img=new Image();
      row.dataset.key=key;row.dataset.genre=shownSubject(p);b.type="button";b.dataset.index=i;b.dataset.time=p.time;
      if(showingPersonal||saved)row.dataset.origin=saved?"kept":"predicted";
      row.style.setProperty("--photo-aspect",item.ratio.w+"/"+item.ratio.h);
      b.setAttribute("aria-label","放大 "+at+" 的"+subjects[shownSubject(p)]+"照片");b.setAttribute("aria-haspopup","dialog");
      img.alt="";img.loading="lazy";img.decoding="async";
      if(developed.has(key))frame.dataset.loaded="seen";
      else img.addEventListener("load",()=>{frame.dataset.loaded="new";developed.add(key);},{once:true});
      if(urls.has(key))img.src=urls.get(key);
      else if(previews.has(key))img.src=previews.get(key);
      else if(p.sourcePoster){photoThumbnail(img,p,asset);thumbnailItems.set(img,item);observer.observe(img);}
      else if(!saved&&!showingPersonal&&thumbs?.[i])img.src=thumbs[i];
      else if(!saved){thumbnailItems.set(img,item);observer.observe(img);}
      frame.append(img);b.append(frame);if(group.length>1)b.append(el("span","variant-mark",group.length+" 种取景"));
      b.onclick=()=>{view(i,b);openSheet(dialog,b);};
      const meta=el("div","album-meta"),time=el("button",null,at),label=el("button","genre-label",(subjects[shownSubject(p)]||"旅行记录")+(saved?" · "+item.ratio.label:""));
      label.type="button";label.dataset.genre=shownSubject(p);label.title="更正题材";
      label.setAttribute("aria-label","更正 "+at+" 的题材，当前"+(subjects[shownSubject(p)]||"旅行记录"));label.setAttribute("aria-controls","tag-editor");label.setAttribute("aria-expanded","false");
      label.onclick=()=>openGenre(item,label);
      time.type="button";time.title="在原片定位";time.setAttribute("aria-label","定位到原片 "+at);time.onclick=()=>seek(p.time);
      meta.append(time,label);
      const check=el("label","album-check"),box=el("input");box.type="checkbox";box.dataset.key=key;
      box.setAttribute("aria-label","选入 "+at+" 的照片");
      box.onchange=()=>{if(box.checked)basket.set(key,item);else basket.delete(key);updateBasket();};
      check.append(box);row.append(b,meta,check);return row;
    });
    grid.replaceChildren(...rows);
    const pass=++gridPass;
    if(fadeTab&&(!personalView||personalReady)){
      const reveal=()=>{
        if(pass!==gridPass)return;
        fadeTab=false;
        if(rows.length&&!reducedMotion.matches&&grid.animate)grid.animate([{opacity:.68},{opacity:1}],{duration:155,easing:"ease-out"});
      };
      const first=rows[0]?.querySelector("img");
      if(!first||first.complete&&first.naturalWidth)reveal();else first.addEventListener("load",reveal,{once:true});
    }
    grid.style.setProperty("--photo-aspect",ratio.w+"/"+ratio.h);
    grid.classList.toggle("few",rows.length<=3);$("selection").hidden=!rows.length;updateBasket();
    preferenceEntry();
    if(pendingReturn&&ctx.overview&&(!personalView||personalReady||!ranking)){
      const saved=pendingReturn;pendingReturn=null;
      const anchor=rows.find(row=>row.dataset.key===saved.key);
      window.scrollTo({top:anchor?window.scrollY+anchor.getBoundingClientRect().top-saved.offset:saved.y,behavior:"instant"});
    }
    if(restore){const row=rows.find(r=>r.dataset.key===restore[0]);row?.querySelector(restore[1]==="INPUT"?"input":".choice")?.focus({preventScroll:true});}
  }
  function render(newCtx,force=false){
    latest=newCtx;
    if(dialog.open){deferred=newCtx;return;}
    // Keep the first real recommendations usable while the remaining film is indexed.
    if(!force&&ranking&&newCtx.overview&&!asset.indexDone&&!asset.indexError&&interimScope===newCtx.scope)return;
    if((!ctx||ctx.scope!==newCtx.scope)&&!pendingReturn)pageLength=12;
    stopRanking();
    ctx=newCtx;groups=groupedMoments(ctx.options);displayModel=getProfile?.();
    if(feedbackJob&&(feedbackJob.snapshot!==newCtx||feedbackJob.model!==displayModel))feedbackJob=null;
    choices=filmChoices(asset,getAnswers());
    if(tab==="kept"&&(!choices.kept.length||ctx.part))tab="recommend";
    if(autoPersonal()||displayModel&&feedbackModel===displayModel)runPersonal();else draw();
    if(tab==="kept")loadKeptImages();
  }
  function navigate(direction,inGrid=false){
    const index=inGrid?Number(document.activeElement?.closest(".choice")?.dataset.index):focusIndex;
    const from=visible.findIndex(g=>g.includes(index)),next=visible[from+direction];
    if(!next)return;
    const b=grid.querySelector('[data-index="'+next[0]+'"]');
    if(dialog.open)view(next[0],b,direction);else b?.focus();
  }
  $("more-picks").onclick=()=>{
    const old=visible.length;pageLength+=12;draw();
    grid.children[old]?.querySelector(".choice")?.focus({preventScroll:true});
  };
  $("all-picks").onclick=()=>selectTab("all");
  $("pick-prev").onclick=()=>navigate(-1);$("pick-next").onclick=()=>navigate(1);
  function feedbackControls(node,source,item){
    const controls=node.querySelector(".photo-feedback"),buttons=[...controls.querySelectorAll("button")];
    const votes=controls.querySelectorAll("[data-vote]"),reasons=controls.querySelectorAll("[data-reason]");
    const undo=controls.querySelector("[data-undo]"),jump=controls.querySelector("[data-view-personal]"),hint=controls.querySelector("output");
    const key=cropId(item.pick),result=controls.querySelector(".vote-result");
    let previous=choices.feedback.get(key),saving=false,ready=false,lastChange=null,noticeTimer;
    function notice(text,brief=false){
      clearTimeout(noticeTimer);hint.textContent=text;result.toggleAttribute("data-notice",brief);
      if(brief)noticeTimer=setTimeout(()=>{hint.textContent="";result.removeAttribute("data-notice");paint();},3000);
    }
    function paint(){
      for(const b of votes){
        const chosen=b.dataset.vote===previous?.answer;
        b.setAttribute("aria-pressed",String(chosen));
        b.textContent=b.dataset.vote==="more"?(chosen?"已喜欢":"喜欢这张"):(chosen?"已设为少推":"少推荐这类");
      }
      for(const b of reasons)b.setAttribute("aria-pressed",String(b.dataset.reason===previous?.reason));
      controls.querySelector(".vote-reasons").hidden=previous?.answer!=="less";
      undo.hidden=!previous&&!lastChange;jump.hidden=!previous||!getProfile?.();
      result.hidden=!hint.textContent&&undo.hidden&&jump.hidden;
      buttons.forEach(b=>b.disabled=saving||!ready);
    }
    async function record(next,reason,undoing=false){
      if(saving||!ready)return;
      const before=previous;saving=true;notice("正在保存…");paint();
      try{
        previous=await ratePhoto(source,item,next,previous,reason);
        if(asset!==source)return;
        if(previous)choices.feedback.set(key,previous);else choices.feedback.delete(key);
        lastChange=undoing?null:{answer:before?.answer||"clear",reason:before?.reason};
        notice(undoing||next==="clear"?"已撤销反馈":"已记住偏好",true);
      }catch(e){if(!source.controller.signal.aborted)notice(e.message||"反馈未保存，请重试。");}
      finally{saving=false;paint();}
    }
    for(const b of votes)b.onclick=()=>record(b.dataset.vote===previous?.answer?"clear":b.dataset.vote);
    for(const b of reasons)b.onclick=()=>record("less",previous?.reason===b.dataset.reason?undefined:b.dataset.reason);
    undo.onclick=()=>record(lastChange?.answer||"clear",lastChange?.reason,true);
    jump.onclick=()=>{
      tab="recommend";pageLength=12;pendingReturn=null;pendingProfile=true;
      returnTo(dialog,$("shortlist"));dialog.close();
    };
    paint();
    return ()=>{ready=true;paint();};
  }
  function openerCover(opener,item){
    const tile=opener?.querySelector("img");
    if(!tile?.complete||!tile.naturalWidth)return "";
    if(tile.style.position!=="absolute")return tile.currentSrc||tile.src;
    const {x,y,w,h}=item.pick.crop;
    const canvas=document.createElement("canvas"),scale=Math.min(tile.naturalWidth/asset.width,tile.naturalHeight/asset.height,1);
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    try{
      const sx=tile.naturalWidth/asset.width,sy=tile.naturalHeight/asset.height;
      canvas.getContext("2d").drawImage(tile,x*sx,y*sy,w*sx,h*sy,0,0,canvas.width,canvas.height);
      return canvas.toDataURL("image/jpeg",.9);
    }catch{return "";}
  }
  async function view(i,opener,direction=0){
    if(!ctx)return;
    viewControl?.abort();const control=new AbortController();viewControl=control;settleSheet(dialog);
    const old=stage.firstElementChild,switching=dialog.open&&!!old;
    focusIndex=i;const source=asset,item=itemAt(i),p=item.pick,at=stamp(p.time),group=visible.find(g=>g.includes(i))||[i];
    lastView={scope:ctx.scope,item};
    const pos=visible.findIndex(g=>g.includes(i));$("pick-index").textContent=(pos+1)+" / "+visible.length;
    $("pick-prev").disabled=pos<=0;$("pick-next").disabled=pos>=visible.length-1;
    if(dialog.open)returnTo(dialog,opener);
    const explicitlyKept=tab==="kept";
    $("preview-scene").textContent=(explicitlyKept?"我留过的 · ":showingPersonal?"为你推荐 · ":"")+(p.partName||ctx.title||source.name);
    const variants=$("crop-variants");variants.hidden=group.length<2;
    variants.replaceChildren(...group.map(n=>{
      const b=el("button",null,itemAt(n).pick.framing||"原取景");b.type="button";b.setAttribute("aria-pressed",String(n===i));b.onclick=()=>view(n,opener);return b;
    }));
    const node=$("pick-template").content.firstElementChild.cloneNode(true);
    node.dataset.ratio=item.ratio.key;node.dataset.time=p.time;node.style.setProperty("--frame-ratio",String(p.crop.w/p.crop.h));
    node.querySelector(".ratio").textContent=item.ratio.label;node.querySelector(".shape").textContent=item.platform+" · "+subjects[shownSubject(p)];
    node.querySelector(".stamp").textContent=at;
    const img=node.querySelector(".photo");img.alt=subjects[shownSubject(p)]+" · "+at;img.width=p.crop.w;img.height=p.crop.h;
    const preview=urls.get(keyOf(item))||previews.get(keyOf(item))||(!explicitlyKept&&!showingPersonal&&ctx.thumbs?.[i])||(opener?.dataset.index===String(i)&&openerCover(opener,item));
    if(preview)img.src=preview;
    node.querySelector(".reason").textContent=explicitlyKept?(p.keptBy==="photo"?"你对这张照片点过「喜欢这张」。":"你在这条影片的盲选中留下了这张照片。")+"这里保留了当时的时间和裁框。":shownSubject(p)==="human_nature"?"这张照片保留在相册中，具体题材尚不明确。":p.overviewReason||pickReason(p);
    node.querySelector(".rating").textContent=Number.isFinite(p.aesthetic)?"裁图美学评分 "+p.aesthetic.toFixed(1)+" / 10。":Number.isFinite(p.sourceRating)?"全片初选参考了原帧的美学评分 "+p.sourceRating.toFixed(1)+" / 10。打开片段可细选裁图。":"全片速览，打开所属片段可比较更多相邻时刻。";
    const learned=showingPersonal&&personalFeatures?.get(cropId(p));
    if(learned){
      const continuity=learned.track[0]>0?(learned.track[1]===1?"相邻画面也在相近位置检出了人物。":"相邻画面中的人物位置或可见范围发生了变化。"):"";
      node.querySelector(".reason").textContent="用你的"+preferenceSummary(displayModel)+"比较了最终裁图。"+continuity;
      node.querySelector(".rating").textContent="这张裁图的通用美学评分为 "+learned.rating.toFixed(1)+" / 10。";
    }
    const dim=node.querySelector(".dimensions"),edit=node.querySelector(".edit-photo"),link=node.querySelector(".download");
    const more=node.querySelector(".viewer-more"),extras=node.querySelector(".viewer-extras");
    extras.id="viewer-extra-actions";more.setAttribute("aria-controls",extras.id);
    function setExpanded(open){extras.hidden=!open;more.setAttribute("aria-expanded",String(open));more.textContent=open?"收起":"更多";}
    setExpanded(switching&&old.querySelector(".viewer-more")?.getAttribute("aria-expanded")==="true");
    more.onclick=()=>setExpanded(extras.hidden);
    const enableFeedback=feedbackControls(node,source,item);
    const add=el("button","viewer-add",basket.has(keyOf(item))?"从已选移除":"加入已选");add.type="button";add.dataset.key=keyOf(item);
    add.onclick=()=>{const key=keyOf(item);if(basket.has(key))basket.delete(key);else basket.set(key,item);add.textContent=basket.has(key)?"从已选移除":"加入已选";updateBasket();};
    node.querySelector(".viewer-edit").prepend(add);
    if(ctx.overview&&p.chapter){
      const nearby=el("button",null,"细选这个片段");nearby.type="button";nearby.className="refine-shot";
      nearby.onclick=()=>{dialog.close();refine(p.chapter);};node.querySelector(".card-actions").append(nearby);
    }
    node.querySelector(".origin-button").onclick=e=>origin(source,item.ratio,p,e.currentTarget);
    node.querySelector(".compare-shot").onclick=e=>lighttable.openCompare(item,e.currentTarget);
    node.querySelector(".format-photo").onclick=e=>tryFormats(item,e.currentTarget);
    link.removeAttribute("href");link.setAttribute("aria-disabled","true");edit.disabled=true;dim.textContent="正在读取原色照片…";
    function mount(){
      if(control.signal.aborted||stage.firstElementChild===node)return;
      const restoreFocus=switching&&old.contains(document.activeElement);
      if(!switching)node.classList.add("viewer-entry");
      stage.replaceChildren(node);
      if(switching&&!reducedMotion.matches&&img.animate)img.animate(
        [{opacity:.45,transform:"translateX("+direction*12+"px)"},{opacity:1,transform:"translateX(0)"}],
        {duration:165,easing:"cubic-bezier(.22,.76,.32,1)"}
      );
      if(restoreFocus)(direction<0?$("pick-prev"):$("pick-next")).focus({preventScroll:true});
    }
    if(!switching)mount();else old.inert=true;
    try{
      if(switching&&preview){
        try{await img.decode();}catch{}
        control.signal.throwIfAborted();if(img.naturalWidth)mount();
      }
      await sourceImages(source,[item],control.signal);control.signal.throwIfAborted();const url=urls.get(keyOf(item));
      img.src=url;
      if(switching&&stage.firstElementChild!==node){
        await img.decode();control.signal.throwIfAborted();mount();
      }
      dim.textContent=p.crop.w+" × "+p.crop.h+" px · 原色 JPG";link.href=url;link.download=fileName(source,item);link.removeAttribute("aria-disabled");
      edit.disabled=false;enableFeedback();edit.onclick=()=>openRetouch({pick:p,source:url,name:source.name,label:item.ratio.label,filename:link.download,timeLabel:at,opener:edit});
    }catch(e){if(!control.signal.aborted){mount();setExpanded(true);dim.textContent="原帧读取失败，可返回后重试。";}}
  }
  dialog.addEventListener("close",()=>{if(!dialog.open){viewControl?.abort();stage.replaceChildren();resume();if(autoPersonal()&&personalReady)draw();onClose?.();}});
  return {clearView,reset,render,navigate,profileChanged,resume,usePersonal,bookmark,restoreBookmark,formatReference,useKept(){selectTab("kept");},get hasKept(){return tab==="kept"&&choices.kept.length>0;},
    openFirst(n=0){const g=visible[Math.min(n,visible.length-1)];if(g)grid.querySelector('[data-index="'+g[0]+'"]')?.click();}};
}
