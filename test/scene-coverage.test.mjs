import test from "node:test";
import assert from "node:assert/strict";
import {placeGroups} from "../visual/photo-semantic.mjs";
import {pictureBounds} from "../visual/photo-scene-rules.mjs";
import {overviewSubject,directionalBlur} from "../visual/photo-overview.mjs";
import {photographicSubject} from "../visual/photo-pair.mjs";
import {baselineGroups} from "../visual/preference-rank.mjs";

test("an outdoor viewpoint can show mountains, but a meal indoors needs its own evidence",()=>{
  const places=["swimming_pool/outdoor","mountain_snowy","mountain","valley"];
  assert.equal(placeGroups(Float32Array.of(.35,.27,.20,.10),places).nature.label,"mountain_snowy");
  assert.equal(placeGroups([.71,.14,.08,.02],["restaurant",...places.slice(1)]).nature,null);
  assert.equal(placeGroups([.63,.37],["watering_hole","hotel_room"]).nature.evidence,"水边风景");
});

test("recognition separates a close traveller, a headless torso and an incidental pedestrian",()=>{
  const body={label:"person",score:.93,x:0,y:0,w:.85,h:1};
  const head={confidence:.97,x:.39,y:.19,w:.16,h:.29};
  const city={city:{score:.8,evidence:"城市街道"}};
  assert.equal(overviewSubject([body],[head],{}).genre,"portrait");
  assert.equal(overviewSubject([],[head],{}).genre,"other");
  assert.equal(overviewSubject([],[{...head,corroborated:true}],{}).genre,"portrait");
  assert.equal(overviewSubject([body],[{...head,y:0}],{}).genre,"other");
  assert.equal(overviewSubject([body],[],city).genre,"other");
  assert.equal(overviewSubject([{...body,x:.865,y:.38,w:.10,h:.38}],[],city).genre,"city");
  assert.equal(overviewSubject([{...body,x:.33,y:.20,w:.17,h:.53}],[],{}).genre,"portrait");
});

test("general picks use the finished crop, adapt to film coverage and reject weak or repeated moments",()=>{
  const shot=i=>({genre:"landscape",quality:.74,confidence:.81,clipped:.03,detail:12,composition:.98,
    time:i*36,chapter:"run"+i,sourceRating:3.95,
    editorial:{review:{version:"reason-aware-9",admission:.96,firstUse:.96,score:.90,threshold:.85}}});
  const picks=Array.from({length:65},(_,i)=>shot(i));
  picks[1]={...shot(1),genre:"portrait",quality:.92,composition:1.17,sourceRating:5.1,
    portraitProof:{accepted:true,stable:true,face:true,merit:.85},
    editorial:{review:{version:"reason-aware-9",admission:.99,firstUse:.99,score:.99,threshold:.85}}};
  picks[2]={...shot(2),genre:"other",sourceRating:5.9};
  picks[3]={...shot(3),quality:.30,sourceRating:5.2};
  picks[4]={...shot(4),signature:new Uint8Array(12).fill(84),sourceEditorial:{viewprint:[1,0]},sourceRating:4.38};
  picks[5]={...picks[4],time:185,chapter:"repeated",sourceRating:4.21};
  const run=sel=>baselineGroups(sel.map((_,i)=>[i]),sel,true).flat();
  const chosen=run(picks);
  assert.ok(chosen.length>12&&chosen.length<=25);
  assert.equal(chosen[0],1);
  assert.ok(chosen.includes(4));
  assert.ok(![2,3,5].some(i=>chosen.includes(i)));
  assert.deepEqual(run([{...shot(0),quality:.2}]),[]);
});

test("soft gradients need directional evidence to suppress a scenic crop",()=>{
  const asset={width:100,height:100},crop={x:0,y:0,w:100,h:100};
  const measure=fn=>directionalBlur({...asset,luma:Uint8Array.from({length:10000},(_,i)=>fn(i%100,Math.floor(i/100)))},crop,asset);
  assert.equal(measure(()=>145),0);
  assert.equal(measure((x,y)=>x+y),0);
  assert.ok(measure((x,y)=>128+70*Math.sin(y/6))>.78);
});

test("embedded travel stills retain their picture bounds despite lettering in a corner of the matte",()=>{
  const width=160,height=100,data=new Uint8ClampedArray(width*height*4);
  function paint(x,y,level){const i=(y*width+x)*4;data.set([level,level,level,255],i);}
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    paint(x,y,(x>=24&&x<136&&y>=10&&y<90||x>=137&&x<158&&y>=2&&y<=6)?155:0);
  }
  const b=pictureBounds({width,height,data});
  assert.ok(Math.abs(b.x-.15)<.01&&Math.abs(b.y-.10)<.01&&Math.abs(b.w-.7)<.01&&Math.abs(b.h-.8)<.01);
  for(let y=0;y<height;y++)for(let x=80;x<width;x++)paint(x,y,140);
  assert.deepEqual(pictureBounds({width,height,data}),{x:0,y:0,w:1,h:1});
});


test("strong source and crop landmark evidence survives a conflicting older night-scene label",()=>{
  const review={city:.9575,landscape:.5331};
  const evidence={editorial:{review,landmarkIntent:.747,topicCity:.406,topicLandscape:.823,pairKeep:.7},
    sourceEditorial:{review}};
  for(const genre of ["city","landscape"])assert.equal(photographicSubject({...evidence,genre}),"city");
  assert.equal(photographicSubject({genre:"landscape",editorial:{review:{city:.7,landscape:.9},landmarkIntent:.2},
    sourceEditorial:{review:{city:.7,landscape:.9}}}),"landscape");
});


test("genre counts cannot replace a stronger distinct scene with a weaker portrait",()=>{
  const shot=i=>({genre:"city",quality:.8,confidence:.9,clipped:.02,detail:14,
    time:i*240,chapter:"place-"+i,composition:.99,
    editorial:{review:{version:"reason-aware-9",admission:.99,firstUse:.99,score:.96,threshold:.85}}});
  const scenes=Array.from({length:26},(_,i)=>shot(i));
  const portrait={...shot(27),genre:"portrait",portraitProof:{accepted:true,stable:true,face:true,merit:.9},
    editorial:{review:{version:"reason-aware-9",admission:.99,firstUse:.99,score:.92,threshold:.85}}};
  const picks=[...scenes,portrait],groups=picks.map((_,i)=>[i]);
  const selected=baselineGroups(groups,picks,true).flat();
  assert.equal(selected.length,25);
  assert.ok(!selected.includes(26));
  portrait.editorial.review.score=.99;
  assert.ok(baselineGroups(groups,picks,true).flat().includes(26));
});

test("an eligible meal can join similarly rated scenes without a food quota or weaker admission gate",()=>{
 const photo=(i,genre,score)=>({genre,quality:.8,confidence:.9,clipped:.02,detail:14,
  time:i*240,chapter:"place-"+i,foodFit:1,foodFill:.5,
  editorial:{review:{version:"reason-aware-9",admission:.97,firstUse:.97,score,threshold:.85}}});
 const scenes=Array.from({length:26},(_,i)=>photo(i,"city",.975));
 const meal=photo(27,"food",.9433),picks=[...scenes,meal];
 const run=()=>baselineGroups(picks.map((_,i)=>[i]),picks,true).flat();
 assert.ok(run().includes(26));
 meal.editorial.review.firstUse=.84;
 assert.ok(!run().includes(26));
 meal.editorial.review.firstUse=.97;meal.editorial.review.score=.80;
 assert.ok(!run().includes(26));
});

test("rarity alone does not promote a portrait with poorly assessed framing",()=>{
 const scene=i=>({genre:"city",quality:.8,confidence:.9,clipped:.02,detail:14,
  time:i*240,chapter:"place-"+i,
  editorial:{review:{version:"reason-aware-9",admission:.97,firstUse:.97,score:.95,threshold:.85}}});
 const portrait={...scene(27),genre:"portrait",portraitProof:{accepted:true,stable:true,face:true,merit:.8},
  editorial:{portraitCrop:.1,review:{version:"reason-aware-9",admission:.97,firstUse:.97,score:.93,threshold:.85}}};
 const picks=[...Array.from({length:26},(_,i)=>scene(i)),portrait];
 const run=()=>baselineGroups(picks.map((_,i)=>[i]),picks,true).flat();
 assert.ok(!run().includes(26));
 portrait.editorial.portraitCrop=.9;
 assert.ok(run().includes(26));
});

const observedBuiltScenes=[{"genre":"landscape","portraitProof":null,"editorial":{"review":{"landscape":0.08799980580806732,"city":0.26130399107933044,"portrait":0.010292097926139832,"semantics":{"landscape":0.04307124838036398,"architecture":0.10183972867984128,"monument":0.051879442879398496,"sculpture":0.02761005462525761,"artifact":0.01365546829362497,"livingPerson":0.06158291798146427,"humanScene":0.07562844104785638,"food":0.022088114270277563,"animal":0.03900309952959013,"plant":-0.0066260902570446315,"ordinaryObject":0.04499367251999788,"museumDisplay":0.022813036335488743,"historicEnvironment":0.05622478187266725,"competingTourists":0.09731735334464194,"incidentalVisitors":0.08639640920599292}},"landmarkIntent":0.4807413008568476,"topicLandscape":0.23403258949231318,"topicCity":0.8071928968515562,"topicPortrait":0.03289104528166138},"sourceEditorial":{"review":{"landscape":0.11254080384969711,"city":0.22521165013313293,"portrait":0.022437063977122307,"semantics":{"landscape":0.04952791049673704,"architecture":0.09315499384804699,"monument":0.03868415303165611,"sculpture":0.016304414239612663,"artifact":0.021288037239257682,"livingPerson":0.05344174994524003,"humanScene":0.06870923786714672,"food":0.010264888144194514,"animal":0.03918591969377859,"plant":-0.012494424727948285,"ordinaryObject":0.03994535125341891,"museumDisplay":0.020151957651458764,"historicEnvironment":0.05039670265802697,"competingTourists":0.08468009634284072,"incidentalVisitors":0.07803109797928456}},"landmarkIntent":0.5153377737409786,"topicLandscape":0.29116768189604475,"topicCity":0.6811976400603028,"topicPortrait":0.05692593262681059}},{"genre":"portrait","portraitProof":{"accepted":true,"merit":0.61,"environmental":false,"head":null,"face":false,"peers":0,"stable":true,"closed":false,"damaged":false,"incidental":false,"reason":"相邻画面中的人物稳定"},"editorial":{"review":{"landscape":0.004698720294982195,"city":0.5939431190490723,"portrait":0.022792033851146698,"semantics":{"landscape":0.028937724278856682,"architecture":0.07240254838912641,"monument":0.06578900827505255,"sculpture":0.03290846590925468,"artifact":0.02685821784731078,"livingPerson":0.048136814243504585,"humanScene":0.06190515483802607,"food":0.022811435229228814,"animal":0.03194998890821364,"plant":0.008266486447058297,"ordinaryObject":0.03810445933366999,"museumDisplay":0.04739191286525479,"historicEnvironment":0.07527322252130994,"competingTourists":0.10602583526822998,"incidentalVisitors":0.10580977131762599}},"landmarkIntent":0.6958416681799918,"topicLandscape":0.05970591023151005,"topicCity":0.8846689551251858,"topicPortrait":0.08751603310975532},"sourceEditorial":{"review":{"landscape":0.004698720294982195,"city":0.5939431190490723,"portrait":0.022792033851146698,"semantics":{"landscape":0.028937724278856682,"architecture":0.07240254838912641,"monument":0.06578900827505255,"sculpture":0.03290846590925468,"artifact":0.02685821784731078,"livingPerson":0.048136814243504585,"humanScene":0.06190515483802607,"food":0.022811435229228814,"animal":0.03194998890821364,"plant":0.008266486447058297,"ordinaryObject":0.03810445933366999,"museumDisplay":0.04739191286525479,"historicEnvironment":0.07527322252130994,"competingTourists":0.10602583526822998,"incidentalVisitors":0.10580977131762599}},"landmarkIntent":0.6958416681799918,"topicLandscape":0.05970591023151005,"topicCity":0.8846689551251858,"topicPortrait":0.08751603310975532}}];
test("built passages and landmark visitors use the scene subject while deliberate portraits remain",()=>{
  for(const p of observedBuiltScenes)assert.equal(photographicSubject(p),"city");
  const visitor=observedBuiltScenes[1];
  for(const proof of [{face:true},{environmental:true}])assert.equal(photographicSubject({...visitor,portraitProof:proof}),"portrait");
});
