// Describe the unclipped source image. Track appearance only within one shot.
const cx=b=>b.x+b.w/2, cy=b=>b.y+b.h/2, area=b=>b.w*b.h;
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
const share=(a,fn)=>a.filter(fn).length/Math.max(1,a.length);

export function clothingPatches(grid,body){
  const color=[];
  // Compare colour patches on clothing. A new face in the same place after a
  // pan must not automatically inherit the previous person's track.
  for(const fy of [.38,.56,.71])for(const fx of [.34,.64]){
    const channels=[[],[],[]];
    for(const dy of [-.025,0,.025])for(const dx of [-.025,0,.025]){
      const x=Math.max(0,Math.min(grid.width-1,Math.floor((body.x+(fx+dx)*body.w)*grid.width)));
      const y=Math.max(0,Math.min(grid.height-1,Math.floor((body.y+(fy+dy)*body.h)*grid.height)));
      const i=(y*grid.width+x)*4;
      for(let c=0;c<3;c++)channels[c].push(grid.data[i+c]);
    }
    color.push(...channels.map(median));
  }
  return color;
}
export function observeSubject(grid,subject){
  const {body,head}=subject;
  const color=clothingPatches(grid,body);
  const quality=faceQuality(grid,head);
  return {...body,face:head.measured,facePoint:head.measured?[cx(head),cy(head)]:null,pose:head.pose,color,quality,
    action:subject.gear.some(g=>["boat","bicycle","skis","skateboard","surfboard","snowboard","tennis racket"].includes(g.label))};
}

function faceQuality(grid,head){
  if(!head.measured || head.w*grid.width<12 || head.h*grid.height<12)return null;
  const tones=[],edges=[];
  const x0=Math.max(1,Math.floor((head.x+.17*head.w)*grid.width)),x1=Math.min(grid.width-1,Math.ceil((head.x+.83*head.w)*grid.width));
  const y0=Math.max(1,Math.floor((head.y+.22*head.h)*grid.height)),y1=Math.min(grid.height-1,Math.ceil((head.y+.80*head.h)*grid.height));
  for(let y=y0;y<y1;y+=2)for(let x=x0;x<x1;x+=2){
    const i=y*grid.width+x,v=grid.luma[i];
    tones.push(v);edges.push(Math.abs(v-grid.luma[i-1])+Math.abs(v-grid.luma[i-grid.width]));
  }
  if(!tones.length)return null;
  const clipped=share(tones,v=>v<12||v>244);
  return {detail:edges.reduce((a,b)=>a+b,0)/edges.length,clipped};
}

function distance(a,b){
  const shift=Math.hypot(cx(a)-cx(b),.7*(cy(a)-cy(b)));
  const scale=Math.abs(Math.log(b.h/a.h));
  if(shift>Math.max(.08,Math.min(.22,a.w*.66)) || scale>.52)return Infinity;
  const colour=median(a.color.map((v,i)=>Math.abs(v-b.color[i])));
  if(colour>41)return Infinity;
  return shift*4+scale*.39+colour/85;
}
export {distance as subjectDistance};

function match(active,people){
  const trials=[];
  for(const track of active)for(const person of people){
    const cost=distance(track.last,person);
    if(Number.isFinite(cost))trials.push({track,person,cost});
  }
  const used=new Set(),assigned=new Map();
  for(const {track,person} of trials.sort((a,b)=>a.cost-b.cost)){
    if(!assigned.has(track)&&!used.has(person)){assigned.set(track,person);used.add(person);}
  }
  return {used,assigned};
}

// A turn exposes the front of a jacket or backpack. Link that colour change
// only for an isolated subject with continuous framing and a still background.
function continuousTurn(track,frame){
  const previous=track.records.at(-1).frame,a=track.last,b=frame.subjects[0];
  if(previous.subjects.length!==1 || frame.subjects.length!==1 || !previous.view || !frame.view ||
    frame.time-track.end>.72 || Math.min(a.h,b.h)<.40 || a.w>.42 || b.w>.42 ||
    Math.abs(cx(a)-cx(b))>.025 || Math.abs(a.y-b.y)>.038 || Math.abs(Math.log(b.h/a.h))>.10)return false;
  let difference=0,count=0;
  for(let i=0;i<frame.view.length;i+=3){
    const x=(i/3%10+.5)/10;
    if(x>Math.min(a.x,b.x)-.08 && x<Math.max(a.x+a.w,b.x+b.w)+.08)continue;
    for(let c=0;c<3;c++)difference+=Math.abs(frame.view[i+c]-previous.view[i+c]);
    count+=3;
  }
  return count>=100 && difference/count<8;
}

function classify(track,coarse){
  const seen=track.records,obs=seen.map(a=>a.person),span=seen.at(-1).frame.time-seen[0].frame.time;
  if((track.turnLinks||0)>(seen.length-1)*.45)return null;
  const ratio=seen.length/coarse.length;
  if(seen.length<3 || span<.68)return null;
  const sustained=span>=2.0 && seen.length>=5 && ratio>=.28;
  if(ratio<.54 && !sustained)return null;
  const centre=share(obs,b=>cx(b)>.19 && cx(b)<.81);
  if(centre<.7)return null;
  const focused=share(seen,({frame,person})=>frame.subjects.every(b=>b===person || area(b)<area(person)*.29));
  const faces=share(obs,b=>b.face), height=median(obs.map(b=>b.h));
  const closeEnough=height>=.29 || (height>=.19 && faces>=.6);
  const sizes=obs.map(area);
  const engaging=share(obs,b=>b.action);
  const clear=share(obs,b=>b.y>.012 || b.face);
  const single=focused>=.72 && closeEnough && clear>=.55;
  if(single && faces>=.24)return "face";
  if(single && engaging>=.60 && height>=.28)return "action";
  // A lone subject held centrally in several frames can also be a profile or an
  // environmental portrait. Require sustained isolation and room around them.
  const middleX=median(obs.map(cx));
  const stable=median(obs.map(b=>Math.abs(cx(b)-middleX)))<.055;
  if(sustained && focused>.95 && height>=.48 && median(sizes)>.055 &&
    obs.every(b=>Math.abs(cx(b)-middleX)<.035 && b.x>.05 && b.x+b.w<.95 && b.y>.035 && b.y<.52))
    return "held";
  // A companion may stand in front of a busy landmark. Evaluate the sustained
  // run where that person dominates instead of penalising the entire shot.
  const dominant=seen.filter(({frame,person})=>frame.subjects.every(b=>b===person||area(b)<area(person)*.40));
  if(stable && ratio>=.68 && span>=1.55 && dominant.length>=4 && dominant.length>=seen.length*.65 &&
    height>=.38 && median(sizes)>.085 && share(obs,b=>b.y>.040 && b.y<.5 && cx(b)>.20 && cx(b)<.80)>=.80 &&
    (dominant.some(r=>r.person.face) || share(obs,b=>b.x>.06 && b.x+b.w<.98)>=.8))return "framed";
  if(single && focused>=.93 && ratio>=.76 && span>=1.25 && stable && height>=.32
    && median(sizes)>.035 && share(obs,b=>b.x>.035 && b.x+b.w<.965 && b.y>.018 && b.y<.53)>=.72)return "framed";
  return null;
}

export function shotSubjects(frames){
  const coarse=frames.filter(f=>!f.fine).sort((a,b)=>a.time-b.time),tracks=[];
  if(!coarse.length)return new Map();
  const spacing=coarse.length>1?median(coarse.slice(1).map((f,i)=>f.time-coarse[i].time)):.4;
  const maxGap=Math.min(3.3,Math.max(.70,spacing*1.85));
  for(const frame of coarse){
    const people=frame.subjects,active=tracks.filter(t=>frame.time-t.end<=maxGap);
    const {used,assigned}=match(active,people);
    if(!assigned.size && people.length===1){
      const links=active.filter(t=>continuousTurn(t,frame));
      if(links.length===1){const track=links[0];track.turnLinks=(track.turnLinks||0)+1;assigned.set(track,people[0]);used.add(people[0]);}
    }
    for(const [track,person] of assigned){track.last=person;track.end=frame.time;track.records.push({frame,person});}
    for(const person of people)if(!used.has(person))tracks.push({last:person,end:frame.time,records:[{frame,person}]});
  }
  const accepted=new Map();
  function keep(frame,persons,kind){
    const primary=persons.slice().sort((a,b)=>area(b)-area(a))[0];
    accepted.set(frame,{kind,primary,persons});
  }
  // A deliberate group needs repeated face evidence on the same members and
  // simultaneous framing. A packed street can contain many unrelated faces.
  const partners=tracks.filter(t=>t.records.length>=3 && median(t.records.map(r=>r.person.h))>=.25);
  if(partners.length>=2){
    const arrangements=new Map();
    for(const f of coarse){
      const present=partners.flatMap((t,i)=>{const r=t.records.find(r=>r.frame===f);return r?[{i,b:r.person}]:[];});
      if(present.length<2 || present.length>4)continue;
      const members=present.map(p=>p.b);
      if(f.subjects.some(p=>!members.includes(p)&&area(p)>Math.max(...members.map(area))*.21))continue;
      const xs=members.map(cx),ys=members.map(b=>b.y+b.h*.16),hs=members.map(b=>b.h);
      if(Math.max(...ys)-Math.min(...ys)>.18 || Math.min(...hs)<.25 || Math.min(...hs)/Math.max(...hs)<.56 ||
        Math.min(...xs)<.09 || Math.max(...xs)>.91 || Math.max(...xs)-Math.min(...xs)>.66)continue;
      const key=present.map(p=>p.i).join(",");
      if(!arrangements.has(key))arrangements.set(key,[]);
      arrangements.get(key).push([f,members]);
    }
    for(const shared of arrangements.values()){
      const runs=[];
      for(const row of shared){
        if(!runs.length || row[0].time-runs.at(-1).at(-1)[0].time>maxGap)runs.push([]);
        runs.at(-1).push(row);
      }
      for(const run of runs){
        if(run.length<3 || run.at(-1)[0].time-run[0][0].time<.68)continue;
        const distinct=members=>members.every((p,i)=>p.facePoint && members.slice(0,i).every(b=>b.facePoint && Math.hypot(p.facePoint[0]-b.facePoint[0],p.facePoint[1]-b.facePoint[1])>.028));
        const allFaces=run.filter(([,m])=>distinct(m)).length>=2;
        // Two close companions can look at each other, with just one frontal
        // face visible. Require consistent separation and tight two-person framing.
        const paired=run[0][1].length===2 && run.length>=4 && share(run,([f,m])=>{
          const [a,b]=m,space=Math.abs(cx(a)-cx(b));
          return f.subjects.every(p=>m.includes(p)||area(p)<.025) && m.some(p=>p.face) && (!a.face || !b.face || distinct(m)) &&
            Math.min(a.h,b.h)>.45 && space>.10 && space<.49 && Math.min(cx(a),cx(b))>.16 && Math.max(cx(a),cx(b))<.84;
        })>=.75;
        if(!allFaces && !paired)continue;
        for(const [f,members] of run)keep(f,members,allFaces?"group":"pair");
      }
    }
  }
  if(!accepted.size){
    const good=tracks.map(t=>({t,kind:classify(t,coarse)})).filter(v=>v.kind);
    // A turn can split the appearance track (e.g. different clothing colours
    // front and back). An overlapping second lead remains ambiguous.
    for(const {t,kind} of good){
      if(good.some(other=>other.t!==t && other.t.records[0].frame.time<=t.end &&
        t.records[0].frame.time<=other.t.end))continue;
      for(const {frame,person} of t.records){
        if(frame.subjects.every(b=>b===person || area(b)<area(person)*.45))keep(frame,[person],kind);
      }
    }
  }
  // Neighbourhood refinements can improve a confirmed shot, never create a lead
  // from several nearly identical frames adjacent to one incidental detection.
  const seeds=[...accepted.entries()];
  for(const f of frames.filter(f=>f.fine)){
    const near=seeds.filter(([g])=>Math.abs(g.time-f.time)<=Math.min(maxGap,.72))
      .sort(([a],[b])=>Math.abs(a.time-f.time)-Math.abs(b.time-f.time))[0];
    if(!near)continue;
    const refs=near[1].persons.map(last=>({last})),{assigned}=match(refs,f.subjects);
    if(assigned.size!==refs.length)continue;
    const members=[...assigned.values()];
    if(f.subjects.some(b=>!members.includes(b)&&area(b)>Math.max(...members.map(area))*.45))continue;
    keep(f,members,near[1].kind);
  }
  return accepted;
}

export function scenicEligible(frame,option){
  if(frame.stillLife)return false;
  const people=frame.subjects;
  if(!people.length)return true;
  const largest=Math.max(...people.map(area));
  // A back or a profile still owns the picture when a face cannot be measured.
  if(people.some(p=>p.h>=.38 || area(p)>.06 || (p.face && p.h>.24)) ||
    people.filter(p=>area(p)>.014).length>4)return false;
  const structure=option.rules?.some(k=>["crest","opening","axis","landmark-first"].includes(k));
  return !!(option.figureFit>=.94 || structure || option.reflection || (largest<.022 && option.lineY!=null));
}

// The point is a one-shot instruction. Stop as soon as the same-shot link is
// ambiguous; a person entering the frame later should not inherit the mark.
export function anchoredSubjects(frames,target){
  const ordered=frames.slice().sort((a,b)=>a.time-b.time);
  const closest=ordered.reduce((a,b)=>Math.abs(a.time-target.time)<=Math.abs(b.time-target.time)?a:b);
  const contains=p=>target.x>=p.x&&target.x<=p.x+p.w&&target.y>=p.y&&target.y<=p.y+p.h;
  const choices=closest.subjects.filter(contains).sort((a,b)=>{
    const cost=p=>Math.hypot((cx(p)-target.x)/p.w,(p.y+p.h*.24-target.y)/p.h);
    return cost(a)-cost(b);
  });
  const kept=new Map();if(!choices.length || Math.abs(closest.time-target.time)>.45)return kept;
  const set=(f,p)=>kept.set(f,{kind:"anchored",primary:p,persons:[p]});
  set(closest,choices[0]);
  for(const step of [-1,1]){
    let last=choices[0],when=closest.time;
    for(let i=ordered.indexOf(closest)+step;ordered[i];i+=step){
      const f=ordered[i];if(Math.abs(f.time-when)>.65)break;
      const matches=f.subjects.map(p=>({p,cost:distance(last,p)})).filter(v=>v.cost<.88).sort((a,b)=>a.cost-b.cost);
      if(!matches.length)continue;
      if(matches.length>1&&matches[1].cost-matches[0].cost<.12)break;
      last=matches[0].p;when=f.time;set(f,last);
    }
  }
  return kept;
}

export const subjectReasons={face:"在连续的原画面中，这个人持续被单独取景，并有脸部检测支持。",group:"多位人物在连续原帧中保持组合，能分别定位到他们的脸部。",pair:"两人持续近距离同框，至少有一人的脸部反复可见。",framed:"镜头持续框住同一位人物，周围留有环境。",action:"镜头持续框住同一人物与动作器材。"};
