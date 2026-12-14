import {filmPairs,cropId,filmId,shuffle} from "./preference-decks.mjs?edition=102";
import {preferencePictures,preferenceFeatures,checkedPictures} from "./preference-photos.mjs?edition=102";
import {trainPreference,personalizedGroups,featureVersion} from "./preference-rank.mjs?edition=102";
import {localPreferences} from "./preference-store.mjs?edition=102";
import {albumSnapshot,defaultPicks,personalPool} from "./album-policy.mjs";
import {groupedMoments} from "./photo-library.mjs?edition=102";
import {openSheet} from "./photo-interactions.mjs?edition=101";
import {saveDownload} from "./video-io.mjs";

const $=id=>document.getElementById(id);
const button=(text,click)=>{const b=document.createElement("button");b.type="button";b.textContent=text;b.onclick=click;return b;};
const show=(id,value=true)=>{$(id).hidden=!value;};
const message=text=>{$("taste-message").textContent=text;};
const recordId=(film,pair)=>[featureVersion,film,pair].join("|");
const feedbackRevision=rows=>JSON.stringify(rows.map(r=>r.reason?[r.id,r.answer,r.reason]:[r.id,r.answer]));
const gentleMotion=()=>!matchMedia("(prefers-reduced-motion:reduce)").matches&&typeof Element.prototype.animate==="function";
const pairsPerRound=8,firstRoundSize=2;

export function createPreferenceStudio({getAsset,getFormat,onProfile,onApply,onClose,initialStore=localPreferences}){
  const dialog=$("taste-dialog");
  const purpose=document.createElement("p");
  purpose.className="taste-purpose";dialog.querySelector(".taste-modes").after(purpose);
  $("taste-progress").setAttribute("aria-label","本轮偏好校准进度");
  $("taste-back").textContent="重选上一组";
  let waiting=null;
  let profile=null,answers=[],mode="train",control,deck=[],position=0,pair=null,urls=[],saving=false,exam=null;
  let revision="",readId=0,available=[],roundStart=0,roundImages=new Map(),roundFormat,store=initialStore;
  function useStore(next){
    if(store===next)return;
    ++readId;cleanup();store=next;revision="";profile=null;answers=[];mode="train";
    available=[];deck=[];roundImages.clear();
  }
  async function loadProfile(fromPhoto=false){
    const id=++readId;
    const rows=await store.readTaste("answers");
    if(id!==readId)return;
    const current=rows.filter(r=>r.version===featureVersion&&r.answer!=="clear");
    const next=feedbackRevision(current);
    if(revision!==next){
      const previous={model:profile,answers};
      answers=current;revision=next;profile=trainPreference(answers);onProfile(profile,fromPhoto,previous);
    }
  }
  async function ratePhoto(asset,item,answer,previous,reason){
    const {pick,ratio,platform}=item,film=filmId(asset),key=cropId(pick),signal=asset.controller.signal,writer=store;
    const row={id:previous?.id||recordId(film,"photo/"+key),kind:"photo",answer};
    if(answer!=="clear"){
      const f=previous?.photo||((await preferenceFeatures(asset,[pick],signal)).get(key));
      if(answer==="less"&&["occlusion","crop"].includes(reason))row.reason=reason;
      row.photo={v:f.v,rating:f.rating,track:f.track,key,time:pick.time,seek:pick.seek,exact:!!pick.exact,
        crop:pick.crop,genre:pick.genre,chapter:pick.chapter,ratioKey:ratio.key,platform,width:asset.width,height:asset.height};
    }
    signal.throwIfAborted();await writer.saveJudgment(film,"train",row);signal.throwIfAborted();await loadProfile(true);
    return answer==="clear"?null:row;
  }
  function cleanup(){
    waiting=null;control?.abort();control=new AbortController();
    for(const url of urls)URL.revokeObjectURL(url);
    urls=[];pair=null;exam=null;
    return control.signal;
  }
  function reset(){
    const signal=cleanup();
    for(const id of ["taste-sets","taste-pair","taste-choices","taste-test-vote","taste-back","taste-retry","taste-choose","taste-apply","taste-progress","taste-more","taste-saved"])show(id,false);
    for(const id of ["taste-pair","taste-sets","taste-test-vote"])$(id).replaceChildren();
    $("taste-count").textContent="";message("");
    $("taste-train").setAttribute("aria-pressed",String(mode==="train"));
    $("taste-test").setAttribute("aria-pressed",String(mode==="test"));
    delete dialog.dataset.completed;
    purpose.textContent=mode==="train"?"选择更喜欢的取景来调整推荐，不会加入已选。":"用一条新视频对比通用推荐与个人推荐，盲测结果不参与偏好学习。";
    $("taste-question").textContent=mode==="train"?"你更喜欢哪张？":"哪组更值得发？";
    $("taste-film").textContent=getAsset()?.name||"";
    show("taste-export",answers.length>0);
    return signal;
  }
  function image(blob,label){
    const img=new Image();img.alt=label;const url=URL.createObjectURL(blob);urls.push(url);img.src=url;return img;
  }
  function error(e,signal){
    if(signal.aborted)return;
    message(e.message||"读取失败，请重试。");show("taste-retry");
  }
  async function nextRound(){
    const a=getAsset(),signal=reset(),ready=[],images=new Map();
    // Limit the first batch of original-resolution decodes for a new user.
    // Later rounds keep the full deck size and the same quality checks.
    const limit=!profile&&roundStart===0?firstRoundSize:pairsPerRound;
    message(limit===firstRoundSize?"正在准备前两组照片，选一组就能开始。":"正在核对原片清晰度与取景…");
    try{
      while(ready.length<limit&&roundStart<available.length){
        const slots=limit-ready.length;
        const batch=available.slice(roundStart,roundStart+slots);
        const photos=await checkedPictures(a,batch.flatMap(p=>[p.a,p.b]),signal);
        signal.throwIfAborted();roundStart+=batch.length;
        for(const entry of batch){
          const aKey=cropId(entry.a),bKey=cropId(entry.b);
          if(!photos.get(aKey)||!photos.get(bKey))continue;
          ready.push(entry);images.set(aKey,photos.get(aKey));images.set(bKey,photos.get(bKey));
        }
      }
      if(!ready.length&&!a.indexDone){waitForPairs(a);return;}
      deck=ready;roundImages=images;await present(0);
    }catch(e){error(e,signal);}
  }
  async function present(at,direction=0){
    const a=getAsset(),well=$("taste-pair"),stage=well.parentElement;
    const wasFocused=well.contains(document.activeElement);
    const leaving=direction&&gentleMotion()&&!well.hidden&&at<deck.length?well.cloneNode(true):null;
    const heldUrls=leaving?urls.splice(0):[];
    if(leaving){
      leaving.removeAttribute("id");leaving.classList.add("taste-ghost");leaving.inert=true;
      leaving.setAttribute("aria-hidden","true");stage.append(leaving);
    }
    const signal=reset();position=at;
    const animations=[];
    const release=()=>{
      leaving?.remove();
      for(const animation of animations.splice(0))animation.cancel();
      for(const url of heldUrls.splice(0))URL.revokeObjectURL(url);
    };
    signal.addEventListener("abort",release,{once:true});
    const total=deck.length,completed=deck.filter(entry=>answers.some(r=>r.id===recordId(filmId(a),entry.id))).length;
    show("taste-apply",!!profile);show("taste-back",at>0);
    if(at>=total){
      if(total){
        dialog.dataset.completed="";
        $("taste-count").textContent=completed+" / "+total+" 组";
      }
      $("taste-question").textContent=total?"这一轮已完成":"这个画幅暂时没有更多合适的对照";
      message(total?(a.session?"这轮选择只在本次体验有效。":"这轮选择已保存在本机。"):"可以回到选片，直接给喜欢的照片反馈。");
      const nextSize=Math.min(pairsPerRound,available.length-roundStart);
      if(nextSize>0)$("taste-more").textContent="下一轮 · 最多 "+nextSize+" 组";
      show("taste-more",nextSize>0);signal.removeEventListener("abort",release);release();
      if(wasFocused)$("taste-question").focus({preventScroll:true});
      return;
    }
    $("taste-count").textContent=roundFormat.ratio.label+" · 本轮 "+(at+1)+" / "+total;
    const progress=$("taste-progress");
    show("taste-progress");progress.max=total;progress.value=completed;
    progress.style.setProperty("--taste-steps",String(total));
    const item=deck[at],sides=item.swap?["b","a"]:["a","b"];
    const controls=sides.map((side,i)=>{
      const p=item[side],caption=i?"更喜欢右图":"更喜欢左图",b=button("",()=>vote(side));
      const label=document.createElement("span"),heart=document.createElementNS("http://www.w3.org/2000/svg","svg");
      heart.setAttribute("viewBox","0 0 24 24");heart.setAttribute("aria-hidden","true");
      const shape=document.createElementNS(heart.namespaceURI,"path");
      shape.setAttribute("d","M12 21 3.5 12.5C-1.8 6.9 5.9-.7 11.3 4.9l.7.8.7-.8C18.1-.7 25.8 6.9 20.5 12.5Z");
      heart.append(shape);label.append(heart,caption);
      b.append(image(roundImages.get(cropId(p)),i?"右侧候选照片":"左侧候选照片"),label);
      b.dataset.time=p.time;b.dataset.genre=p.genre;b.dataset.key=cropId(p);b.dataset.side=side;
      if(direction<0&&answers.some(row=>row.id===recordId(filmId(a),item.id)&&row.answer===side))b.dataset.chosen="";
      b.setAttribute("aria-label",caption);return b;
    });
    await Promise.allSettled(controls.map(b=>b.querySelector("img").decode()));
    if(signal.aborted)return;
    well.style.setProperty("--taste-image-ratio",roundFormat.ratio.w+"/"+roundFormat.ratio.h);
    well.replaceChildren(...controls);pair=item;
    message("");
    show("taste-pair");show("taste-choices");
    if(wasFocused)$("taste-question").focus({preventScroll:true});
    if(direction&&gentleMotion()){
      const distance=direction>0?"16px":"-16px",out=direction>0?"-16px":"16px";
      const timing={duration:220,easing:"cubic-bezier(.22,.72,.24,1)"};
      animations.push(well.animate([{transform:"translateX("+distance+")",opacity:.05},{transform:"none",opacity:1}],timing));
      if(leaving)animations.push(leaving.animate([{transform:"none",opacity:1},{transform:"translateX("+out+")",opacity:0}],{...timing,fill:"forwards"}));
      await Promise.allSettled(animations.map(animation=>animation.finished));
    }
    signal.removeEventListener("abort",release);release();
  }
  async function vote(answer){
    if(!pair||saving)return;
    const a=getAsset(),source=filmId(a),item=pair,signal=control.signal,writer=store;
    const picked=performance.now(),well=$("taste-pair");
    for(const b of well.querySelectorAll("[data-side]"))b.toggleAttribute("data-chosen",b.dataset.side===answer);
    saving=true;
    for(const b of dialog.querySelectorAll("#taste-pair button,#taste-choices button,#taste-back"))b.disabled=true;
    try{
      const row={id:recordId(source,item.id),pair:item.id,answer};
      if(answer!=="tie"){
        well.setAttribute("aria-busy","true");
        $("taste-saved").textContent="正在调整推荐…";show("taste-saved");
        const features=await preferenceFeatures(a,[item.a,item.b],signal);
        for(const side of ["a","b"]){
          const p=item[side],key=cropId(p);row[side]={...features.get(key),key,time:p.time,crop:p.crop,genre:p.genre,seek:p.seek,exact:!!p.exact,ratioKey:roundFormat.ratio.key,platform:roundFormat.platform,width:a.width,height:a.height};
        }
      }
      signal.throwIfAborted();await writer.saveJudgment(source,"train",row);
      signal.throwIfAborted();await loadProfile("blind");signal.throwIfAborted();
      const remaining=155-(performance.now()-picked);
      if(remaining>0&&gentleMotion())await new Promise(resolve=>setTimeout(resolve,remaining));
      signal.throwIfAborted();await present(position+1,1);
      if(dialog.open&&getAsset()===a&&mode==="train"){ $("taste-saved").textContent="已记住";show("taste-saved",position<deck.length); }
    }catch(e){if(!signal.aborted){show("taste-saved",false);for(const b of well.querySelectorAll("[data-chosen]"))b.removeAttribute("data-chosen");error(e,signal);}}
    finally{well.removeAttribute("aria-busy");saving=false;for(const b of dialog.querySelectorAll("#taste-pair button,#taste-choices button,#taste-back"))b.disabled=false;}
  }
  function examSummary(record){
    const winner=record.preferred==="default"?"默认排序":record.preferred==="personal"?"个人排序":record.preferred==="same"?"两组首图相同":"无明显偏好";
    $("taste-question").textContent="这条新片的盲测结果";
    $("taste-count").textContent="";
    message("默认排序想发 "+record.baselineKept+" / "+record.baseline.length+" 张，个人排序想发 "+record.personalKept+" / "+record.personal.length+" 张。首图选择为"+winner+"。");
    show("taste-test-vote",false);show("taste-choose");show("taste-export");
  }
  async function prepareExam(a,signal){
    if(!profile){message("先给一张照片反馈，或在「校准偏好」里选一组，再用另一条影片盲测。");return;}
    if(!a){message("导入一条尚未参加训练的新影片。");show("taste-choose");return;}
    const film=filmId(a),use=await store.readTaste("uses",film);signal.throwIfAborted();
    if(use?.kind==="train"){message("这条影片已参与训练。请选择另一条影片来比较。");show("taste-choose");return;}
    if(!a.indexDone){message("正在整理这条新片。完成后会自动准备两组照片。");return;}
    if(a.indexError||a.finalAestheticError){message("先回到选片台完成扫描与精评，再比较推荐。");return;}
    if(a.finalScoring){
      await a.finalScoring;
      signal.throwIfAborted();
    }
    const album=albumSnapshot(a,getFormat().albumFormat);
    if(album.state!=="complete"){message("当前画幅的精评还未完成，完成后再试。");show("taste-retry");return;}
    const baseline=defaultPicks(album).slice(0,3);
    const options=personalPool({album}),groups=groupedMoments(options);
    if(!options.length||!baseline.length){message("当前取景没有足够的可比照片，试试另一条视频。");show("taste-choose");return;}
    const input=["daily-v1",album.version,album.scope,feedbackRevision(answers),
      album.options.map(p=>[cropId(p),p.genre]),options.map(p=>[cropId(p),p.genre]),baseline.map(cropId)];
    const revision=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(input)));
    const id=recordId(film,"daily-v1/"+Array.from(new Uint8Array(revision),v=>v.toString(16).padStart(2,"0")).join(""));
    const saved=await store.readTaste("evaluations",id);signal.throwIfAborted();
    if(saved){examSummary(saved);return;}
    message("正在比较日常推荐与个人排序 · "+album.label);
    const features=await preferenceFeatures(a,options,signal,(i,n)=>{if(!signal.aborted)message("比较同一批候选 · "+Math.round(i/n*100)+"%");});
    signal.throwIfAborted();
    const personal=personalizedGroups(groups,options,features,profile,film,true,a).slice(0,3).map(g=>options[g[0]]);
    const n=Math.min(baseline.length,personal.length);
    baseline.length=personal.length=n;
    if(!n){message("这条影片上没有足够的可比推荐。");show("taste-choose");return;}
    const sides=shuffle([{name:"default",picks:baseline},{name:"personal",picks:personal}]);
    const pictures=await preferencePictures(a,[...new Map(sides.flatMap(s=>s.picks).map(p=>[cropId(p),p])).values()],signal);
    signal.throwIfAborted();
    const checked=new Set();
    $("taste-sets").replaceChildren(...sides.map((s,i)=>{
      const col=document.createElement("section");col.className="taste-set";
      const h=document.createElement("h4");h.textContent=i?"右组":"左组";col.append(h);
      if(!s.picks.length){const empty=document.createElement("p");empty.textContent="本组没有推荐照片";col.append(empty);}
      for(const [j,p] of s.picks.entries()){
        const key=cropId(p),label=document.createElement("label"),input=document.createElement("input");input.type="checkbox";input.dataset.photo=key;
        input.setAttribute("aria-label",h.textContent+"第 "+(j+1)+" 张愿意发");
        input.onchange=()=>{if(input.checked)checked.add(key);else checked.delete(key);
          for(const check of $("taste-sets").querySelectorAll("input"))if(check.dataset.photo===key)check.checked=input.checked;};
        label.append(image(pictures.get(key),h.textContent+"候选 "+(j+1)),input);col.append(label);
      }
      return col;
    }));
    const same=sides.every(s=>s.picks.length)&&cropId(sides[0].picks[0])===cropId(sides[1].picks[0]);
    exam={id,film,n,sides,checked,scope:album.scope,version:album.version,modelCount:profile.count+profile.feedbackCount};
    $("taste-test-vote").replaceChildren(...(same?[button("记录结果",()=>saveExam("same"))]:
      [...sides.flatMap((s,i)=>s.picks.length?[button(i?"更愿意发右组首图":"更愿意发左组首图",()=>saveExam(s.name))]:[]),button("无偏好",()=>saveExam("tie"))]));
    message(album.label+" · 两组各 "+n+" 张。勾选你愿意发的照片。"+(same?"两组首图相同。":"每组第一张是首图，提交后揭晓顺序。"));
    show("taste-sets");show("taste-test-vote");
  }
  async function saveExam(preferred){
    if(!exam||saving)return;
    const signal=control.signal,{film,id,n,sides,checked,modelCount}=exam;
    saving=true;
    try{
      const [old,mine]=["default","personal"].map(name=>sides.find(s=>s.name===name).picks.map(cropId));
      const record={id,n,scope:exam.scope,version:exam.version,preferred,baseline:old,personal:mine,baselineKept:old.filter(k=>checked.has(k)).length,personalKept:mine.filter(k=>checked.has(k)).length,modelCount,kept:[...checked]};
      await store.saveJudgment(film,"test",record);signal.throwIfAborted();
      $("taste-sets").querySelectorAll("input").forEach(box=>box.disabled=true);
      $("taste-sets").querySelectorAll("h4").forEach((h,i)=>h.textContent=sides[i].name==="default"?"默认排序":"个人排序");
      examSummary(record);
    }catch(e){error(e,signal);}finally{saving=false;}
  }
  function waitForPairs(a){
    waiting={asset:a,count:a.parts.length};
    message("正在找适合对比的照片。可以先返回选片，扫描会继续。");
  }
  function candidates(a){
    if(!dialog.open||waiting?.asset!==a||getAsset()!==a||mode!=="train"||saving||document.hidden)return;
    if(a.parts.length===waiting.count&&!a.indexDone)return;
    start();
  }
  async function start(){
    if(!dialog.open)return;
    const a=getAsset(),signal=reset();
    try{
      await loadProfile();signal.throwIfAborted();show("taste-export",answers.length>0);
      if(mode==="test"){await prepareExam(a,signal);return;}
      if(!a){message("导入视频后，可以比较同一画幅的两张照片。");show("taste-choose");return;}
      const film=filmId(a),use=await store.readTaste("uses",film);signal.throwIfAborted();
      if(use?.kind==="test"){message("这条影片已留作盲测。请选择另一条影片继续校准。");show("taste-choose");return;}
      roundFormat=getFormat();
      const pairs=filmPairs(a,roundFormat.ratio,roundFormat.mode);
      if(!a.indexDone&&pairs.length<firstRoundSize){waitForPairs(a);return;}
      const config=await store.getDeck(recordId(film,"verified63/"+roundFormat.ratio.key+"/"+roundFormat.mode),pairs);signal.throwIfAborted();
      const byId=new Map(pairs.map(p=>[p.id,p])),answered=new Set(answers.map(r=>r.id));
      available=config.order.filter(v=>byId.has(v.id)&&!answered.has(recordId(film,v.id))).map(v=>({...byId.get(v.id),swap:v.swap}));
      roundStart=0;await nextRound();
    }catch(e){error(e,signal);}
  }
  $("taste-train").onclick=()=>{if(!saving){mode="train";start();}};
  $("taste-test").onclick=()=>{if(!saving){mode="test";start();}};
  $("taste-open").onclick=()=>{mode="train";openSheet(dialog,$("taste-open"));start();};
  $("taste-choose").onclick=()=>$("file").click();
  $("taste-retry").onclick=start;
  $("taste-more").onclick=()=>{if(!saving)nextRound();};
  $("taste-back").onclick=()=>{if(!saving&&position>0)present(position-1,-1);};
  $("taste-neither").onclick=()=>vote("neither");$("taste-tie").onclick=()=>vote("tie");
  $("taste-apply").onclick=()=>{dialog.close();onApply();};
  $("taste-export").onclick=async()=>{
    const signal=control.signal;
    try{
      const [training,evaluations,observer]=await Promise.all([store.readTaste("answers"),store.readTaste("evaluations"),store.observerId()]);
      signal.throwIfAborted();
      const json=JSON.stringify({version:featureVersion,observer,exportedAt:Date.now(),training,evaluations},(_,v)=>v instanceof Uint8Array?Array.from(v):v);
      saveDownload(new Blob([json],{type:"application/json"}),"帧致-盲选记录.json");
    }catch(e){error(e,signal);}
  };
  dialog.addEventListener("close",()=>{if(!dialog.open){
    cleanup();roundImages.clear();available=[];deck=[];
    for(const id of ["taste-pair","taste-sets","taste-test-vote"])$(id).replaceChildren();
    onClose();
  }});
  return {start,get model(){return profile;},get answers(){return answers;},useStore,loadProfile,ratePhoto,open(){if(!dialog.open)$("taste-open").click();},
    importError(text){if(dialog.open){reset();message(text);show("taste-choose");}},
    candidates,
    indexed(a){
      // Never replace the pair someone is looking at when final scoring ends.
      if(dialog.open&&getAsset()===a&&!saving&&(waiting?.asset===a||mode==="test"&&!exam))start();
    }};
}
