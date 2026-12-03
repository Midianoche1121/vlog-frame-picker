import test from "node:test";
import assert from "node:assert/strict";
import {boxedOverlay,focusMap,regionFocus,visibleCoverage,publishable,editorialMerit,titleBounds} from "../visual/photo-quality.mjs";
import {personCoverage} from "../visual/person-mask.mjs";

test("edge focus distinguishes sharp texture from a softened gradient and tolerates a smooth sky",()=>{
  const width=320,height=200;
  function pixels(make){
    const data=new Uint8ClampedArray(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const i=(y*width+x)*4;
      data[i]=data[i+1]=data[i+2]=make(x,y);data[i+3]=255;
    }
    return {width,height,data};
  }
  const sharp=focusMap(pixels((x,y)=>y<95?154:((x>>2)+(y>>2))%2?210:40));
  const soft=focusMap(pixels((x,y)=>130+40*Math.sin(x/16)*Math.cos(y/24)));
  assert.ok(regionFocus(sharp)>.5);
  assert.ok(regionFocus(soft)<.29);
  assert.ok(regionFocus(sharp,{x:.1,y:0,w:.7,h:.38})<.2);
});
test("a centred body alone cannot qualify a cut head, incidental passer or soft final crop",()=>{
  const asset={width:1280,height:720},head={x:.17,y:.1,w:.24,h:.48};
  assert.ok(visibleCoverage(head,{x:590,y:0,w:540,h:720},asset)<.1);
  assert.equal(visibleCoverage(head,{x:180,y:0,w:540,h:720},asset),1);
  const p={genre:"portrait",focus:.68,quality:.84,detail:10,confidence:.86,composition:1,
    subjectFit:.86,headFit:.96,portraitProof:{accepted:true,merit:.8}};
  assert.ok(editorialMerit(p)>.51);
  assert.equal(editorialMerit({...p,portraitProof:{accepted:false,incidental:true}}),null);
  assert.equal(publishable({...p,headFit:.70}),false);
  assert.equal(publishable(p,.15),false);
});

test("foreground coverage measures the final framing and clips partial mask tiles",()=>{
  const mask={width:4,height:2,values:[-3,-3,4,4,-3,-3,4,4]};
  assert.equal(personCoverage(mask,{x:0,y:0,w:1,h:1}),.5);
  assert.equal(personCoverage(mask,{x:.2,y:.1,w:.4,h:.5}).toFixed(2),"0.25");
  assert.equal(personCoverage(mask,{x:0,y:0,w:.4,h:1}),0);
  assert.equal(personCoverage(null,{x:0,y:0,w:1,h:1}),0);
});
test("a large outlined title is marked without suppressing an unobstructed scene",()=>{
  const width=160,height=90,data=new Uint8ClampedArray(width*height*4);
  assert.equal(titleBounds({width,height,data}),null);
  for(let y=34;y<46;y++)for(let x=18;x<142;x++){
    if(x%8>2)continue;
    const i=4*(y*width+x);data[i]=241;data[i+1]=166;data[i+2]=9;data[i+3]=255;
  }
  assert.ok(titleBounds({width,height,data}).w>.6);
  assert.equal(publishable({genre:"city",titleOverlay:true,focus:.99}),false);
});

test("a graphic with four hard edges over the face is excluded while a plain window stays eligible",()=>{
  const width=170,height=120,data=new Uint8ClampedArray(width*height*4);
  const frame={width,height,data},head={x:65/width,y:39/height,w:43/width,h:43/height};
  function fill(x,y,value){
    const i=4*(y*width+x);data.set([value,value,value,255],i);
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)fill(x,y,x>55&&x<117&&y>28&&y<91?218:85);
  assert.equal(boxedOverlay(frame,head),false);
  for(let y=36;y<84;y++)for(let x=63;x<110;x++)if((x-84)**2+(y-57)**2<260&&(x+y)%8<2)fill(x,y,27);
  assert.equal(boxedOverlay(frame,head),true);
  assert.equal(boxedOverlay(frame,{x:.01,y:.01,w:.04,h:.04}),false);
});
