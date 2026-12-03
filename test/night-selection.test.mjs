import assert from 'node:assert/strict';
import {nightExposure,eligibleCandidate} from '../visual/photo-quality.mjs';
import {describeSample,differentSample,repeatedSample} from '../visual/photo-segments.mjs';
function grid(paint){
 const width=120,height=80,luma=Float32Array.from({length:width*height},(_,i)=>paint(i%width,Math.floor(i/width)));
 return {width,height,luma};
}
const crop={x:0,y:0,w:120,h:80},asset={width:120,height:80};
const building=grid((x,y)=>x>23&&x<96&&y>25&&y<60?(x%8<4?45+(y%10)*14:175):4);
const light=nightExposure(building,crop,asset);assert.ok(light.readable,JSON.stringify(light));
for(const [name,pixels] of [
 ['blank',grid(()=>3)],['subtitles',grid((x,y)=>y>70&&x>10&&x<110?180:3)],
 ['corner logo',grid((x,y)=>y<9&&x>90?180:3)],['burned lights',grid((x,y)=>x>23&&x<96&&y>25&&y<60?255:3)],
 ['soft blur',grid((x,y)=>4+90*Math.exp(-((x-60)**2+(y-40)**2)/500))]
])assert.equal(nightExposure(pixels,crop,asset).readable,false,name);
const p={genre:'city',lightingVerified:true,nightExposure:light,clipped:.74,detail:3,quality:.27,focus:.4,blur:0};
assert.equal(eligibleCandidate(p),true);
assert.equal(eligibleCandidate({...p,lightingVerified:false}),false);
assert.equal(eligibleCandidate({...p,blur:.9}),false);
assert.equal(eligibleCandidate({...p,nightExposure:{...light,readable:false}}),false);
function sample(offset,gain=1){
 const width=80,height=48,data=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const v=x>offset&&x<offset+23&&y>13&&y<40?(x%5<3?165:55):4;
  const i=(y*width+x)*4;data[i]=v*gain;data[i+1]=v*.72*gain;data[i+2]=v*.4*gain;data[i+3]=255;
 }
 return describeSample({canvas:{width,height},getImageData:()=>({data})});
}
const a=sample(8),b=sample(45),dimmer=sample(8,.82);
assert.ok(a.nightSignature&&b.nightSignature);
assert.equal(differentSample(a,b),true,'distinct lit structures cannot merge merely because both have a black sky');
assert.equal(repeatedSample(a,b),false);
assert.equal(differentSample(a,dimmer),false,'small exposure variation is not a new shot');
assert.equal(repeatedSample(a,dimmer),true);
console.log('Night structure, exposure, subtitle/logo, blur and daylight-control checks passed');

import {foregroundInterruption} from '../visual/photo-pair.mjs';
const contextual={genre:'city',cropBounds:{x:0,y:0,w:1,h:1},sourceFraction:1,
 editorial:{roadObstruction:.08,viewObstruction:.12,topicLandscape:.1},
 sceneObjects:[{label:'person',score:.9,x:.15,y:.72,w:.06,h:.16},{label:'person',score:.9,x:.68,y:.72,w:.06,h:.16}]};
assert.equal(foregroundInterruption(contextual),false,'small visitors do not hide the architectural subject');
assert.equal(foregroundInterruption({...contextual,editorial:{roadObstruction:.85,viewObstruction:.85},
 sceneObjects:[{label:'person',score:.9,x:0,y:.52,w:.23,h:.48},{label:'person',score:.9,x:.76,y:.52,w:.24,h:.48}]}),true,'large intrusive foreground remains rejected');
console.log('People in context versus obstructing foreground checks passed');
