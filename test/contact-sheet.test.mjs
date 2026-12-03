import test from "node:test";
import assert from "node:assert/strict";
import {readTime,shotOrder,groupedMoments,photoKey,manualRanges,saveRanges,sourceKey} from "../visual/photo-library.mjs";

test("manual input accepts original-film clocks and seconds without shifting the range",()=>{
  assert.equal(readTime(" 32:57.50 "),1977.5);
  assert.equal(readTime("1977.50"),1977.5);
  for(const text of ["","12:61","-1","1:3:4","Infinity","2秒"])assert.ok(Number.isNaN(readTime(text)));
});

test("same-frame crops share a gallery tile but are independently exportable",()=>{
  const crop={x:60,y:0,w:540,h:720};
  const a={time:2253.302,crop},b={...a,crop:{x:140,y:0,w:540,h:720}},c={time:2253.334,crop};
  assert.deepEqual(groupedMoments([a,c,b]),[[0,2],[1]]);
  assert.notEqual(photoKey("portrait",a),photoKey("portrait",b));
  assert.notEqual(photoKey("portrait",a),photoKey("square",a));
});

test("saved ranges belong to their source, stay chronological and reject obsolete bounds",async()=>{
  const data=new Map();
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}});
  try{
    const first=await sourceKey(new File(["clip-a"],"copy.mp4")),second=await sourceKey(new File(["clip-b"],"copy.mp4"));
    assert.notEqual(first,second);
    const p=(start,name)=>({start,end:start+3,name,chapter:"user-"+start,manual:true});
    assert.ok(saveRanges(first,[p(45,"C"),p(20,"B"),{...p(3,"auto"),manual:false},p(0,"A")]));
    assert.deepEqual(manualRanges(first,40).sort(shotOrder).map(r=>r.name),["A","B"]);
    assert.deepEqual(manualRanges(second,55),[]);
    data.set("frames/manual/"+first,"broken");assert.deepEqual(manualRanges(first,55),[]);
  }finally{if(descriptor)Object.defineProperty(globalThis,"localStorage",descriptor);else delete globalThis.localStorage;}
});
