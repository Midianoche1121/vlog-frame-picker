import test from "node:test";
import assert from "node:assert/strict";
import {firstUseQualified} from "../visual/selection-policy.mjs";
import {publishable} from "../visual/photo-quality.mjs";
import {semanticGenre,isolatedMuseumDisplay} from "../visual/subject-semantics.mjs";
import {feedbackScorer} from "../visual/selection-feedback.mjs";
import {readFileSync} from "node:fs";
import {overviewAlbum} from "../visual/photo-overview.mjs";
import {photoRatios} from "../visual/photo-destinations.mjs";
import {editorialMerit} from "../visual/photo-quality.mjs";
import {photographicSubject} from "../visual/photo-pair.mjs";

const review={version:"reason-aware-9",admission:.97,firstUse:.98,score:.96,threshold:.85};
test("a different crop cannot clear explicit source obstruction, while candidates remain inspectable",()=>{
 const p={genre:"city",quality:.85,confidence:.9,clipped:.01,detail:20,focus:1,sourceFraction:.56,
  editorial:{review},sourceEditorial:{review:{...review,peopleObstructionEvidence:.99}}};
 assert.equal(publishable(p),true);
 assert.equal(firstUseQualified(p,.96),false);
 assert.equal(firstUseQualified({...p,sourceEditorial:{review:{...review,peopleObstructionEvidence:0}}},.96),true);
 // A new category label alone cannot repair the same source-view obstruction.
 for(const genre of ["food","portrait"]){
  assert.equal(firstUseQualified({...p,genre},.96),false);
  assert.equal(firstUseQualified({...p,genre,sourceEditorial:{review:{...review,peopleObstructionEvidence:0}}},.96),true);
 }
});

test("a qualified food photo is not rejected by the differently scaled ranking score",()=>{
 const p={genre:"food",quality:.85,confidence:.9,clipped:.01,detail:20,focus:1,
  editorial:{review:{...review,admission:.936829,firstUse:.937335,score:.841199}}};
 assert.equal(publishable(p),true);
 assert.equal(firstUseQualified(p,editorialMerit(p)),true);
 for(const key of ["admission","firstUse"]){
  const weak={...p,editorial:{review:{...p.editorial.review,[key]:.84,score:.99}}};
  assert.equal(firstUseQualified(weak,.99),false);
 }
 assert.equal(firstUseQualified(p,null),false);
});

test("format selection retains a measured qualified view ahead of a wider ineligible crop",()=>{
 const asset=JSON.parse(readFileSync(new URL("./fixtures/qualified-format.json",import.meta.url),"utf8"));
 const picks=overviewAlbum(asset,photoRatios[0],"auto",{formats:photoRatios});
 assert.equal(picks.length,1);
 assert.equal(picks[0].framingRatioKey,asset.expectedFormat);
 assert.equal(firstUseQualified(picks[0],editorialMerit(picks[0])),true);
 // Manual inspection still has access to the other framing.
 const wide=overviewAlbum(asset,{key:"wide"},"auto");
 assert.equal(wide.length,1);
 assert.equal(firstUseQualified(wide[0],editorialMerit(wide[0])),false);
});

test("museum objects cannot bypass exclusion through a stale city category; historic context remains",()=>{
 const s={landscape:.005,architecture:.052,monument:.049,sculpture:.10,artifact:.063,livingPerson:.029,
  humanScene:.023,food:.013,animal:.016,plant:-.01,ordinaryObject:.049,museumDisplay:.118,historicEnvironment:.046};
 const pick=sem=>({genre:"city",editorial:{review:{semantics:sem}},sourceEditorial:{review:{semantics:sem}}});
 assert.equal(isolatedMuseumDisplay(pick(s)),true);
 assert.equal(semanticGenre(s,"city"),"detail");
 const grotto={...s,monument:.16,museumDisplay:.03,historicEnvironment:.13};
 assert.equal(isolatedMuseumDisplay(pick(grotto)),false);
 assert.equal(semanticGenre(grotto,"city"),"city");
});

test("a detected face on a statue does not make a monument photograph a portrait",()=>{
 const p=JSON.parse(readFileSync(new URL("./fixtures/statue-face.json",import.meta.url),"utf8"));
 assert.equal(p.portraitProof.face,true);
 assert.equal(photographicSubject(p),"city");
 // Conflicting whole-frame person evidence must not be overruled by a monument in the crop.
 const person=structuredClone(p);
 person.sourceEditorial.review.semantics.livingPerson=.20;
 assert.equal(photographicSubject(person),"portrait");
});

test("stationary visitors do not change the subject of a landmark; deliberate portraits remain",()=>{
 const p=JSON.parse(readFileSync(new URL("./fixtures/landmark-visitor.json",import.meta.url),"utf8"));
 assert.equal(photographicSubject(p),"city");
 for(const proof of [{face:true},{environmental:true}]){
  assert.equal(photographicSubject({...p,genre:"portrait",portraitProof:{...p.portraitProof,...proof}}),"portrait");
 }
 const statue=JSON.parse(readFileSync(new URL("./fixtures/rider-statue.json",import.meta.url),"utf8"));
 assert.equal(photographicSubject(statue),"city");
 // The animal detector starts this bronze horse in the generic detail category.
 assert.equal(photographicSubject({...statue,genre:"detail"}),"city");
});

test("body stability alone cannot override agreement that a portrait subject is unconfirmed",()=>{
 const p=JSON.parse(readFileSync(new URL("./fixtures/unconfirmed-figure.json",import.meta.url),"utf8"));
 assert.equal(p.portraitProof.accepted,true);
 assert.equal(p.portraitProof.environmental,true);
 assert.equal(photographicSubject(p),"other");
 const supported=structuredClone(p);supported.editorial.review.documentary=.7;
 assert.notEqual(photographicSubject(supported),"other");
 const architecture=JSON.parse(readFileSync(new URL("./fixtures/accepted-architecture.json",import.meta.url),"utf8"));
 assert.equal(photographicSubject(architecture),"city");
});

test("optional obstruction evidence is bounded and absent without visual support",()=>{
 const x=new Int16Array(1792);x[0]=32767;
 const model={anchorCount:1,width:1792,encoding:"row-scaled-int16-le",radius:.9,power:2,scales:[1/32767],
  packed:Buffer.from(x.buffer).toString("base64"),heads:{admission:[-5],first_use:[-5],people_obstruction:[1]}};
 const run=feedbackScorer(model),a=new Float32Array(1792);a[0]=1;
 assert.equal(run(a).peopleObstructionEvidence,1);
 assert.equal(run(new Float32Array(1792)).peopleObstructionEvidence,0);
 const old=structuredClone(model);delete old.heads.people_obstruction;
 assert.equal(feedbackScorer(old)(a).peopleObstructionEvidence,0);
 assert.throws(()=>feedbackScorer({...model,heads:{...model.heads,people_obstruction:[]}}),/不完整/);
});
