import {test} from "node:test";
import assert from "node:assert/strict";
import {adjacentPrint,albumLines} from "../visual/album-lines.mjs";
import {photoRatios} from "../visual/photo-destinations.mjs";

const formats=photoRatios.map(({w,h})=>w/h);

test("mixed crops fill each complete line without reordering or cutting an edge",()=>{
  const input=Object.freeze([16/9,3/4,4/3,1,4/3,1,3/4,16/9]);
  const lines=albumLines(input,982.25,16);
  assert.deepEqual(lines.map(r=>[r.start,r.end]),[[0,4],[4,8]]);
  assert.equal(lines[0].height,lines[1].height);
  for(const line of lines){
    const widths=input.slice(line.start,line.end).map(r=>r*line.height);
    const span=widths.reduce((s,w)=>s+w)+16*(widths.length-1);
    assert.ok(span<=982.25&&span>981.25);
  }
});

test("one or two photos stay left at a normal size and completed lines never jump on append",()=>{
  assert.deepEqual(albumLines([],980,16),[]);
  assert.deepEqual(albumLines([1],0,16),[]);
  assert.equal(albumLines([3/4],980,16)[0].height,albumLines([3/4,1],980,16)[0].height);
  const photos=Array.from({length:130},(_,i)=>formats[(i*i+3*i+2)%formats.length]);
  let previous=[];
  for(let i=1;i<=photos.length;i++){
    const current=albumLines(photos.slice(0,i),972,17);
    assert.deepEqual(current.slice(0,previous.length),previous);
    previous=current.filter(line=>line.full);
  }
});

test("an incomplete last line keeps the same scale as the settled line above",()=>{
  const lines=albumLines([3/4,16/9,3/4,3/4,4/3,16/9],995,17);
  assert.deepEqual(lines.map(r=>[r.start,r.end,r.full]),[[0,4,true],[4,6,false]]);
  assert.equal(lines[0].height,lines[1].height);
});

test("five aspect ratios, narrow panes, fractional widths and long albums fit without overflow",()=>{
  for(const width of [286,481,603.375,733,876.5,980,1024,1296]){
    const gap=Math.min(18,Math.max(12,Math.round(width*.017)));
    for(const a of formats)for(const b of formats){
      const ratios=Array.from({length:347},(_,i)=>i%2?a:b);
      let seen=0;
      for(const line of albumLines(ratios,width,gap)){
        assert.equal(line.start,seen);
        assert.ok(line.height>0&&line.height<=270);
        assert.ok(line.full||line.end===ratios.length);
        const items=ratios.slice(line.start,line.end);
        const pixels=items.reduce((total,r)=>total+r*line.height,0)+gap*(items.length-1);
        assert.ok(pixels<=width&&(!line.full||pixels>=width-1));
        seen=line.end;
      }
      assert.equal(seen,ratios.length);
    }
  }
});

test("vertical key movement picks the nearest center in the next or previous line",()=>{
  const nodes=[[0,0,340],[0,360,160],[200,0,140],[200,160,170],[200,350,170],[400,0,220]]
    .map(([offsetTop,offsetLeft,offsetWidth])=>({offsetTop,offsetLeft,offsetWidth}));
  nodes.forEach((node,i)=>{node.previousElementSibling=nodes[i-1];node.nextElementSibling=nodes[i+1];});
  assert.equal(adjacentPrint(nodes[1],1),nodes[4]);
  assert.equal(adjacentPrint(nodes[4],-1),nodes[1]);
  assert.equal(adjacentPrint(nodes[4],1),nodes[5]);
  assert.equal(adjacentPrint(nodes[0],-1),null);
  assert.equal(adjacentPrint(nodes[5],1),null);
});
