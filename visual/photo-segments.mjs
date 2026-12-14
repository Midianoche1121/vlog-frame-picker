import {acquireVideo,seekVideo} from "./video-io.mjs";
import {openIndexedReader,openWorkerReader,posterEdge,sampleInterval,sampleTimes} from "./segment-index-reader.mjs";
import {yieldProcessing} from "./scan-scheduling.mjs";
import {focusReader} from "./photo-quality.mjs?edition=102";

const clamp=(value,low,high)=>Math.min(high,Math.max(low,value));

function canvasOf(width,height){
  const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
  return canvas;
}

function meanDifference(a,b){
  let sum=0;
  for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i]);
  return sum/a.length;
}

// Retained for callers that supply their own sample budget.
export function chooseAnchors(samples,duration,limit){
  const selected=[];
  while(selected.length<limit){
    let best,merit=-Infinity;
    for(const row of samples){
      if(selected.includes(row)||selected.some(other=>Math.abs(other.time-row.time)<Math.max(10,duration/(limit*1.9))))continue;
      const diversity=selected.length?Math.min(...selected.map(other=>meanDifference(row.signature,other.signature))):1;
      if(selected.length&&(diversity<.048||row.quality<.21))continue;
      const score=row.quality+Math.min(.45,diversity)*.73;
      if(score>merit){merit=score;best=row;}
    }
    if(!best)break;
    selected.push(best);
  }
  return selected;
}

// The spatial signature separates compositions with similar colours. The histogram
// tolerates small camera movements and holds together shots with a moving subject.
function describe(ctx){
  const {width,height}=ctx.canvas,n=width*height;
  const {data}=ctx.getImageData(0,0,width,height);
  const signature=new Float32Array(8*6*3),histogram=new Float32Array(64),tones=new Uint16Array(32);
  const weight=48/(n*255);
  let mean=0,edge=0,clipped=0;
  for(let y=0;y<height;y++){
    let previous=0;
    for(let x=0;x<width;x++){
      const i=(y*width+x)*4,r=data[i],g=data[i+1],b=data[i+2];
      const bin=(Math.floor(y*6/height)*8+Math.floor(x*8/width))*3;
      signature[bin]+=r*weight;signature[bin+1]+=g*weight;signature[bin+2]+=b*weight;
      histogram[(r>>6)*16+(g>>6)*4+(b>>6)]++;
      const l=.299*r+.587*g+.114*b;
      tones[Math.min(31,l>>3)]++;
      mean+=l;clipped+=Number(l<10||l>247);
      if(x)edge+=Math.min(65,Math.abs(l-previous));
      previous=l;
    }
  }
  for(let i=0;i<histogram.length;i++)histogram[i]/=n;
  let acc=0,low=0,high=31;
  for(let i=0;i<32;i++){acc+=tones[i];if(acc>=n*.08){low=i;break;}}
  acc=0;
  for(let i=31;i>=0;i--){acc+=tones[i];if(acc>=n*.08){high=i;break;}}
  const contrast=(high-low)/31,detail=clamp(edge/n/21,0,1);
  const exposure=1-Math.abs(2*mean/(n*255)-1),clip=clipped/n;
  const quality=.34*detail+.26*Math.min(1,contrast/.63)+.24*(1-clip)+.16*exposure;
  // Distant ridges and lights can occupy a small part of a genuinely dark scene.
  // Look for broad changes across adjacent interior tiles, away from subtitles and black bars.
  let boundaries=0,strongest=0;
  if(mean/n<92&&clip<.87){
    for(let row=1;row<5;row++)for(let col=1;col<7;col++){
      const p=(row*8+col)*3;
      const change=(q)=>(Math.abs(signature[p]-signature[q])+Math.abs(signature[p+1]-signature[q+1])+Math.abs(signature[p+2]-signature[q+2]))/3;
      const difference=Math.max(change(p-3),change(p-24));
      if(difference>.045)boundaries++;
      strongest=Math.max(strongest,difference);
    }
  }
  const lowLightStructure=boundaries>=4&&strongest>.115&&detail>.038;
  // A luminous band of sky above a darker silhouette also occurs before full darkness.
  let duskColumns=0;
  for(let col=0;col<8;col++){
    const top=(8+col)*3,base=(32+col)*3;
    const r=signature[top],g=signature[top+1],b=signature[top+2];
    const sky=.299*r+.587*g+.114*b;
    const ground=.299*signature[base]+.587*signature[base+1]+.114*signature[base+2];
    if(sky-ground>.075&&sky>.14&&sky<.78&&(r-b>.06||b-r>.06||r-g>.05))duskColumns++;
  }
  const twilight=duskColumns>=4&&contrast>.13&&detail>.042;
  const usable=contrast>.105&&detail>.055&&clip<.79||lowLightStructure;
  // Black sky can overwhelm the raw colour distance between two illuminated
  // buildings. Compare interior structure at a shared relative exposure as well.
  // Border tiles (ordinary subtitles, logos and letterboxing) stay out of this
  // descriptor. It changes sampling only; it never grants a quality pass.
  let nightSignature=null;
  if(mean/n<92&&contrast>.105&&detail>.038){
    const interior=[],luminance=[];
    for(let row=1;row<5;row++)for(let col=1;col<7;col++){
      const p=(row*8+col)*3;
      interior.push(signature[p],signature[p+1],signature[p+2]);
      luminance.push(.299*signature[p]+.587*signature[p+1]+.114*signature[p+2]);
    }
    luminance.sort((a,b)=>a-b);
    const scale=Math.max(.10,luminance[Math.floor((luminance.length-1)*.9)]);
    nightSignature=Float32Array.from(interior,value=>Math.min(2,value/scale));
  }
  return {signature,histogram,nightSignature,quality,usable:usable||twilight,twilight,lowLightStructure:lowLightStructure||twilight};
}

function distances(a,b){
  let hist=0;
  for(let i=0;i<a.histogram.length;i++)hist+=Math.abs(a.histogram[i]-b.histogram[i]);
  const night=a.nightSignature&&b.nightSignature?meanDifference(a.nightSignature,b.nightSignature):0;
  return {spatial:meanDifference(a.signature,b.signature),hist:hist*.5,night};
}

function change(a,b){
  const {spatial,hist,night}=distances(a,b);
  return spatial>.225 || spatial>.147&&hist>.105 || spatial>.072&&hist>.31 || night>.27&&spatial>.018;
}

function repeated(a,b){
  const {spatial,hist,night}=distances(a,b);
  return night<.15&&(spatial<.043&&hist<.145 || spatial<.067&&hist<.070);
}


export {describe as describeSample,change as differentSample,repeated as repeatedSample};

function makeInspector(asset){
  const w=asset.width||320,h=asset.height||180;
  const scale=Math.min(1,posterEdge/Math.max(w,h));
  const poster=canvasOf(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
  const pctx=poster.getContext("2d",{willReadFrequently:true,alpha:false});
  const stats=canvasOf(80,48).getContext("2d",{willReadFrequently:true,alpha:false});
  const focus=focusReader();
  return (image,time)=>{
    pctx.drawImage(image,0,0,poster.width,poster.height);
    stats.drawImage(poster,0,0,stats.canvas.width,stats.canvas.height);
    const row=describe(stats);row.time=time;
    if(row.usable){
      const frame={x:0,y:0,w:image.videoWidth||image.width,h:image.videoHeight||image.height};
      row.focusTiles=focus(image,frame);row.poster=poster.toDataURL("image/jpeg",.84);
    }
    return row;
  };
}

async function nativeReader(asset,signal){
  // A native decoder can overlap recognition of the previous window.
  // Release the shared playhead between windows so review can make progress.
  const own=asset.scanPlayer?null:await acquireVideo(asset,signal);
  return {
    async read(times,inspect,signal){
      const {video,release}=own??await acquireVideo(asset,signal);
      try{
        const rows=[];
        for(const t of times){
          signal.throwIfAborted();await seekVideo(video,t,signal);signal.throwIfAborted();
          rows.push(inspect(video,video.currentTime));
        }
        return rows;
      }finally{if(!own)release();}
    },
    close(){own?.release();}
  };
}

async function scanSource(asset,signal,useWorker=true){
  const readers=[()=>openIndexedReader(asset),()=>nativeReader(asset,signal)];
  if(useWorker)readers.unshift(()=>openWorkerReader(asset,signal));
  const inspect=makeInspector(asset);
  let reader,next=0;
  async function advance(){
    reader?.close();reader=null;
    while(!reader&&next<readers.length){
      signal.throwIfAborted();
      reader=await readers[next++]();
    }
    if(signal.aborted){reader?.close();signal.throwIfAborted();}
  }
  await advance();
  return {
    async times(){
      try{return reader.times?await reader.times():await sampleTimes(asset.duration,reader.keyAt,signal);}
      catch{signal.throwIfAborted();return sampleTimes(asset.duration,null,signal);}
    },
    async read(times){
      if(!times.length)return [];
      for(;;){
        signal.throwIfAborted();
        try{return await reader.read(times,inspect,signal);}
        catch(error){
          signal.throwIfAborted();
          if(next===readers.length)throw error;
          await advance();
        }
      }
    },
    close(){reader.close();}
  };
}

function usefulFrames(rows){
  const usable=rows.filter(row=>row.usable);
  if(!usable.length)return [];
  // Evaluate moments against their immediate neighbours. A single sharp dissolve
  // should not outrank a stable composition with slightly less fine texture.
  const ranked=usable.map((row,i)=>{
    const before=usable[i-1],after=usable[i+1];
    const neighbour=[before,after].filter(Boolean);
    const stable=neighbour.some(other=>!change(other,row)) ? .06 : 0;
    return {row,merit:row.quality+stable};
  }).sort((a,b)=>b.merit-a.merit||a.row.time-b.row.time);
  const picked=[ranked[0].row],span=rows.at(-1).time-rows[0].time;
  for(const {row} of ranked.slice(1)){
    if(picked.length>=(span>8?3:2))break;
    if(picked.some(p=>Math.abs(p.time-row.time)<Math.max(.7,Math.min(4,span*.20))))continue;
    if(picked.some(p=>{const {spatial,hist,night}=distances(p,row);return spatial<.06&&hist<.14&&night<.15;}))continue;
    picked.push(row);
  }
  if(span>6&&usable.length>=3){
    // A zoom from an entire landmark into a bright detail can stay in one shot.
    // Preserve a distinct view from each end even when the close detail is sharper.
    for(const end of [0,1]){
      const edge=ranked.find(({row})=>Math.abs((row.time-rows[0].time)/span-end)<.34&&
        picked.every(p=>{const d=distances(p,row);return Math.abs(p.time-row.time)>1.1&&(d.spatial>.033||d.hist>.065||d.night>.15);}));
      if(edge)picked.push({...edge.row,timeEdge:true});
    }
  }
  // A passing vehicle can spoil only one exposure of a stable
  // shot. Keep up to two already-decoded neighbours for crops that fail review.
  const reserve=[];
  for(const {row} of ranked){
    if(reserve.length===2)break;
    if([...picked,...reserve].some(other=>Math.abs(other.time-row.time)<.30))continue;
    reserve.push({...row,reserve:true});
  }
  return [...picked,...reserve];
}

// A long held composition can still contain action at its edges (a camera being
// set down, hands reaching for the subject). Give a semantic reviewer one
// separate observation from the stable interior. Identical stills need only one.
function interiorFrame(candidate){
  const {observations,rep,start,end}=candidate;
  if(!observations)return null;
  const duration=end-start,mid=(start+end)/2;
  let best=null,bestMerit=-Infinity;
  for(let i=1;i<observations.length-1;i++){
    const row=observations[i],offset=Math.abs(row.time-mid)/duration;
    if(!row.usable||offset>.30||Math.abs(row.time-rep.time)<Math.max(3,duration*.16))continue;
    if(change(observations[i-1],row)||change(observations[i+1],row))continue;
    const d=distances(rep,row);
    if(d.spatial<.025&&d.hist<.055&&d.night<.15)continue;
    const diversity=Math.min(.24,d.spatial+.35*d.hist+.12*d.night);
    const merit=row.quality+.34*diversity-.22*offset;
    if(merit>bestMerit){best=row;bestMerit=merit;}
  }
  return best;
}

// Segment identifiers derive from actual source times. Published batches never
// renumber their neighbours, even if a consumer changes its current selection.
export async function discoverSegments(asset,signal,progress=()=>{},onBatch=()=>{},onAlternates,recovery,{collect=true}={}){
  const duration=asset.duration;
  if(!Number.isFinite(duration)||duration<=0)throw Error("无法读取片长。");
  signal.throwIfAborted();
  const reader=await scanSource(asset,signal);
  const parts=[],history=[],alternatesHistory=[],buckets=new Map();
  // Keep the sidebar compact and allow brief, distinct scenes into the candidate pool.
  const overviewWidth=clamp(Math.sqrt(duration)*.39,6,21);
  let count=0,run=[],stationary=true,start=0,previousCoarse=null,sampled=0,windows=0;
  function finishRun(end,pending){
    const choices=usefulFrames(run);
    if(choices.length){
      const rep=choices[0],span=end-start;
      if((rep.quality>.36||rep.lowLightStructure)&&span>=Math.min(.6,duration)){
        const merit=rep.quality+.09*Math.min(1,span/15);
        const observations=onAlternates&&span>=16?run:null;
        pending.push({rep,choices,start,end,confirmed:run.length>=2,merit,observations});
      }
    }
    run=[];stationary=true;start=end;
  }
  function asPart(candidate,name,supplemental){
    const {rep,start,end,choices}=candidate;
    const interior=supplemental?interiorFrame(candidate):null;
    const distinct=choices.filter(row=>row.timeEdge&&row.time!==interior?.time);
    const evidence=supplemental?[rep,...distinct,...(interior?[interior]:[]),
      ...choices.filter(row=>!row.timeEdge&&row.time!==rep.time&&row.time!==interior?.time).slice(0,2)]:choices;
    const previews=evidence.map(row=>({
      time:row.time,seek:row.seek??row.time,exact:!!row.exact,
      poster:row.poster,quality:row.quality,focusTiles:row.focusTiles,reserve:!!row.reserve,lowLightStructure:row.lowLightStructure
    }));
    return {chapter:"local-"+Math.round(start*1000),origin:"discovered",name,supplemental,
      start,end,coverTime:rep.time,poster:rep.poster,quality:rep.quality,previewTimes:previews.map(p=>p.time),previews,results:{}};
  }
  async function commit(pending,finishedThrough,final){
    const batch=[],alternates=[];
    for(const candidate of pending){
      const bucket=Math.floor(candidate.rep.time/overviewWidth);
      if(!buckets.has(bucket))buckets.set(bucket,[]);
      buckets.get(bucket).push(candidate);
    }
    for(const [key,group] of buckets){
      if(!final&&(key+1)*overviewWidth>finishedThrough)break;
      buckets.delete(key);
      while(history.length&&group[0].start-history[0].end>90)history.shift();
      // Stable shots are supported by at least two distinct observations. A
      // fast montage gets a single representative only when its window offers
      // no stable shot. Blank and severely damaged frames never reach this list.
      group.sort((a,b)=>Number(b.confirmed)-Number(a.confirmed)||b.merit-a.merit);
      const candidate=group.find(item=>(item.confirmed||item.rep.quality>=.66||duration<10)&&
        !history.some(old=>repeated(old.rep,item.rep)));
      if(candidate){
        const part=asPart(candidate,"片段 "+String(++count).padStart(2,"0"),false);
        history.push({rep:candidate.rep,end:candidate.end});
        // The workspace consumes each batch. Don't retain its full previews
        // and focus maps for the rest of a long film just to count parts.
        if(collect)parts.push(part);
        batch.push(part);
      }
      if(!onAlternates)continue;
      while(alternatesHistory.length&&group[0].start-alternatesHistory[0].end>35)alternatesHistory.shift();
      const eligible=group.filter(item=>item!==candidate&&(item.rep.quality>.48||item.rep.lowLightStructure)&&
        !history.some(old=>repeated(old.rep,item.rep))&&
        !alternatesHistory.some(old=>repeated(old.rep,item.rep)));
      const selected=[];
      // Rapid passages can legitimately contain multiple subjects. A reviewer
      // sees the primary shot, while a downstream recognizer may recover a
      // distinctive short shot that would otherwise only compete on sharpness.
      for(let slot=0;slot<4&&eligible.length;slot++){
        const references=candidate?[candidate,...selected]:selected;
        const novelty=item=>{
          if(!references.length)return item.rep.quality;
          const contrast=Math.min(...references.map(reference=>{
            const d=distances(reference.rep,item.rep);return d.spatial+.45*d.hist;
          }));
          return Math.min(.65,contrast)+.43*item.rep.quality+(item.confirmed ? .035 : 0);
        };
        eligible.sort((a,b)=>novelty(b)-novelty(a));
        const item=eligible.shift();
        if(!selected.some(other=>repeated(other.rep,item.rep)))selected.push(item);
      }
      const dusk=eligible.filter(item=>item.rep.lowLightStructure&&
        [candidate,...selected].every(other=>!other||!repeated(other.rep,item.rep)))
        .sort((a,b)=>Number(b.rep.twilight)-Number(a.rep.twilight)||b.merit-a.merit)[0];
      if(dusk)selected.push(dusk);
      for(const item of selected.sort((a,b)=>a.start-b.start)){
        alternates.push(asPart(item,"补充片段",true));
        alternatesHistory.push({rep:item.rep,end:item.end});
      }
    }
    if(batch.length)await onBatch(batch);
    signal.throwIfAborted();
    if(alternates.length)await onAlternates(alternates);
  }
  try{
    const times=await reader.times(),step=sampleInterval(duration);
    // Decode one window ahead while the previous batch is being recognized.
    // Commit in source order and keep at most one recognition batch outstanding.
    let reviewing=Promise.resolve(),reviewFailure;
    async function reviewed(){
      await reviewing;
      if(reviewFailure)throw reviewFailure;
      signal.throwIfAborted();
    }
    let pos=0;
    const resume=recovery?.checkpoint;
    if(resume?.version===1&&resume.duration===duration&&resume.pos<times.length&&
       resume.times.length===times.length&&times.every((t,i)=>t===resume.times[i])){
      ({run,stationary,start,previousCoarse,sampled,windows,pos}=resume);
      history.push(...resume.history);alternatesHistory.push(...resume.alternatesHistory);
      for(const [key,items] of resume.buckets)buckets.set(key,items);
      count=resume.count;
      recovery.restore(resume);
      progress(pos,times.length,{sampled});
    }
    while(pos<times.length){
      signal.throwIfAborted();
      const limit=windows++===0?7:16,stop=Math.min(times.length,pos+limit);
      const coarse=await reader.read(times.slice(pos,stop));
      const neighbours=previousCoarse?[previousCoarse,...coarse]:coarse;
      const midtimes=[];
      for(let i=1;i<neighbours.length;i++){
        const a=neighbours[i-1],b=neighbours[i];
        if(b.time-a.time>1.35&&(change(a,b)||a.lowLightStructure||b.lowLightStructure))midtimes.push((a.time+b.time)/2);
      }
      const finer=await reader.read(midtimes);
      const extra=[];
      if(onAlternates&&step>=2&&neighbours.length>2){
        const changing=neighbours.map((row,i)=>i>0&&change(neighbours[i-1],row));
        const targets=[];
        for(let i=1;i<neighbours.length;i++){
          if(!changing[i-1]&&!changing[i+1])continue;
          const a=neighbours[i-1],b=neighbours[i];
          if(b.time-a.time<1.7)continue;
          const mid=finer.find(row=>a.time<row.time&&row.time<b.time);
          const pairs=mid?[[a,mid],[mid,b]]:[[a,b]];
          for(const [left,right] of pairs){
            if(!change(left,right)&&!(changing[i-1]&&changing[i+1]&&!mid))continue;
            targets.push({left,right,time:(left.time+right.time)/2});
          }
        }
        const dense=await reader.read(targets.map(target=>target.time));
        sampled+=dense.length;
        // Only insert a newly observed visual subject. Extra samples of either
        // existing shot should not subdivide it or bias its primary thumbnail.
        for(const row of dense){
          const target=targets.find(target=>target.left.time<row.time&&row.time<target.right.time);
          if(target&&row.usable&&(change(target.left,row)&&change(row,target.right)||
            row.quality>Math.max(target.left.quality,target.right.quality)+.035||row.lowLightStructure))extra.push(row);
        }
      }
      sampled+=coarse.length+finer.length;
      previousCoarse=coarse.at(-1)||previousCoarse;
      const rows=[...coarse,...finer,...extra].sort((a,b)=>a.time-b.time),pending=[];
      for(const row of rows){
        const last=run.at(-1);
        if(last&&row.time<=last.time+.001)continue;
        // A long moving shot may have more than one useful section. A video
        // that holds the same photograph gets a single full-length range.
        if(last&&stationary)stationary=meanDifference(run[0].signature,row.signature)<.004;
        const longHold=last&&row.time-run[0].time>65;
        if(last&&(change(last,row)||longHold&&!stationary)){
          finishRun((last.time+row.time)/2,pending);
        }
        if(longHold&&stationary&&run.length>4)run[run.length-1]=row;
        else run.push(row);
      }
      if(stop===times.length&&run.length)finishRun(duration,pending);
      await reviewed();
      reviewing=commit(pending,start,stop===times.length).catch(error=>{reviewFailure=error;});
      pos=stop;
      progress(pos,times.length,{sampled,through:Math.min(duration,times[stop-1]+step/2)});
      // Save only committed windows. The open shot, dedup histories, preceding
      // sample and pending time buckets must all survive the same boundary.
      if(recovery?.save&&pos<times.length&&(windows===2||windows%6===0)){
        await reviewed();
        await recovery.save({version:1,times,duration,pos,windows,run,stationary,start,previousCoarse,
          sampled,count,history,alternatesHistory,buckets});
        signal.throwIfAborted();
      }
      if(pos<times.length)await yieldProcessing();
    }
    await reviewed();
    const lead=parts.reduce((best,p)=>!best||p.quality>best.quality?p:best,null);
    return {parts,lead,sampled,step};
  }finally{reader.close();}
}

export async function readCovers(asset,parts,update){
  const signal=asset.controller.signal;
  const missing=parts.filter(part=>!part.poster);
  if(!missing.length)return;
  const reader=await scanSource(asset,signal,false);
  try{
    for(const part of missing){
      signal.throwIfAborted();
      const [row]=await reader.read([part.coverTime??(part.start+part.end)/2]);
      signal.throwIfAborted();
      if(row?.poster)part.poster=row.poster;
      update(part);
    }
  }finally{reader.close();}
}
