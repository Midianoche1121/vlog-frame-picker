import test from "node:test";
import assert from "node:assert/strict";
import {createReviewBuffer} from "../visual/review-buffer.mjs";
import {photoKey} from "../visual/photo-library.mjs";

const clip={};
const shot=(time,w=1280,h=720)=>({pick:{time,seek:time+.01,exact:true,crop:{x:0,y:0,w,h}}});
const key=item=>photoKey("wide",item.pick);
const get=(store,item,source=clip)=>store.lookup(source,key(item),item.pick);
function begin(store,items,warm=true){
  return store.follow(clip,items,key,()=>warm);
}
function deliver(store,item){
  const job=begin(store,[item]);
  job.frame("source",item.pick,0);
  job.finish();
}

test("review joins only the next timestamp, never a later thumbnail in the batch",async()=>{
  const a=shot(1),b=shot(5),c=shot(10);
  const calls=[];
  const cache=createReviewBuffer(async(image,pick)=>{calls.push(pick.time);return new Blob([image]);});
  const job=begin(cache,[b,a,c],false);
  assert.equal(get(cache,b),null);
  const requested=get(cache,a);
  assert.equal(get(cache,a),requested);
  job.frame("first",a.pick,1);
  assert.equal(await (await requested).text(),"first");
  job.frame("second",b.pick,0);
  assert.equal(get(cache,b),null);
  const missing=get(cache,c);
  job.finish();
  assert.equal(await missing,null);
  assert.deepEqual(calls,[1]);
});

test("warm review JPEG is scoped to file, crop, exact timestamp and decoder",async()=>{
  const a=shot(2);
  const cache=createReviewBuffer(async image=>new Blob([image]));
  deliver(cache,a);
  assert.equal((await get(cache,a)).size,6);
  assert.equal(get(cache,a,{}),null);
  for(const change of [{time:2.0001},{exact:false},{seek:2.001},{crop:{...a.pick.crop,x:1}}]){
    assert.equal(get(cache,{pick:{...a.pick,...change}}),null);
  }
  cache.clear();
  assert.equal(get(cache,a),null);
});

test("failed or cancelled thumbnail reads leave full-resolution extraction available",async()=>{
  const a=shot(1);
  const cache=createReviewBuffer(async()=>{throw Error("encoder unavailable");});
  const first=begin(cache,[a]);
  const cancelled=get(cache,a);
  cache.clear();
  assert.equal(await cancelled,null);
  first.frame("stale",a.pick,0);
  const retry=begin(cache,[a]);
  const pending=get(cache,a);
  retry.frame("retry",a.pick,0);
  assert.equal(await pending,null);
  assert.equal(get(cache,a),null);
});

test("warm crops are limited by count, compressed bytes and concurrent encodes",async()=>{
  const a=shot(0),b=shot(1),c=shot(2),large=shot(3,3840,2160);
  const cache=createReviewBuffer(async()=>({size:1}));
  deliver(cache,a);deliver(cache,b);deliver(cache,c);
  assert.equal(get(cache,c),null);
  await get(cache,a);
  deliver(cache,large);
  assert.equal(get(cache,large),null);
  const job=begin(cache,[large]);
  const clicked=get(cache,large);
  job.frame("large",large.pick,0);
  assert.equal((await clicked).size,1);
  for(let i=4;i<10;i++){const item=shot(i);deliver(cache,item);await get(cache,item);}
  assert.equal(get(cache,a),null);
  assert.ok(await get(cache,b));
  const limited=createReviewBuffer(async()=>({size:5*1024*1024}));
  deliver(limited,a);await get(limited,a);
  deliver(limited,b);await get(limited,b);
  assert.equal(get(limited,a),null);
  assert.ok(await get(limited,b));
});
