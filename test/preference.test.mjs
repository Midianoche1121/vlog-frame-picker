import test from "node:test";
import assert from "node:assert/strict";
import {caminoPairs,filmPairs,cropId,filmId,filmChoices,keptInScope} from "../visual/preference-decks.mjs";
import {trainPreference,scoreCrop,packFeatures,personalizedGroups,baselineGroups,featureVersion,preferenceSummary} from "../visual/preference-rank.mjs";
import {consistentPerson} from "../visual/preference-photos.mjs";
import {overviewAlbum} from "../visual/photo-overview.mjs";

function feature(channel,key){
  const activation=new Float32Array(1024);activation[channel]=3;activation[4]=.5;
  return {...packFeatures(activation,4.5),key};
}
const a=feature(2,"a"),b=feature(3,"b");
const vote=(answer,id="filmA")=>({film:id,answer,version:featureVersion,a,b});
test("actual choices, ties and absolute rejection have different training effects",()=>{
  assert.equal(trainPreference([]),null);
  assert.equal(trainPreference([vote("tie"),vote("neither")]),null);
  for(const answer of ["a","b"]){
    const model=trainPreference([vote(answer),vote("tie")]);
    const left=scoreCrop(model,a,"unseen","left"),right=scoreCrop(model,b,"unseen","right");
    assert.equal(model.count,1);
    assert.equal(left.score>right.score,answer==="a");
    assert.ok(left.eligible&&right.eligible);
  }
  const model=trainPreference([vote("a"),{...vote("neither"),a:feature(8,"rejected-a"),b:feature(9,"rejected-b")}]);
  assert.equal(scoreCrop(model,a,"filmA","rejected-a").eligible,false);
  assert.equal(scoreCrop(model,a,"another film","rejected-a").eligible,true);
});
test("both source editions reconstruct the same 30 unique comparisons as in-bounds 3:4 photos",()=>{
  for(const [width,height] of [[1280,720],[1920,1080]]){
    const deck=caminoPairs({width,height});
    assert.equal(new Set(deck.map(p=>p.id)).size,30);
    assert.equal(new Set(deck.map(({a,b})=>[cropId(a),cropId(b)].sort().join("~"))).size,30);
    for(const pair of deck)for(const {crop:c,time} of [pair.a,pair.b]){
      assert.equal(c.w*4,c.h*3);assert.ok(c.x>=0&&c.y>=0&&c.x+c.w<=width&&c.y+c.h<=height&&time<3001);
    }
  }
  assert.equal(filmId({key:"renamed",sample:{id:"camino"}}),"camino");
});

test("a single photo opinion trains an unseen film with no completed comparison pairs",()=>{
  const base={film:"training-film",version:featureVersion,kind:"photo",photo:a};
  const positive=trainPreference([{...base,answer:"more"}]),negative=trainPreference([{...base,answer:"less"}]);
  assert.deepEqual([positive.count,positive.feedbackCount,preferenceSummary(positive)],[0,1,"1 次照片反馈"]);
  for(const [profile,higher,lower] of [[positive,a,b],[negative,b,a]]){
    assert.ok(scoreCrop(profile,higher,"fresh-film","unseen-1").score>scoreCrop(profile,lower,"fresh-film","unseen-2").score);
  }
  assert.equal(trainPreference([{...base,answer:"clear"}]),null);
  assert.equal(preferenceSummary(trainPreference([vote("a"),{...base,answer:"more"}])),"1 组盲选和1 次照片反馈");
});

test("a liked square stays in its source album, and judged photos never become new discoveries",()=>{
  const crop={x:120,y:20,w:150,h:150},photo={...a,time:4,crop,genre:"food",ratioKey:"square",width:1280,height:720};
  const asset={width:1280,height:720,key:"clip",parts:[]},row={film:"clip",kind:"photo",answer:"more",photo};
  const likes=filmChoices(asset,[row]);
  assert.equal(likes.kept[0].ratioKey,"square");assert.ok(likes.seen.has(cropId(photo)));
  assert.deepEqual(keptInScope(likes.kept,"portrait","auto"),[]);
  assert.equal(keptInScope(likes.kept,"square","auto").length,1);
  assert.deepEqual(filmChoices({...asset,key:"new-film"},[row]).kept,[]);
  const rejected=filmChoices(asset,[{...row,answer:"less"}]);
  assert.equal(rejected.kept.length,0);assert.ok(rejected.seen.has(cropId(photo)));
  assert.equal(filmChoices(asset,[{...row,answer:"clear"}]).seen.size,0);
});
test("blind pairs require two distinct qualified moments and use the selected output ratio",()=>{
  const asset={parts:Array.from({length:15},(_,i)=>({chapter:"shot-"+i,start:i*3,overview:[0,.7].map((dt,j)=>{
    const signature=j?[30,50,150,220,110,80]:[200,240,100,70,40,240];
    const common={merit:.84,score:.92,detail:14,clipped:.03,focus:.74,signature};
    return {time:i*3+dt,genre:"city",rating:4.8,quality:.82,confidence:.91,ratios:{
      portrait:{...common,crop:{x:120,y:0,w:540,h:720}},
      square:{...common,crop:{x:50,y:0,w:720,h:720}}
    }};
  })}))};
  const ratio={key:"square"},deck=filmPairs(asset,ratio);
  assert.equal(deck.length,15);
  assert.deepEqual(deck,filmPairs(asset,ratio));
  assert.equal(new Set(deck.map(p=>p.id)).size,deck.length);
  assert.ok(deck.every(p=>p.a.time!==p.b.time&&p.b.time<44&&p.a.ratioKey==="square"&&p.b.crop.w===p.b.crop.h));
  const only=asset.parts[0].overview[0];
  const single={parts:[{overview:[only]}]};
  assert.deepEqual(filmPairs(single),[]);
  for(const other of [{...only,time:7},{...only,time:7,genre:"other"},
    {...only,time:7,ratios:{portrait:{...only.ratios.portrait,focus:.05}}}]){
    assert.deepEqual(filmPairs({parts:[{overview:[only,other]}]}),[]);
  }
  assert.deepEqual(filmPairs(asset,ratio,"portrait"),[]);
});

test("legacy votes restore the chosen crop before indexing, including two framings at one time",()=>{
  const asset={sample:{id:"camino"},width:1280,height:720,parts:[]};
  const deck=caminoPairs(asset),byId=new Map(deck.map(p=>[p.id,p]));
  const old=(id,answer)=>{const pair=byId.get(id);
    const data=p=>({time:p.time,crop:p.crop,key:cropId(p),rating:4.25});
    return {film:"camino",pair:id,answer,a:data(pair.a),b:data(pair.b)};
  };
  const rows=[old("bridge~bridgeClose","b"),old("passer~bridge","b"),old("breakfast~cup","a"),
    old("cup~plate","neither"),old("forest~forestSide","tie"),old("knife~table","b")];
  const photos=filmChoices(asset,rows);
  assert.deepEqual(photos.kept.map(cropId),[byId.get("breakfast~cup").a,byId.get("knife~table").b,
    byId.get("bridge~bridgeClose").a,byId.get("bridge~bridgeClose").b].map(cropId));
  assert.ok(photos.seen.has(cropId(byId.get("cup~plate").b)));
  assert.ok(!photos.seen.has(cropId(byId.get("forest~forestSide").a)));
  assert.deepEqual(filmChoices({key:"different",parts:[]},rows).kept,[]);
  const large={...asset,width:1920,height:1080},scaled=filmChoices(large,rows).kept;
  assert.deepEqual(scaled.map(p=>p.time),photos.kept.map(p=>p.time));
  assert.deepEqual(scaled.at(-1).crop,caminoPairs(large)[1].b.crop);
  assert.equal(keptInScope(photos.kept,"square","auto").length,0);
  assert.equal(keptInScope(photos.kept,"portrait","food",{start:2235,end:2241.6}).length,1);
  assert.equal(keptInScope(photos.kept,"portrait","portrait").length,2);
  const changed=rows.map(r=>r.pair==="bridge~bridgeClose"?{...r,answer:"tie"}:r);
  assert.ok(!filmChoices(asset,changed).kept.some(p=>cropId(p)===cropId(byId.get("bridge~bridgeClose").b)));
});

test("multiple votes for the same photo produce one keep, with no twelve-photo limit",()=>{
  const asset={sample:{id:"camino"},parts:[],width:1280,height:720},deck=caminoPairs(asset);
  const rows=deck.map(d=>({film:"camino",pair:d.id,answer:"a",a:d.a,b:d.b}));
  const expected=new Set(deck.map(d=>cropId(d.a)));
  const kept=filmChoices(asset,rows).kept;
  assert.ok(expected.size>12);assert.equal(kept.length,expected.size);
  assert.deepEqual(new Set(kept.map(cropId)),expected);
});

test("generic saved picks survive missing or changed indexes; old picks recover the frame seek from their source",()=>{
  const part={start:3,end:7,name:"餐桌",chapter:"lunch",overview:[
    {time:5.2,seek:5.222,exact:true,genre:"food",ratios:{portrait:{crop:{x:9,y:0,w:30,h:40},merit:1}}}]};
  const asset={key:"other-film",parts:[part]},crop={x:13,y:4,w:24,h:32};
  const row={film:asset.key,pair:"old-original~old-alt",answer:"b",b:{time:5.2,crop},a:{time:4.1,crop}};
  const recovered=filmChoices(asset,[row]).kept[0];
  assert.deepEqual(recovered.crop,crop);
  assert.deepEqual([recovered.seek,recovered.exact,recovered.genre,recovered.chapter],[5.222,true,"food","lunch"]);
  const modern={...row,b:{...row.b,genre:"food",exact:true,seek:5.222}};
  const withoutIndex=filmChoices({...asset,parts:[]},[modern]).kept[0];
  assert.deepEqual([withoutIndex.seek,withoutIndex.exact,withoutIndex.genre],[5.222,true,"food"]);
  assert.equal(filmChoices(asset,[{...row,answer:"neither"}]).kept.length,0);
});

const qualifiedPhoto = () => ({
  quality:.90,confidence:.92,focus:.85,detail:12,composition:1,bodyFit:1,headFit:1,
  portraitProof:{accepted:true,stable:true,face:true,merit:.82},
  editorial:{review:{version:"reason-aware-9",admission:.97,firstUse:.97,rank:.9,score:.95,threshold:.85}}
});

test("a preferred nearby moment can win before the personal album removes repetition",()=>{
  const crop={x:0,y:0,w:30,h:40};
  const asset={parts:[{chapter:"bridge",overview:[1,2].map((time,i)=>({time,seek:time,genre:"portrait",...qualifiedPhoto(),
    ratios:{portrait:{...qualifiedPhoto(),crop,merit:1-i*.1}}}))}]},ratio={key:"portrait"};
  assert.deepEqual(overviewAlbum(asset,ratio,"auto").map(p=>p.time),[1]);
  const pool=overviewAlbum(asset,ratio,"auto",{includeNearby:true});
  const features=new Map([[cropId(pool[0]),b],[cropId(pool[1]),a]]);
  const groups=personalizedGroups([[0],[1]],pool,features,trainPreference([vote("a")]),"another",true);
  assert.equal(groups.length,1);assert.equal(pool[groups[0][0]].time,2);
  assert.equal(overviewAlbum(asset,ratio,"food",{includeNearby:true}).length,0);
});
test("the learned recommendation may choose a different framing and outrank earlier scenes",()=>{
  const crop=(x)=>({x,y:0,w:30,h:40});
  const picks=[{time:5,crop:crop(0),genre:"city",chapter:"first",sourceRating:4.6},{time:25,crop:crop(0),genre:"portrait",chapter:"last",sourceRating:4.3},{time:25,crop:crop(3),genre:"portrait",chapter:"last",sameMoment:true}].map(p=>({...qualifiedPhoto(),...p}));
  const features=new Map(picks.map((p,i)=>[cropId(p),i===2?a:b]));
  const groups=[[0],[1,2]];
  assert.deepEqual(baselineGroups(groups,picks,true),[[0],[1]]);
  assert.deepEqual(personalizedGroups(groups,picks,features,trainPreference([vote("a")]),"holdout",true)[0],[2,1]);
});
test("a cut or a person walking away from the crop gives no continuity evidence",()=>{
  const b={x:.4,y:.4,w:.3,h:.5,color:[30,80,120]},center={hist:[.4,.6],boxes:[b]};
  assert.ok(consistentPerson(center,center,b));
  assert.equal(consistentPerson(center,{hist:[1,0],boxes:[b]},b),false);
  assert.equal(consistentPerson(center,{hist:center.hist,boxes:[{...b,x:.92}]},b),false);
  assert.equal(consistentPerson(center,{hist:center.hist,boxes:[{...b,color:[220,10,20]}]},b),false);
  assert.equal(consistentPerson(center,{hist:center.hist,boxes:[b,{...b,x:.405}]},b),false);
  assert.equal(consistentPerson(center,{hist:center.hist,boxes:[]},b),false);
});

test("all distinct eligible personal recommendations remain accessible beyond the first twelve",()=>{
  const picks=Array.from({length:26},(_,i)=>({time:i*21,crop:{x:12,y:8,w:540,h:720},chapter:"scene-"+i,
    genre:"landscape",quality:.84,composition:1,confidence:.82,focus:.7,detail:12}));
  const groups=picks.map((_,i)=>[i]),features=new Map(picks.map(p=>[cropId(p),{...a,focus:.8}]));
  features.get(cropId(picks[0])).focus=.11;
  assert.equal(personalizedGroups(groups,picks,features,trainPreference([vote("a")]),"new-film",true).length,25);
});
