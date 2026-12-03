import test from "node:test";
import assert from "node:assert/strict";
import {shotSubjects,anchoredSubjects,scenicEligible} from "../visual/photo-subject.mjs";
import {describePeople} from "../visual/photo-composition.mjs";
import {foodSubject,foodCrop,inspectPixels} from "../visual/photo-rank.mjs";
import {assessCrops,qualifiesForAlbum} from "../visual/photo-aesthetic.mjs";

function person(x=.38,extras={}){
  return {x,y:.16,w:.24,h:.67,color:Array(18).fill(60),face:true,facePoint:[x+.12,.24],...extras};
}
function sequence(people){
  return Array.from({length:8},(_,i)=>({time:i*.4,subjects:people(i)}));
}

test("dining props alone do not establish food, and the finished crop retains the dish",()=>{
  const cup={x:.24,y:.50,w:.12,h:.24,label:"cup",score:.88};
  const fork={...cup,label:"fork"},table={...cup,label:"dining table",w:.75,h:.55};
  assert.equal(foodSubject([cup,fork,table]),null);
  const bread={x:.46,y:.57,w:.22,h:.23,label:"sandwich",score:.75};
  const subject=foodSubject([cup,bread,table]);assert.equal(subject.dish,bread);assert.equal(subject.companion,cup);
  const grid=inspectPixels({width:64,height:36,data:new Uint8ClampedArray(64*36*4).fill(125)});
  const crop=foodCrop(grid,{width:1920,height:1080},{w:3,h:4},subject);
  assert.equal(crop.genre,"food");assert.ok(crop.foodFit>=.945);
  assert.equal(4*crop.crop.w,3*crop.crop.h);
  assert.equal(qualifiesForAlbum({...crop,detail:0},6,{}),false);
});
test("a travelling companion keeps priority over much smaller background pedestrians",()=>{
  const frames=sequence(i=>[person(.37+.002*i),person(.12,{w:.03,h:.10})]);
  assert.equal(shotSubjects(frames).size,8);
});
test("densifying one incidental sighting cannot create a portrait",()=>{
  const frames=sequence(i=>i===3?[person()]:[]);
  const fine=Array.from({length:6},(_,i)=>({time:1.22+i*.02,fine:true,subjects:[person()]}));
  assert.equal(shotSubjects([...frames,...fine]).size,0);
});
test("a group needs simultaneous distinct faces, and is retained as a group",()=>{
  const frames=sequence(()=>[person(.24),person(.52)]);
  assert.ok([...shotSubjects(frames).values()].every(x=>x.kind==="group" && x.persons.length===2));
  assert.equal(shotSubjects(frames).size,8);
  const overlap=sequence(()=>[person(.24),person(.52,{facePoint:[.36,.24]})]);
  assert.equal(shotSubjects(overlap).size,0);
});
test("successive people passing through the same position are not one persistent subject",()=>{
  const frames=sequence(i=>[person(.38,{color:Array(18).fill(i*50%250)})]);
  assert.equal(shotSubjects(frames).size,0);
});

test("a solo turn can change jacket colour within a steady shot",()=>{
  const frames=sequence(i=>[person(.38,{face:false,color:Array(18).fill(i<4?45:170)})]);
  frames.forEach(f=>f.view=new Uint8Array(360).fill(70));
  assert.equal(shotSubjects(frames).size,8);
  frames.slice(4).forEach(f=>f.view.fill(190));
  assert.equal(shotSubjects(frames).size,0);
});

test("nearby exposures compete, while another pose and a wider crop remain optional",async()=>{
  const first={genre:"portrait",scene:1,time:0,subjectKind:"held",crop:{h:800}};
  const near={...first,time:.2,otherFraming:{...first,time:.2,crop:{h:1050}}};
  first.nearby=[near];
  const second={...first,time:2,nearby:[]},cache=new Map();
  for(const [pick,merit] of [[first,4.4],[near,4.8],[near.otherFraming,4.6],[second,4.5]])
    cache.set(pick,{pick,merit,blob:null});
  const rows=await assessCrops({},[first,second],new AbortController().signal,()=>{},cache);
  assert.deepEqual(rows.map(r=>r.pick.time),[.2,2,.2]);
  assert.equal(rows[1].pick.poseOption,true);
  assert.equal(rows[2].pick.framing,"环境更宽");
  assert.equal(rows[2].pick.sameMoment,true);
});
test("a companion in profile can accompany a consistently measured face",()=>{
  const frames=sequence(()=>[person(.24),person(.52,{face:false,facePoint:null})]);
  const kept=shotSubjects(frames);
  assert.equal(kept.size,8);assert.equal(kept.get(frames[0]).kind,"pair");
});
test("marking the smaller travel companion retains that person, with no substitution when they disappear",()=>{
  const frames=sequence(i=>i<5?[person(.57,{w:.13,h:.32}),person(.18)]:[person(.18)]);
  const kept=anchoredSubjects(frames,{x:.63,y:.23,time:.8});
  assert.equal(kept.size,5);
  for(const [f,p] of kept){assert.strictEqual(p.primary,f.subjects[0]);assert.equal(p.kind,"anchored");}
  assert.equal(anchoredSubjects(frames,{x:.02,y:.02,time:.8}).size,0);
});
test("a single face shared by two overlapping detections is assigned once",()=>{
  const w=96,h=60,grid=inspectPixels({width:w,height:h,data:new Uint8ClampedArray(w*h*4).fill(145)});
  const bodies=[person(.39),person(.43)];
  const subjects=describePeople(grid,bodies,[{x:.47,y:.22,w:.12,h:.13,confidence:.85}]);
  assert.equal(subjects.filter(s=>s.head.measured).length,1);
});
test("busy close crowds cannot fall back to an attractive landscape crop in mixed mode",()=>{
  assert.equal(scenicEligible({subjects:[person()]},{rules:["axis"]}),false);
  assert.equal(scenicEligible({subjects:[]},{rules:[]}),true);
});

test("a foreground profile, a sustained back, and a tabletop insert cannot become scenery",()=>{
  const scenic={rules:["axis"],lineY:.33,figureFit:1};
  assert.equal(scenicEligible({subjects:[person(.55,{face:false,w:.12,h:.60})]},scenic),false);
  assert.equal(scenicEligible({subjects:[person(.02,{w:.53,h:.96})]},scenic),false);
  assert.equal(scenicEligible({subjects:[],stillLife:true},scenic),false);
  assert.equal(scenicEligible({subjects:[person(.77,{w:.02,h:.08,face:false})]},scenic),true);
});

test("a flat fog crop or clipped foreground animal can be dropped even with a high aesthetic prediction",()=>{
  const scene={genre:"landscape"},weak={quiet:.5,chroma:18,coreTexture:.10};
  const silhouette={...weak,coreTexture:.6};
  assert.equal(qualifiesForAlbum(scene,5.6,weak),false);
  assert.equal(qualifiesForAlbum({...scene,clippedAnimal:true},5.6,silhouette),false);
  assert.equal(qualifiesForAlbum(scene,5.6,silhouette),true);
});

test("a persistent unmeasured pose may qualify where an isolated uncertain pose does not",()=>{
  const pick={genre:"portrait",headFit:1,hasFace:false};
  assert.equal(qualifiesForAlbum(pick,4.4,{}),false);
  assert.equal(qualifiesForAlbum({...pick,subjectKind:"held"},4.4,{}),true);
  assert.equal(qualifiesForAlbum({...pick,headFit:.7},7,{}),false);
});
