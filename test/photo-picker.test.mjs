import test from "node:test";
import assert from "node:assert/strict";
import {cropSize,frameOptions,inspectPixels,photoRatios,pickReason,rangeTimes,rankPhotos,refinements,variedChoices,visualDistance,choicesFor} from "../visual/photo-rank.mjs";
import {destinations,recommendedFormat} from "../visual/photo-destinations.mjs";
import {film,chapters,isCaseFile,originalLink} from "../visual/photo-sample.mjs";
import {blendedView} from "../visual/photo-rank.mjs";
import {publicFiles} from "../scripts/reframe-files.mjs";

import {describePeople,portraitScene,landscapeMotion} from "../visual/photo-composition.mjs";
import {walkingDirection,compositionGuide,guideScore} from "../visual/photo-scene-rules.mjs";
import {looks,applyColor,colorTransform,measureColor,recipeFor,recommendLook} from "../visual/photo-color.mjs";

const size={width:1920,height:1080};
function pixels(rightPatch=false) {
  const width=100,height=80,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const p=4*(y*width+x);
    data.set(rightPatch&&x>75?[215,35,65,255]:[130,130,130,255],p);
  }
  return inspectPixels({data,width,height});
}
const grid=pixels();
function candidate(time,w){
  const person={x:.5-w/2,y:.2,w,h:.6};
  return {time,seek:time,exact:true,byRatio:Object.fromEntries(photoRatios.map(r=>[r.key,frameOptions(grid,[person],size,r)]))};
}

test("aspect-first selection preserves each subject without forcing a different moment",()=>{
  const a=candidate(1,.16),b=candidate(2,.36),p=rankPhotos([a,b]);
  for(const ratio of ["portrait","square"]){
    assert.ok(p[ratio].coverage>.98&&p[ratio].safeHeadFit>.94);
    assert.ok([1,2].includes(p[ratio].time));
    if(p[ratio].compared)assert.notEqual(p[ratio].time,p[ratio].compared.time);
  }
  assert.match(pickReason(p.portrait),/未可靠辨出正脸/);
});
test("both ratios may select the same frame and only count unique measured candidates",()=>{
  const p=rankPhotos([candidate(.2,.23)]);
  assert.equal(p.portrait.time,p.square.time);assert.equal(p.square.samples,1);
  assert.equal(p.portrait.compared,undefined);
});
test("scene-only crops react to off-centre colour and remain inside the original image",()=>{
  const o=frameOptions(pixels(true),[],size,photoRatios[0]);
  assert.ok(o.crop.x+o.crop.w/2>size.width*.6);assert.ok(o.crop.x+o.crop.w<=size.width);
  assert.ok(o.clipped>=0 && o.clipped<=1);
});
test("native pixel dimensions stay exact on vertical, odd-size and square sources",()=>{
  for(const dims of [size,{width:721,height:1281},{width:401,height:401}])for(const r of photoRatios){
    const c=cropSize(dims,r);assert.equal(c.w*r.h,c.h*r.w);
    assert.ok(c.w<=dims.width&&c.h<=dims.height);
  }
});
test("coarse and neighbourhood searches remain inside the selected range",()=>{
  for(const [start,end] of [[4,4.03],[5,8.2],[10,500]]){
    const times=rangeTimes(start,end);
    const fine=refinements([ {seek:times[0]}, {seek:times.at(-1)} ],start,end,(end-start)/times.length);
    assert.ok([...times,...fine].every(t=>t>=start&&t<end));
    assert.ok(times.length<=60);
  }
});

function pattern(draw){
  const width=200,height=120,data=new Uint8ClampedArray(width*height*4);
  for(let j=0;j<height;j++)for(let i=0;i<width;i++)data.set([...draw(i,j,width,height),255],4*(j*width+i));
  return inspectPixels({width,height,data});
}
test("baked-in symmetric mattes stay out of the exported crop; a dark sky alone remains",()=>{
  const barred=pattern((x,y)=>y<10||y>=110?[4,4,4]:[135,124,114]);
  const c=frameOptions(barred,[],size,photoRatios[0]);
  assert.ok(c.crop.y>=90 && c.crop.y+c.crop.h<=990);
  assert.ok(c.rules.includes("matte"));
  const night=pattern((x,y)=>y<15?[3,4,5]:[102,80,72]);assert.equal(night.bounds.h,1);
});
test("two dark banks make a framing opening while one dark side does not",()=>{
  const gate=pattern((x,y,w)=>x>w*.29&&x<w*.59?[164,185,171]:[42+y*.14,48,45]);
  assert.ok(gate.structure.opening);const g=compositionGuide(gate,null);
  assert.ok(guideScore(g,{x:.22,y:0,w:.45,h:1})>guideScore(g,{x:.52,y:0,w:.45,h:1}));
  const single=pattern((x,y,w)=>x>w*.29?[164,185,171]:[42,48,45]);assert.equal(single.structure.opening,null);
});
test("a raised silhouette and its headroom are protected; a flat horizon makes no summit",()=>{
  const sky=[132,182,222],rock=[62,68,67];
  const ridge=pattern((x,y,w,h)=>y/h<.66-.41*Math.max(0,1-Math.abs(x/w-.68)/.17)?sky:rock);
  const peak=ridge.structure.crest;assert.ok(peak&&Math.abs(peak.x-.68)<.07);
  const c=frameOptions(ridge,[],size,photoRatios[0]);assert.ok(c.rules.includes("crest"));
  assert.ok(c.crop.x<size.width*peak.x && c.crop.x+c.crop.w>size.width*peak.x);
  assert.equal(pattern((x,y,w,h)=>y<h*.58?sky:rock).structure.crest,null);
});
test("a small traveller and a separate outline both influence the same crop",()=>{
  const body={x:.32,y:.55,w:.09,h:.28};
  const grid={structure:{crest:{x:.62,y:.25}}},scene={main:{body},important:[{body}]};
  const guide=compositionGuide(grid,scene);assert.ok(guide.companion);
  assert.ok(guideScore(guide,{x:.25,y:0,w:.42,h:1})>guideScore(guide,{x:.15,y:0,w:.42,h:1}));
  assert.ok(!compositionGuide(grid,{...scene,main:{body:{...body,w:.42,h:.8}}}).companion);
});
test("walking space follows repeated motion against a stable background, reversals and pans disable it",()=>{
  const body=x=>({x,y:.32,w:.12,h:.43,score:.87});
  const anchors=[.23,.27].map((x,i)=>({time:i*.4,bodies:[body(x)],values:Float32Array.from(grid.cells.flatMap(c=>[c.mean,c.rg,c.by]))}));
  assert.equal(walkingDirection(body(.32),.8,anchors,grid.cells,32),1);
  assert.equal(walkingDirection(body(.24),.8,anchors,grid.cells,32),0);
  const moving=grid.cells.map((c,i)=>({...c,mean:c.mean+((i%7)-3)*18}));
  assert.equal(walkingDirection(body(.32),.8,anchors,moving,32),0);
  const scene=portraitScene(describePeople(grid,[body(.4)]));scene.heading=1;
  const c=frameOptions(grid,[body(.4)],size,photoRatios[0],scene);assert.ok(c.rules.includes("lead-right"));
});
test("bright fragmented foreground on head and torso should lose to an unobstructed version of the same portrait",()=>{
  const body={x:.36,y:.18,w:.28,h:.62,score:.9};
  const source=noisy=>pattern((i,j,w,h)=>{
    const inside=i>w*.36&&i<w*.64&&j>h*.18&&j<h*.8;
    if(!inside)return [165,165,165];
    return noisy && ((i*11+j*5)%13<4)?[220,220,220]:[94,48,40];
  });
  const rows=[false,true].map((noisy,i)=>{
    const grid=source(noisy);
    return {time:i+1,seek:i+1,byRatio:Object.fromEntries(photoRatios.map(r=>[r.key,frameOptions(grid,[body],size,r)]))};
  });
  const p=rankPhotos(rows);assert.ok(rows[1].byRatio.square.speckle>rows[0].byRatio.square.speckle);
  assert.equal(p.square.time,1);assert.equal(p.portrait.time,1);
});
test("uncertain body-only portraits preserve context and offer a tighter alternate",()=>{
  const b={x:.55,y:.14,w:.22,h:.32};
  const o=frameOptions(grid,[b],size,photoRatios[1]);
  assert.ok(o.crop.y+o.crop.h<=size.height);assert.ok(o.headY>.15);
  assert.ok(o.coverage>.98 && o.crop.w===o.crop.h);
  assert.ok(o.otherFraming&&o.otherFraming.crop.h<o.crop.h);
  assert.ok(o.otherFraming.safeHeadFit>.94&&o.otherFraming.coverage>.98);
});
test("measured face receives separate evidence from a body-only head estimate",()=>{
  const b={x:.25,y:.1,w:.47,h:.8},f={x:.40,y:.13,w:.12,h:.20,confidence:.90};
  const s=portraitScene(describePeople(grid,[b],[f]));
  const o=frameOptions(grid,[b],size,photoRatios[1],s);
  assert.equal(o.hasFace,true);assert.match(pickReason(o),/检测到脸部/);
  assert.equal(frameOptions(grid,[b],size,photoRatios[1]).hasFace,false);
});
test("a coherent terrain boundary is distinct from a flat or vertically divided landscape",()=>{
  const scene=pattern((x,y)=>y<55?[62,138,209]:[39,92,46]);
  assert.ok(scene.boundary && Math.abs(scene.boundary.y-55/120)<.10);
  assert.equal(pixels(true).boundary,null);
  assert.equal(pixels().boundary,null);
});
test("explicit portrait with no subject asks the viewer to verify it",()=>{
  const byRatio=Object.fromEntries(photoRatios.map(r=>[r.key,frameOptions(grid,[],size,r)]));
  const p=rankPhotos([{time:.5,seek:.5,byRatio,scenery:byRatio}],"portrait");
  assert.equal(p.square.genre,"unlocated");assert.match(pickReason(p.square),/没有可靠定位/);
});

test("a local change in a quiet landscape steers the crop; exposure changes and broad motion do not",()=>{
  const scene=moving=>pattern((x,y)=>{
    if(x>145 && x<187 && y>42 && y<75 && moving)return [195,210,219];
    const n=x<110?((x*7+y*3)%23):0;return [79+n,104+n,99+n];
  });
  const before=scene(false),after=scene(true);
  after.motion=landscapeMotion(before.cells,after.cells);
  assert.ok(after.motion && after.motion.x>.70);
  const crop=frameOptions(after,[],size,photoRatios[0],null);
  assert.ok(crop.motionCoverage>.90);
  assert.equal(landscapeMotion(before.cells,before.cells.map(c=>({...c,mean:c.mean+26}))),null);
  assert.equal(landscapeMotion(before.cells,before.cells.map((c,i)=>({...c,rg:c.rg+(i%2?42:-42)}))),null);
});

function colorFixture(){
  const width=16,height=14,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([90+x*8,45+y*7,60+2*x,255],(y*width+x)*4);
  return {data,width,height};
}

test("platform recommendations distinguish image posts, geography and portrait orientation",()=>{
  const [red,douyin,weibo]=destinations;
  assert.equal(recommendedFormat(red,"landscape"),"portrait");
  assert.equal(recommendedFormat(douyin,"portrait"),"portrait");
  assert.equal(recommendedFormat(douyin,"landscape"),"classic");
  assert.equal(recommendedFormat(weibo,"portrait"),"square");
  for(const d of destinations){
    assert.ok(d.formats.every(k=>photoRatios.some(r=>r.key===k)));
    assert.ok(d.formats.includes(recommendedFormat(d,"landscape")));
  }
  assert.ok(douyin.formats.includes("vertical") && !red.formats.includes("vertical"));
});
test("a selection offers different times and views; a still image cannot fill a shortlist",()=>{
  const make=(n,time,score)=>({time,score,people:0,signature:Uint8Array.from({length:360},(_,i)=>Math.round(100+72*Math.sin(i*.14+n)))});
  const best=make(0,0,1),clone=make(0,2,.997),tooClose=make(2,.04,.995),early=make(1,1.8,.98),late=make(3,4.3,.96),blurry=make(5,5,.40);
  assert.equal(visualDistance(best.signature,clone.signature),0);
  assert.deepEqual(variedChoices([best,clone,tooClose,early,late,blurry],5).map(c=>c.time).sort(),[0,1.8,4.3]);
  assert.deepEqual(variedChoices([best,clone],5),[best]);
  assert.deepEqual(variedChoices([best],.02),[best]);
});
test("an album retains more than three distinct moments while repeated crops and blank frames are excluded",()=>{
  const sig=n=>Uint8Array.from({length:360},(_,i)=>Math.round(120+90*Math.sin(i*.05+n*.91)));
  const pool=Array.from({length:6},(_,i)=>({time:i*1.2,score:1-i*.008,people:0,signature:sig(i)}));
  assert.equal(variedChoices([...pool,{...pool[2],time:12}],12).length,6);
  assert.throws(()=>rankPhotos([{blank:true,time:1}]),/纯色/);
});
test("people and scenery in different views both survive automatic ranking, including later in the source",()=>{
  const sig=n=>Uint8Array.from({length:360},(_,i)=>Math.round(120+90*Math.sin(i*.05+n*1.5)));
  const rows=[0,1,2,3,4,5].map((time,i)=>{
    const p=candidate(time,.26),view=sig(i<3?0:2);
    for(const key of Object.keys(p.byRatio)){
      const original=p.byRatio[key];
      p.byRatio[key]={...original,...(i>=3?{genre:"landscape",people:0}:{}),signature:view};
    }
    return {...p,view,scenery:p.byRatio};
  });
  const options=choicesFor(rankPhotos(rows).square);
  assert.deepEqual(new Set(options.map(p=>p.genre)),new Set(["portrait","landscape"]));
  assert.equal(options.length,2);assert.equal(options[0].sceneCount,2);
});
test("an aspect that necessarily clips a principal head can return no qualifying photo",()=>{
  const frame=candidate(.5,.26);
  frame.byRatio.square={...frame.byRatio.square,headFit:.45,people:2,hasFace:true};
  const result=rankPhotos([frame],"portrait");
  assert.equal(result.square,null);assert.deepEqual(choicesFor(result.square),[]);
  assert.ok(result.portrait);
});
test("sample chapters require the original file fingerprint",async()=>{
  assert.equal(new Set(chapters.map(c=>c.id)).size,chapters.length);
  for(const c of chapters){assert.ok(c.start>=0&&c.start<c.end&&c.end<=film.duration);
    assert.ok(["portrait","landscape","food","auto"].includes(c.mode));assert.ok(originalLink(c.start).startsWith(film.source));}
  const sameName={name:"一个人旅行VLOG 当我35岁第一次去欧洲 巴塞罗那 朝圣之路.mp4",size:1164801480,slice:()=>new Blob(["different video"])};
  assert.equal(await isCaseFile(sameName,film.duration),false);
  assert.equal(await isCaseFile(sameName,91),false);
  assert.ok(publicFiles.includes("photo-sample.mjs"));assert.ok(publicFiles.every(f=>!f.startsWith("media/")));
});
test("blended source content is distinguished from either side of an edit and from still footage",()=>{
  const a=Uint8Array.from([20,80,200,30,170,60]),c=Uint8Array.from([140,30,40,210,20,120]);
  const mix=Uint8Array.from(a,(x,i)=>(x+c[i])/2);
  assert.equal(blendedView(a,mix,c),true);assert.equal(blendedView(a,c,c),false);assert.equal(blendedView(a,a,a),false);
});
test("neutral grade and zero strength preserve the actual source pixels",()=>{
  const src=colorFixture(),original=src.data.slice(),stats=measureColor(src);
  for(const state of [recipeFor("original",stats),{...recipeFor("story",stats),strength:0}]){
    applyColor(src,colorTransform(state));assert.deepEqual(src.data,original);
  }
});
test("tone settings adapt to contrast and the low-light face measurement",()=>{
  const stats={mid:.25,p10:.08,p95:.98,saturation:.32,faceMid:.26};
  const b=recipeFor("soft",stats),a=recipeFor("soft",{...stats,p10:.25,mid:.52,p95:.78,faceMid:.62});
  assert.ok(b.highlights<a.highlights && b.shadows>a.shadows && b.exposure>a.exposure);
  assert.equal(recommendLook({genre:"portrait",hasFace:true},stats),"soft");
  assert.equal(recommendLook({genre:"landscape"},stats),"vista");
});
test("every filter is distinct, respects zero strength and renders identically across export strips",()=>{
  const f={x:.2,y:.15,w:.6,h:.55};
  const fingerprints=new Set();
  for(const {id} of looks.filter(look=>look.id!=="original")){
    const all=colorFixture(),partial=colorFixture(),src=all.data.slice(),transform=colorTransform(recipeFor(id,measureColor(all,f)));
    applyColor(all,transform,f);
    for(let y=0;y<partial.height;y+=2){
      const data=partial.data.subarray(y*partial.width*4,(y+2)*partial.width*4);
      applyColor({data,width:partial.width,height:2},transform,f,y,partial.height);
    }
    assert.deepEqual(all.data,partial.data);assert.notDeepEqual(all.data,src);
    const fingerprint=all.data.join(",");
    assert.ok(!fingerprints.has(fingerprint),id+" duplicates another filter");fingerprints.add(fingerprint);
    const neutral=colorFixture();
    applyColor(neutral,colorTransform({...transform.settings,strength:0}),f);
    assert.deepEqual(neutral.data,src);
    if(id==="mono")for(let p=0;p<all.data.length;p+=4){assert.equal(all.data[p],all.data[p+1]);assert.equal(all.data[p+1],all.data[p+2]);}
  }
});


test("long-video suggestions prefer distinct frames and keep nearby lookalikes together",async()=>{
  const {chooseAnchors}=await import("../visual/photo-segments.mjs");
  const frame=(time,value,quality)=>({time,quality,signature:[value,value,value]});
  const samples=[frame(5,.2,.9),frame(7,.22,.8),frame(50,.21,.7),frame(81,.65,.88),frame(133,.88,.75)];
  const chosen=chooseAnchors(samples,145,4);
  assert.deepEqual(chosen.map(c=>c.time).sort((a,b)=>a-b),[5,81,133]);
  assert.equal(chooseAnchors(samples.map(x=>({...x,signature:[.2,.2,.2]})),145,4).length,1);
});
