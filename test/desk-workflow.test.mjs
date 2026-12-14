import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {readSlices} from "../visual/weight-reader.mjs";
import {albumFormat,containsPerson,matchingGroups} from "../visual/album-policy.mjs";
import {destinations,photoRatios} from "../visual/photo-destinations.mjs";
import {draftContents,unpackDraft,saveSelection} from "../visual/selection-draft.mjs";
import {prepareImport,scanPlayer,acquireVideo} from "../visual/video-io.mjs";
import {transitionReviewer} from "../visual/frame-edits.mjs";
import {watchGraphics} from "../visual/model.mjs";
import {readTensor} from "../visual/scan-scheduling.mjs";
import {scanReport,scanStatus} from "../visual/scan-diagnostics.mjs";
import {zipWriter} from "../visual/zip.mjs";
import {assetHashes} from "../scripts/reframe-files.mjs";

const root=new URL("https://example.test/");
const files=["A","B","C"].map(name=>({name,bytes:1,sha256:createHash("sha256").update(name).digest("hex")}));
const urlName=url=>url.pathname.slice(1);
test("retry only the failed slice, even if requests finish out of order",async()=>{
  let failures=0;
  const progress=[],requests=[],partial=new Map();
  const request=async url=>{
    const n=urlName(url);requests.push(n);
    if(n==="A")await new Promise(r=>setTimeout(r,10));
    if(n==="B"&&!failures++)return new Response("",{status:503});
    return new Response(n);
  };
  const result=await readSlices(root,files,3,partial,"scene",n=>progress.push(n),{request,backoff:1});
  assert.equal(new TextDecoder().decode(result),"ABC");
  assert.deepEqual(progress,[0,1,2,3]);
  assert.deepEqual(requests.sort(),["A","B","B","C"]);
  assert.equal(partial.size,0);
});
test("equal-length corruption is rejected and a manual retry reuses verified bytes",async()=>{
  const partial=new Map(),requests=[];
  let corrupt=true;
  const call=()=>readSlices(root,files,3,partial,"aesthetic",()=>{},{backoff:0,request:async url=>{
    const n=urlName(url);requests.push(n);
    return new Response(n==="B"&&corrupt?"X":n);
  }});
  await assert.rejects(call(),/校验/);
  assert.equal(partial.get("aesthetic").loaded,2);
  corrupt=false;requests.length=0;
  assert.equal(new TextDecoder().decode(await call()),"ABC");
  assert.deepEqual(requests,["B"]);
});
test("invalid manifest size fails before download",async()=>{
  await assert.rejects(readSlices(root,files,2,new Map(),"scene",()=>{}),/大小/);
});
test("a version change invalidates partial bytes",async()=>{
  const partial=new Map();
  const req=async u=>urlName(u)==="B"?new Response(null,{status:404}):new Response(urlName(u));
  await assert.rejects(readSlices(root,files,3,partial,"scene",()=>{},{request:req}),/404/);
  const calls=[];
  await readSlices(root,files.toReversed(),3,partial,"scene",()=>{},{request:async u=>{calls.push(urlName(u));return new Response(urlName(u));}});
  assert.equal(calls.length,3);
});
test("automatic, upright and fixed 3:4 have separate evaluation scopes",()=>{
  const asset={formats:{},upright:{}},d=destinations[0];
  const auto=albumFormat(asset,d);
  asset.upright[d.id]=true;
  const upright=albumFormat(asset,d);
  asset.formats[d.id]="portrait";
  const fixed=albumFormat(asset,d);
  assert.equal(new Set([auto.scope,upright.scope,fixed.scope]).size,3);
  assert.equal(auto.formats.length,4);assert.equal(fixed.formats,undefined);
  assert.ok(upright.upright&&!fixed.upright);
});
test("people search can find the other crop in a group without relabelling",()=>{
  const person={label:"person",x:.12,y:.2,w:.22,h:.43,score:.93};
  const pick={genre:"landscape",sceneObjects:[person],cropBounds:{x:0,y:0,w:1,h:1}};
  const outside={...pick,cropBounds:{x:.4,y:0,w:.6,h:1}};
  const tiny={...pick,sceneObjects:[{...person,w:.01,h:.03}]};
  assert.ok(containsPerson(pick)&&!containsPerson(tiny)&&!containsPerson(outside));
  assert.deepEqual(matchingGroups([[0,1],[2]],[outside,pick,tiny],"people"),[[1]]);
  assert.equal(pick.genre,"landscape");
});
test("saved order, independent crops and recipe survive storage without raw images",()=>{
  const asset={key:"f",width:1280,height:720,duration:60,formats:{xiaohongshu:"square"},upright:{}};
  const item=x=>({ratio:photoRatios[1],pick:{time:3.44,seek:3.44,sourcePoster:"large",crop:{x,y:0,w:720,h:720}}});
  const data=draftContents(asset,"xiaohongshu",[item(21),item(3),item(21),item(999)],true,new Map([["key",{id:"original"}]]));
  assert.ok(!JSON.stringify(data).includes("large"));
  const draft=unpackDraft(structuredClone(data),1280,720,60);
  assert.deepEqual(draft.photos.map(row=>row.pick.crop.x),[21,3]);
  assert.equal(draft.edits.get("key").id,"original");
  assert.equal(draft.formats.xiaohongshu,"square");assert.ok(draft.manual);
  assert.equal(unpackDraft(data,1280,720,61),null);
  assert.equal(saveSelection({...asset,session:{}},null,[],false,new Map()),undefined);
});
test("ZIP output preserves UTF-8 filenames and central directory offsets",async()=>{
  const z=zipWriter();z.add("测试.jpg",new Uint8Array([1,2,3]));z.add("note.txt","text");
  const f=z.finish(),bytes=await f.arrayBuffer(),view=new DataView(bytes);
  assert.equal(view.getUint32(0,true),0x04034b50);
  assert.equal(view.getUint32(bytes.byteLength-22,true),0x06054b50);
  assert.equal(view.getUint16(bytes.byteLength-12,true),2);
  assert.equal(view.getUint32(view.getUint32(bytes.byteLength-6,true),true),0x02014b50);
});
test("runtime SHA values match release assets for both sets of weights",async()=>{
  const read=async path=>readFile(new URL("../visual/"+path,import.meta.url),"utf8");
  const source=await read("model-download.mjs");
  for(const [name] of JSON.parse(await read("vendor/topiq-tf/weights.json")).parts)
    assert.ok(source.includes(assetHashes["vendor/topiq-tf/"+name]));
  for(const {name,sha256} of JSON.parse(await read("vendor/travel-vision/weights.json")).shards)
    assert.equal(sha256,assetHashes["vendor/travel-vision/"+name]);
});

test("opening an empty gallery does not write a blank draft",()=>{
  const a={key:"new",controller:new AbortController(),width:1280,height:720,duration:10,draftReady:true,formats:{},upright:{}};
  saveSelection(a,destinations[0].id,[],false,new Map(),()=>assert.fail("Unexpected storage access"));
  assert.equal(a.lastDraft,undefined);
});
test("manual retry after a missing file keeps completed slices and avoids a retry loop",async()=>{
  const seen=[],partial=new Map();
  let missing=true;
  const task=()=>readSlices(root,files,3,partial,"scene",()=>{},{
    request:async url=>{
      const name=urlName(url);seen.push(name);
      return name==="B"&&missing?new Response(null,{status:404}):new Response(name);
    },backoff:1
  });
  await assert.rejects(task(),/404/);
  assert.equal(seen.filter(n=>n==="B").length,1);
  missing=false;
  assert.equal(new TextDecoder().decode(await task()),"ABC");
  assert.deepEqual(seen.sort(),["A","B","B","C"]);
});
test("site-relative entry points and import map resolve to verified release assets under a repository prefix",async()=>{
  const html=await readFile(new URL("../visual/index.html",import.meta.url),"utf8");
  const base=new URL("https://example.test/frame-picker/");
  const {imports}=JSON.parse(html.split('<script type="importmap">')[1].split('</script>')[0]);
  const entries=[...html.matchAll(/<(?:link|script) [^>]*?(?:src|href)="(\.\/[^"]+)"/g)].map(m=>m[1]);
  assert.ok(entries.some(e=>e.includes("start-desk.mjs")));
  assert.doesNotMatch(html,/class="local-note"|首次选片需加载约/);
  for(const href of [...entries,...Object.values(imports)]){
    const url=new URL(href,base);
    assert.ok(url.href.startsWith(base.href),href);
    assert.ok(Object.hasOwn(assetHashes,url.pathname.slice(base.pathname.length)),href);
  }
});

test("scan diagnostics use a closed vocabulary and stop timing after completion",()=>{
  let now=10;
  const report=scanReport(()=>now);
  report.step("weights");now+=15;report.step("hidden-name.mp4");report.finish("raw exception");
  report.step("scan");now+=32;report.finish("OK");now+=96;report.step("score");
  assert.equal(report.summary(),"帧致 119    OK\n模型准备  15 ms\n扫描与识别  32 ms");
});

test("background counts refer to completed reviews in this scan only",()=>{
  const report=scanReport(()=>0);
  report.step("scan");
  report.backgroundCheck();report.backgroundCheck();
  report.finish("OK");report.backgroundCheck();
  assert.equal(report.backgroundCount,2);
  assert.match(report.summary(),/后台已检查  2 段$/);
  assert.doesNotMatch(scanReport().summary(),/后台/);
});

test("lost WebGL context stops pending work without touching other backends",()=>{
  const canvas=new EventTarget(),controller=new AbortController();
  const gl={canvas,isContextLost:()=>false};
  const fake={getBackend:()=>"webgl",backend:()=>({getGPGPUContext:()=>({gl})})};
  watchGraphics({getBackend:()=>"wasm"},controller);
  watchGraphics(fake,controller);
  assert.equal(controller.signal.aborted,false);
  canvas.dispatchEvent(new Event("webglcontextlost"));
  assert.equal(controller.signal.aborted,true);
  const stale=new AbortController();
  gl.isContextLost=()=>true;
  watchGraphics(fake,stale);
  assert.equal(stale.signal.aborted,true);
});

test("scan state shows completed checks while the last window is still being reviewed",()=>{
  assert.deepEqual(scanStatus(0,100,0),{label:"正在扫描 0%",tab:"扫描 0% · 0 段"});
  assert.deepEqual(scanStatus(3,8,1),{label:"正在扫描 37%",tab:"扫描 37% · 1 段"});
  assert.deepEqual(scanStatus(8,8,7),{label:"正在核对镜头",tab:"核对镜头 · 7 段"});
});

test("an import starts reading in the file event, and cancellation releases its decoder exactly once",async t=>{
  const page=new EventTarget(),made=[];
  page.hidden=false;
  page.createElement=type=>{
    assert.equal(type,"video");
    const video=Object.assign(new EventTarget(),{
      releases:0,pause(){},removeAttribute(name){delete this[name];},load(){this.releases++;}
    });
    made.push(video);return video;
  };
  globalThis.document=page;
  t.after(()=>{delete globalThis.document;});
  const blob=new Blob(["video"]);
  const first=prepareImport(blob);
  assert.match(made[0].src,/^blob:/);
  page.hidden=true;page.dispatchEvent(new Event("visibilitychange"));
  made[0].dispatchEvent(new Event("loadeddata"));
  assert.equal(await first.ready,made[0]);
  first.close();first.close();
  await Promise.resolve();
  assert.equal(made[0].releases,1);
  const second=prepareImport(blob);
  second.close();second.close();
  await assert.rejects(second.ready,{name:"AbortError"});
  assert.equal(made[1].releases,1);
  const broken=prepareImport(blob);
  made[2].dispatchEvent(new Event("error"));
  await assert.rejects(broken.ready,/无法解码/);
  broken.close();
  assert.equal(made[2].releases,1);
});

test("only hidden WebGL reads bypass throttled GPU polling",async t=>{
  const page={hidden:false};
  let backend="webgl";
  globalThis.document=page;globalThis.tf={getBackend:()=>backend};
  t.after(()=>{delete globalThis.document;delete globalThis.tf;});
  const tensor={data:async()=>"async",dataSync:()=>"direct",array:async()=>["async"],arraySync:()=>["direct"]};
  assert.equal(await readTensor(tensor),"async");
  page.hidden=true;
  assert.equal(await readTensor(tensor),"direct");
  assert.deepEqual(await readTensor(tensor,true),["direct"]);
  assert.equal(await readTensor(null),undefined);
  assert.equal(await readTensor({data:async()=>12}),12);
  backend="wasm";
  assert.equal(await readTensor(tensor),"async");
  page.hidden=false;backend="webgl";
  assert.deepEqual(await readTensor(tensor,true),["async"]);
});

test("a cancelled wait cannot steal or block the import playhead",async()=>{
  const video={},asset={scanPlayer:scanPlayer(video)};
  const first=await acquireVideo(asset);
  const stop=new AbortController();
  const cancelled=acquireVideo(asset,stop.signal);
  let started=false;
  const next=acquireVideo(asset).then(reader=>{started=true;return reader;});
  stop.abort();await Promise.resolve();
  assert.equal(started,false);
  first.release();
  await assert.rejects(cancelled,{name:"AbortError"});
  const last=await next;
  assert.equal(last.video,video);
  last.release();
});

test("transition checks can seek while hidden without creating another player",async t=>{
  const signal=new AbortController().signal;
  const visited=[],created=[];
  const video=new EventTarget();
  Object.assign(video,{duration:10,readyState:4});
  Object.defineProperty(video,"currentTime",{
    get:()=>visited.at(-1)??0,
    set:value=>{visited.push(value);queueMicrotask(()=>video.dispatchEvent(new Event("seeked")));}
  });
  const ctx={canvas:{},drawImage(){},getImageData:()=>({data:new Uint8Array(36*19*4)})};
  const page=new EventTarget();
  page.hidden=true;
  page.createElement=tag=>{created.push(tag);return {getContext:()=>ctx};};
  globalThis.document=page;t.after(()=>{delete globalThis.document;});
  const asset={url:"blob:local",duration:10,scanPlayer:scanPlayer(video)};
  const review=transitionReviewer(asset,signal);
  assert.equal(await review.test({},3),false);
  assert.equal(await review.test({},6),false);
  review.close();
  assert.deepEqual(created,["canvas"]);
  assert.deepEqual(visited,[3-.42,3+.42,6-.42,6+.42]);
});

test("worker sessions isolate each film, honor cancellation and only retry transport failures locally",async t=>{
  const previous=new Map(["Worker","VideoDecoder","OffscreenCanvas"].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  t.after(()=>{for(const [k,d] of previous){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}});
  let thread,workers=0;
  const observed=[];
  class FakeWorker{
    constructor(){thread=this;workers++;}
    postMessage(data){
      observed.push(data);
      if(data.type==="open")queueMicrotask(()=>this.receive({id:data.id,result:true}));
    }
    receive(data){this.onmessage({data});}
    terminate(){this.terminated=true;}
  }
  const {connectVision}=await import("../visual/vision-channel.mjs?test");
  const film=()=>({blob:new Blob(["abc"]),width:2,height:2,duration:3,controller:new AbortController()});
  const unsupported=film();
  globalThis.Worker=undefined;
  await connectVision(unsupported);
  assert.equal(unsupported.compute,undefined);
  Object.assign(globalThis,{Worker:FakeWorker,VideoDecoder:class{},OffscreenCanvas:class{}});
  const first=film(),second=film(),seen=[];
  await connectVision(first,()=>seen.push("old"));
  const owner=observed[0].owner;
  const old=first.compute("prepare",null,first.controller.signal);
  first.controller.abort();
  await assert.rejects(old,{name:"AbortError"});
  await connectVision(second,()=>seen.push("new"));
  assert.equal(workers,1);
  const nextOwner=observed.at(-1).owner;
  thread.receive({weights:{},owner});
  thread.receive({weights:{},owner:nextOwner});
  assert.deepEqual(seen,["new"]);
  const signal=second.controller.signal,cancel=new AbortController();
  const pending=second.compute("inspect",{},cancel.signal);
  const id=observed.at(-1).id;
  cancel.abort();
  await assert.rejects(pending,{name:"AbortError"});
  assert.deepEqual(observed.at(-1),{type:"cancel",id});
  let fallbacks=0;
  const local=()=>++fallbacks;
  const failed=second.compute("prepare",null,signal,null,local);
  const fid=observed.at(-1).id;
  thread.receive({id,result:"stale"});
  thread.receive({id:fid,error:"bad checksum"});
  await assert.rejects(failed,/bad checksum/);
  assert.equal(fallbacks,0);
  const values=[];
  const scored=second.compute("score",[],signal,(a,b)=>values.push([a,b]),local);
  const sid=observed.at(-1).id;
  thread.receive({id:sid,progress:[3,6]});
  thread.receive({id:sid,result:new Map([["ok",7]])});
  assert.deepEqual(values,[[3,6]]);
  assert.equal((await scored).get("ok"),7);
  // Only one compute job may enter the worker. The watchdog for a queued
  // crop starts on dispatch. A cancelled waiter must never reach the GPU.
  const take=second.compute("inspect",{},signal);
  const holder=observed.at(-1);
  const skip=new AbortController();
  const waiting=second.compute("features",[],skip.signal);
  const last=second.compute("score",[],signal);
  assert.equal(observed.at(-1),holder);
  skip.abort();
  thread.receive({id:holder.id,result:42});
  assert.equal(await take,42);
  await assert.rejects(waiting,{name:"AbortError"});
  assert.equal(observed.at(-1).type,"score");
  assert.equal(observed.filter(row=>row.type==="features").length,0);
  thread.receive({id:observed.at(-1).id,result:23});
  assert.equal(await last,23);
  const lost=second.compute("inspect",{},signal,null,local);
  thread.onmessageerror();
  assert.equal(await lost,1);assert.ok(thread.terminated);
  assert.equal(second.compute,undefined);
  second.controller.abort();
});

test("an independent reviewer reads WebGL results without browser paint timers",async t=>{
  globalThis.WorkerGlobalScope=class{};
  globalThis.tf={getBackend:()=>"webgl"};
  t.after(()=>{delete globalThis.WorkerGlobalScope;delete globalThis.tf;});
  assert.deepEqual(await readTensor({arraySync:()=>[1,2]},true),[1,2]);
  assert.equal(await readTensor({dataSync:()=>17}),17);
});

test("freeze observations stay in diagnostics and stop at completion",()=>{
  const report=scanReport(()=>7);
  report.step("scan");report.frozen();report.finish("OK");report.frozen();
  assert.match(report.summary(),/浏览器冻结  1 次$/);
  assert.doesNotMatch(scanStatus(6,9,3).label,/后台|冻结/);
});

test("both standalone workers can load their complete static graphs without a page import map",async()=>{
  const visited=new Set();
  async function visit(href){
    const path=href.split("?")[0];
    if(visited.has(path))return;
    visited.add(path);
    assert.ok(Object.hasOwn(assetHashes,path),path);
    if(path.startsWith("vendor/"))return;
    const code=await readFile(new URL("../visual/"+path,import.meta.url),"utf8");
    for(const [,child] of code.matchAll(/(?:from\s*|import\s*\(\s*)["']\.\/([\w./-]+\.mjs(?:\?edition=\d+)?)["']/g)){
      await visit(child);
    }
  }
  await visit("vision-worker.mjs");await visit("segment-scan-worker.mjs");
  for(const path of ["scan-surfaces.mjs","photo-overview.mjs","photo-final-aesthetic.mjs","model.mjs","segment-index-reader.mjs"])assert.ok(visited.has(path));
});

test("cache reclamation keeps active, small and unknown textures and restores the runtime settings",async()=>{
  const {trimVisionCache}=await import("../visual/vision-resources.mjs");
  const live={},big=[{},{}],tiny=[{}],other=[{}],raw=[{}];
  const pool={
    freeTextures:{"512_256_3_true":big,"2_2_3_true":tiny,"512_256_2_false":other,"512_512_1_undefined":raw},
    usedTextures:{"512_256_3_true":[live]},
    acquireTexture([x,y],mode,packed){
      assert.equal(x,512);
      assert.deepEqual([y,packed],mode?[256,true]:[512,undefined]);
      return (mode?big:raw).pop();
    },
    releaseTexture(texture){
      assert.ok(texture&&texture!==live);
      assert.equal(threshold,0);
    }
  };
  let threshold=-1;
  const env={getNumber:()=>threshold,getBool:()=>true,set:(key,n)=>{assert.equal(key,"WEBGL_DELETE_TEXTURE_THRESHOLD");threshold=n;}};
  const tf={getBackend:()=>"webgl",backend:()=>({getTextureManager:()=>pool}),env:()=>env};
  trimVisionCache(tf);
  assert.deepEqual([big.length,tiny.length,other.length,raw.length],[0,1,1,0]);
  assert.equal(threshold,-1);
  big.push({});
  pool.acquireTexture=()=>{throw Error("lost");};
  assert.throws(()=>trimVisionCache(tf),/lost/);
  assert.equal(threshold,-1);
  trimVisionCache({getBackend:()=>"cpu"});
  trimVisionCache({getBackend:()=>"webgl",backend:()=>({})});
});

test("preference batches carry only source geometry and preserve order, cache identity and progress",async()=>{
  const {preferenceFeatures}=await import("../visual/preference-photos.mjs");
  const {cropId}=await import("../visual/preference-decks.mjs");
  const picks=Array.from({length:19},(_,i)=>({time:i,seek:i+.2,exact:true,
    crop:{x:20,y:0,w:120,h:160,unused:1},sourcePoster:"poster",editorial:{}}));
  const sizes=[],progress=[];
  const asset={compute:async(type,rows,signal,report)=>{
    assert.equal(type,"features");
    sizes.push(rows.length);
    assert.deepEqual(Object.keys(rows[0]).sort(),["crop","exact","seek","time"]);
    assert.deepEqual(Object.keys(rows[0].crop).sort(),["h","w","x","y"]);
    report(rows.length*2);
    return new Map(rows.map(row=>[cropId(row),row.time]));
  }};
  const signal=new AbortController().signal;
  const values=await preferenceFeatures(asset,[...picks,picks[1]],signal,(i,n)=>progress.push([i,n]));
  assert.equal(await preferenceFeatures(asset,picks,signal),values);
  assert.deepEqual(sizes,[8,8,3]);
  assert.deepEqual(progress,[[16,38],[32,38],[38,38]]);
  assert.deepEqual([...values.values()],picks.map(p=>p.time));
});

test("TOPIQ channel layout and stripe boundaries match the full convolution",async()=>{
  // Load the same UMD bundle with CommonJS bindings in both the standalone
  // upload package and the ESM site. Leave the Node globals untouched.
  const {compileFunction}=await import("node:vm");
  const {createRequire}=await import("node:module");
  const script=new URL("../visual/vendor/tf.min.js",import.meta.url);
  const lib={exports:{}};
  compileFunction(await readFile(script,"utf8"),["require","module","exports"])(createRequire(script),lib,lib.exports);
  const tf=lib.exports;
  const {executeTOPIQStep}=await import("../visual/topiq-tf.mjs");
  await tf.ready();
  const count=tf.memory().numTensors;
  tf.tidy(()=>{
    const step=(op,inputs,a,layout)=>tf.tidy(()=>executeTOPIQStep(tf,op,inputs,a,layout));
    const attrs={strides:[1,1],pads:[1,1,1,1],kernel_shape:[3,3]};
    const filter=tf.randomUniform([3,3,64,4],-1,1,"float32",17);
    const bias=tf.tensor1d([0.1,0.2,-0.4,1]);
    for(const height of [192,256,336,96]){
      const x=tf.randomUniform([1,64,height,6],-1,1,"float32",height);
      const expected=step("Conv",[x,filter,bias],attrs,null);
      const layout=new WeakSet();
      const packed=step("Conv",[x,filter,bias],attrs,layout);
      assert.equal(layout.has(packed),true);
      assert.deepEqual(packed.transpose([0,3,1,2]).dataSync(),expected.dataSync());
      const actual=step("Relu",[packed],{},layout);
      const half=step("Slice",[actual,[1],[3],[1]],{},layout);
      const plus=step("Add",[half,tf.scalar(2)],{},layout);
      const reduced=step("ReduceMean",[plus],{axes:[2,3]},layout);
      const ref=expected.relu().slice([0,1,0,0],[-1,2,-1,-1]).add(2).mean([2,3]);
      assert.deepEqual(reduced.shape,ref.shape);
      assert.deepEqual(reduced.dataSync(),ref.dataSync());
    }
  });
  assert.equal(tf.memory().numTensors,count);
});

test("TOPIQ frees upload scratch space and large idle buffers separately",async()=>{
  const {trimVisionCache}=await import("../visual/vision-resources.mjs");
  const raw=[{}],big=[{},{}],small=[{}],live=[{}];
  const pool={
    freeTextures:{"2048_1024_3_undefined":raw,"2048_1024_3_true":big,"1024_512_3_true":small},
    usedTextures:{"2048_1024_3_true":live},
    acquireTexture([r,c],usage,packed){
      assert.equal(usage,1);
      assert.deepEqual([r,c],[2048,1024]);
      return (packed?big:raw).pop();
    },
    releaseTexture(texture){assert.ok(texture&&texture!==live[0]);assert.equal(limit,0);}
  };
  let limit=-1;
  const env={getNumber:()=>limit,set:(_,n)=>{limit=n;}};
  const tf={getBackend:()=>"webgl",backend:()=>({getTextureManager:()=>pool}),env:()=>env};
  trimVisionCache(tf,"upload");
  assert.deepEqual([raw.length,big.length,small.length,live.length,limit],[0,2,1,1,-1]);
  trimVisionCache(tf,"resize");
  assert.deepEqual([raw.length,big.length,small.length,live.length,limit],[0,0,1,1,-1]);
});

test("Review follows the visible order, skipping the reference without wrapping",async()=>{
  const {reviewStep}=await import("../visual/photo-review.mjs");
  for(const length of [1,2,3,25,431]){
    for(const fixed of [-1,0,Math.floor(length/2),length-1]){
      const order=Array.from({length},(_,i)=>i).filter(i=>i!==fixed);
      for(const [at,pos] of order.entries()){
        assert.equal(reviewStep(pos,-1,length,fixed),order[at-1]??-1);
        assert.equal(reviewStep(pos,1,length,fixed),order[at+1]??-1);
      }
    }
  }
});

test("review dial clamps to both ends and excludes the pinned reference in either direction",async()=>{
  const {dialStep}=await import("../visual/photo-review.mjs");
  for(let n=1;n<=12;n++){
    for(let pin=-1;pin<n;pin++){
      const order=Array.from({length:n},(_,i)=>i).filter(i=>i!==pin);
      for(const [rank,from] of order.entries()){
        for(let k=-n;k<=n;k++){
          assert.equal(dialStep(from,k,n,pin),order[Math.max(0,Math.min(order.length-1,rank+k))]);
        }
      }
    }
  }
  assert.equal(dialStep(0,1,0),-1);
});
