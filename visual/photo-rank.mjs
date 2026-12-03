import {describePeople,portraitScene,regionStats,scoreLandscape,scorePortrait} from "./photo-composition.mjs?edition=101";
import {clamp,visibleFraction} from "./geometry.mjs";
import {compositionGuide,guideScore,guideEvidence,guideDescriptions,passingBand} from "./photo-scene-rules.mjs?edition=101";
import {photoRatios} from "./photo-destinations.mjs";
import {shotSubjects,anchoredSubjects,scenicEligible,subjectReasons} from "./photo-subject.mjs";
export {photoRatios};
export {inspectPixels} from "./photo-composition.mjs?edition=101";

export function rangeTimes(start, end) {
  const length = end - start;
  const count = clamp(Math.ceil(length * 2.5), 1, 60);
  const ms=Math.round(length*1000);
  return Array.from({length: count}, (_,i)=>start+Math.min(length*.999999,ms?Math.round((i+.5)*ms/count)/1000:length/2));
}

export function refinements(best, start, end, step) {
  const offsets = [-.40, -.18, .18, .40].map(f => f * Math.min(1.5, step));
  const times = new Set();
  for (const pick of best) for (const offset of offsets) {
    const t = pick.seek + offset;
    const stable=Math.round(t*1000)/1000;
    if (stable >= start && stable < end) times.add(stable);
  }
  return [...times].sort((a, b) => a - b);
}

export function cropSize(size, ratio) {
  const units = Math.floor(Math.min(size.width / ratio.w, size.height / ratio.h));
  if (units < 1) throw new Error("这段原片的像素不足以裁出指定画幅。");
  return {w: units * ratio.w, h: units * ratio.h};
}

const foods=new Set(["banana","apple","sandwich","orange","broccoli","carrot","hot dog","pizza","donut","cake"]);
export function foodSubject(boxes){
  const area=b=>b.w*b.h,centre=b=>b.x+b.w/2;
  const dishes=boxes.filter(b=>foods.has(b.label)&&b.score>=.44&&area(b)>=.024)
    .sort((a,b)=>b.score*Math.sqrt(area(b))-a.score*Math.sqrt(area(a)));
  if(!dishes.length)return null;
  const dish=dishes[0],cx=centre(dish),cy=dish.y+dish.h/2;
  if(boxes.some(b=>b.label==="person" && area(b)>.32 && b.h>.72 && area(dish)<area(b)*.28))return null;
  const companion=boxes.filter(b=>b!==dish && (foods.has(b.label)||b.label==="cup"||b.label==="wine glass") &&
    b.score>=.55 && area(b)>.012 && Math.abs(centre(b)-cx)<.34 && Math.abs(b.y+b.h/2-cy)<.24 &&
    visibleFraction(b,dish)<.45).sort((a,b)=>b.score-a.score)[0];
  return {dish,companion};
}

export function foodContainer(subject,boxes){
  if(!subject?.dish)return subject;
  const food=subject.dish,area=b=>b.w*b.h,cx=food.x+food.w/2,cy=food.y+food.h/2;
  const intersection=b=>Math.max(0,Math.min(food.x+food.w,b.x+b.w)-Math.max(food.x,b.x))*
    Math.max(0,Math.min(food.y+food.h,b.y+b.h)-Math.max(food.y,b.y));
  const vessel=boxes.filter(b=>b.label==="bowl"&&b.score>=.50&&area(b)>area(food)*1.15&&
    cx>=b.x&&cx<=b.x+b.w&&cy>=b.y&&cy<=b.y+b.h&&intersection(b)/area(food)>.55)
    .sort((a,b)=>area(a)-area(b))[0];
  return {...subject,container:vessel||null,extentKnown:food.region!=="attention-core"||!!vessel};
}

export function foodCrop(grid,size,ratio,{dish,companion,container,extentKnown=dish.region!=="attention-core"},{context=false}={}){
  const bounds=grid.bounds||{x:0,y:0,w:1,h:1};
  const base=cropSize({width:Math.floor(size.width*bounds.w),height:Math.floor(size.height*bounds.h)},ratio);
  const cx=dish.x+dish.w/2,cy=dish.y+dish.h/2;
  let best=null;
  for(const scale of context||!extentKnown?[1]:[1,.86,.72,.59]){
    const units=Math.max(1,Math.floor(base.h*scale/ratio.h)),w=units*ratio.w,h=units*ratio.h;
    if(scale<1 && Math.min(w,h)<Math.min(440,base.w,base.h))continue;
    const rw=w/size.width,rh=h/size.height;
    const middle=companion?(Math.min(dish.x,companion.x)+Math.max(dish.x+dish.w,companion.x+companion.w))/2:cx;
    for(const focus of [cx,middle])for(const pos of [.48,.56]){
      const x=Math.round(clamp(focus-rw/2,bounds.x,bounds.x+bounds.w-rw)*size.width);
      const y=Math.round(clamp(cy-rh*pos,bounds.y,bounds.y+bounds.h-rh)*size.height);
      const rect={x:x/size.width,y:y/size.height,w:rw,h:rh},fit=visibleFraction(dish,rect);
      if(fit<.945)continue;
      const vesselFit=container?visibleFraction(container,rect):1;
      if(container&&vesselFit<.96)continue;
      const fill=dish.w*dish.h/(rw*rh),side=companion?visibleFraction(companion,rect):0;
      const stats=regionStats(grid,rect),balance=Math.abs((cx-rect.x)/rw-.5);
      const score=.70+.20*dish.score-.33*Math.abs(fill-.23)-.24*balance-.34*stats.clipped+
        .09*Math.min(1,stats.detail/12)+(side>.92?.11:side>.06?-.08:0);
      if(!best||score>best.score)best={genre:"food",people:0,score,factors:{food:score},crop:{x,y,w,h},rules:[],
        foodFit:Math.min(fit,vesselFit),containerFit:vesselFit,foodExtentKnown:extentKnown,foodX:cx,foodY:cy,foodFill:fill,foodHeat:dish.label==="prepared food",withCompanion:side>.92,detail:stats.detail,clipped:stats.clipped};
    }
  }
  if(best)best.signature=cropSignature(grid,best.crop,size);
  return best;
}

// Rectangles are scored inside each requested format, before a source moment is chosen.
function origins(length,fraction,points) {
  const limit=Math.max(0,length-fraction);
  if(!limit)return [0];
  return [...new Set([...Array.from({length:7},(_,i)=>limit*i/6),...points].map(x=>Math.round(clamp(x,0,limit))))];
}

export function frameOptions(grid,people,size,ratio,prepared) {
  const scene=prepared===undefined?(people.length?portraitScene(describePeople(grid,people)):null):prepared;
  const combined=bestCrop(grid,size,ratio,scene);
  if(!scene || scene.important.length<2 || (combined.safeHeadFit>=.95 && combined.headEdge>=.038))return combined;
  const main=scene.main,other=scene.important.filter(s=>s!==main);
  const area=b=>b.w*b.h,center=b=>b.x+b.w*.5;
  // A passer who nearly spans the full height of the source can hide a street
  // scene. With no face evidence, do not make that passer the solo alternative.
  const front=main.body;
  if(!main.head.measured && front.h>.88 && front.y<.095 && front.y+front.h>.95 && area(front)>.24)return combined;
  if(main.body.h<.39 || !other.every(s=>area(main.body)>1.40*area(s.body) && main.body.h>s.body.h*1.22
      && Math.abs(center(main.body)-center(s.body))>.27))return combined;
  const single=bestCrop(grid,size,ratio,{...portraitScene([main]),heading:scene.heading,secondary:other});
  if(single.edgeCuts || single.safeHeadFit<.94 || single.headEdge<.025)return combined;
  single.rules.unshift("foreground-person");
  return combined.safeHeadFit<.89 || single.score>combined.score?single:combined;
}

function bestCrop(grid,size,ratio,scene) {
  const bounds=grid.bounds||{x:0,y:0,w:1,h:1};
  const left=Math.ceil(size.width*bounds.x),top=Math.ceil(size.height*bounds.y);
  const width=Math.round(size.width*(bounds.x+bounds.w))-left,height=Math.round(size.height*(bounds.y+bounds.h))-top;
  const base=cropSize({width,height},ratio);
  const guide=compositionGuide(grid,scene);
  const face=scene?.main.head, e=scene?.envelope, f=grid.feature,figure=!scene&&grid.figure;
  let best;
  const scaleChoices=[];
  const scales=scene?[1,.91,.82,.73,.65]:[1,.92,.84];
  for(const scale of scales){
    let scaleBest;
    const units=Math.max(1,Math.floor(base.h*scale/ratio.h));
    const w=units*ratio.w,h=units*ratio.h, cw=w/size.width,ch=h/size.height;
    if(scale<1 && Math.min(w,h)<Math.min(510,Math.min(base.w,base.h)))continue;
    const cx=e?(e.l+e.r)/2:f.x,cy=face?face.y+face.h*.46:f.y;
    const xsFocus=[.36,.50,.64].map(t=>size.width*cx-t*w);
    if(figure)for(const pos of [.34,.50,.66])xsFocus.push(size.width*(figure.x+figure.w/2)-pos*w);
    const ys=[.32,.40,.50,.65].map(t=>size.height*cy-t*h);
    if(grid.motion && !scene){
      xsFocus.push(size.width*grid.motion.x-.5*w);ys.push(size.height*grid.motion.y-.5*h);
    }
    for(const marker of [guide.opening,guide.axis,guide.crest,guide.companion].filter(Boolean)){
      xsFocus.push(size.width*marker.x-w*.5);
      if(marker.y!=null)ys.push(size.height*marker.y-h*.23);
    }
    if(guide.companion)xsFocus.push(size.width*((e.l+e.r)/2+guide.companion.x)/2-w*.5);
    const xs=origins(width,w,xsFocus.map(x=>x-left)).map(x=>x+left);
    if(grid.boundary&&!scene)for(const t of [.33,.5,.67])ys.push(size.height*grid.boundary.y-t*h);
    for(const y0 of origins(height,h,ys.map(y=>y-top)))for(const x of xs){
      const y=y0+top;
      const r={x:x/size.width,y:y/size.height,w:cw,h:ch},stats=regionStats(grid,r);
      const q=scene?scorePortrait(scene,r,stats,scale):scoreLandscape(grid,r,stats,scale);
      if(figure){
        const pos=(figure.x+figure.w/2-r.x)/r.w;
        const retained=visibleFraction(figure,r);
        q.figureFit=retained;q.figureX=pos;
        q.factors.figure=.16*retained-.65*(1-retained)-.35*Math.max(0,.23-Math.min(pos,1-pos));
      }
      const composition=guideScore(guide,r),score=Object.values(q.factors).reduce((a,b)=>a+b,composition);
      if(!scaleBest || score>scaleBest.score)scaleBest={...q,factors:{...q.factors,composition},crop:{x,y,w,h},score};
    }
    if(scaleBest){
      if(!best || scaleBest.score>best.score)best=scaleBest;
      scaleChoices.push(scaleBest);
    }
  }
  // A crop must offer a clear improvement before discarding source context.
  const widest=scaleChoices[0];
  if(widest&&best.crop.w*best.crop.h<widest.crop.w*widest.crop.h*.90&&
      widest.score>=best.score-.12&&(!scene||widest.headFit>=.94&&!widest.edgeCuts))best=widest;
  const c=best.crop;
  best.rules=guideEvidence(guide,{x:c.x/size.width,y:c.y/size.height,w:c.w/size.width,h:c.h/size.height},bounds);
  if(figure&&best.figureFit>.94)best.rules.push("figure-in-landscape");
  if(scene && best.people===1){
    // Offer a meaningfully different image size while keeping the same subject.
    const other=scaleChoices.filter(q=>Math.abs(Math.log(q.crop.h/c.h))>=.18 &&
      q.coverage>=Math.max(.92,best.coverage-.035) && q.headFit>=.96 && !q.edgeCuts &&
      q.score>=best.score-.22).sort((a,b)=>b.score-a.score)[0];
    if(other){
      const r=other.crop;
      best.otherFraming={...other,rules:guideEvidence(guide,{x:r.x/size.width,y:r.y/size.height,w:r.w/size.width,h:r.h/size.height},bounds),
        framing:r.h>c.h?"环境更宽":"人物更近"};
    }
  }
  return best;
}

const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];

// Compare the finished crops. A tracking crop can keep a face fixed even when the camera pans.
export function cropSignature(grid,crop,size) {
  const cols=10,rows=12,values=new Uint8Array(cols*rows*3);
  const left=crop.x*grid.width/size.width,top=crop.y*grid.height/size.height;
  const dx=crop.w*grid.width/size.width/cols,dy=crop.h*grid.height/size.height/rows;
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    let red=0,green=0,blue=0;
    for(let j=0;j<3;j++)for(let i=0;i<3;i++){
      const px=clamp(Math.floor(left+(x+(i+.5)/3)*dx),0,grid.width-1);
      const py=clamp(Math.floor(top+(y+(j+.5)/3)*dy),0,grid.height-1);
      const k=(py*grid.width+px)*4;
      red+=grid.data[k];green+=grid.data[k+1];blue+=grid.data[k+2];
    }
    const idx=(y*cols+x)*3;
    values[idx]=Math.round(red/9);values[idx+1]=Math.round(green/9);values[idx+2]=Math.round(blue/9);
  }
  return values;
}

export function visualDistance(a,b) {
  if(!a || !b || a.length!==b.length)return 0;
  let brightness=0;
  for(let i=0;i<a.length;i+=3)brightness+=.21*(a[i]-b[i])+.72*(a[i+1]-b[i+1])+.07*(a[i+2]-b[i+2]);
  brightness*=3/a.length;
  let total=0;
  const zones=[];
  for(let i=0;i<a.length;i+=3){
    const dr=a[i]-b[i],dg=a[i+1]-b[i+1],db=a[i+2]-b[i+2];
    const dl=.21*dr+.72*dg+.07*db;
    const distance=(.78*Math.abs(dl-.75*brightness)+.11*Math.abs(dr-dg)+.11*Math.abs(db-dg))/255;
    zones.push(distance);total+=distance;
  }
  zones.sort((x,y)=>y-x);
  const n=Math.max(1,Math.round(zones.length*.22));
  return .62*total/zones.length+.38*zones.slice(0,n).reduce((s,n)=>s+n,0)/n;
}

// Maximize composition first. Each subsequent option must add a different moment and visible content.
function distinctPose(a,b){
  if(a.upperView && b.upperView && a.genre==="portrait" && b.genre==="portrait")
    return Math.abs(a.time-b.time)>=.60 && Math.abs(a.subjectX-b.subjectX)<.15 &&
      visualDistance(a.upperView,b.upperView)>=.125;
  return !!(a.figureView&&b.figureView&&Math.abs(a.time-b.time)>=1.65&&visualDistance(a.view,b.view)<.18&&
    Math.abs(a.figureX-b.figureX)<.20&&visualDistance(a.figureView,b.figureView)>.16);
}
export function variedChoices(ranked,span,limit=Infinity) {
  if(!ranked.length)return [];
  const best=ranked[0],selected=[best],gap=Math.min(1.0,Math.max(.13,span*.065));
  const pool=ranked.slice(1).filter(p=>(!p.passingForeground || best.passingForeground) && p.score>=best.score-(best.people ? .30 : .26)
    && (!best.people || (p.people>=best.people && p.coverage>=Math.min(.86,best.coverage-.08)))
    && !(best.people && !p.hasFace && p.neighbourCount===0 && best.neighbourCount>=2 && p.speckle>.024)
    && !(best.people && p.speckle>Math.max(.108,best.speckle+.057)));
  // The first three prioritise contrast between images. The album then keeps every
  // remaining strong, distinct moment without repeatedly re-sorting the entire pool.
  while(selected.length<Math.min(3,limit)){
    let choice=null,merit=-Infinity;
    for(const c of pool){
      const timeGap=Math.min(...selected.map(a=>Math.abs(c.time-a.time)));
      if(timeGap<gap)continue;
      const difference=Math.min(...selected.map(a=>Math.max(visualDistance(c.signature,a.signature),distinctPose(a,c) ? .15 : 0)));
      if(difference<.040)continue;
      const quality=c.score+.72*Math.min(.33,difference)+.12*Math.min(1,timeGap/Math.max(.25,span*.38));
      if(quality>merit){merit=quality;choice=c;}
    }
    if(!choice)break;
    selected.push(choice);
  }
  for(const c of pool){
    if(selected.length>=limit)break;
    if(c.score<best.score-.16)continue;
    if(selected.every(p=>Math.abs(p.time-c.time)>=gap && (visualDistance(p.signature,c.signature)>=.077||distinctPose(p,c))))selected.push(c);
  }
  return selected;
}

export const choicesFor=winner=>winner?[winner,...(winner.alternatives||[])]:[];

function reliableCrop(p){
  // Two separate minima: scenery and human subjects have different score terms.
  // They guard against promoting the best of a whole group of weak crops.
  if(p.genre==="landscape" && (p.clippedAnimal || p.score<.55 || (p.figureFit!=null && p.figureFit<.88)))return false;
  if(p.genre==="portrait" && p.score<.70)return false;
  if(p.genre!=="portrait")return true;
  if(p.edgeOccluder && p.people===1 && p.fill>.64)return false;
  if(p.headFit!=null && p.headFit<.86)return false;
  if(p.people>1 && p.safeHeadFit!=null && (p.safeHeadFit<.89 || p.headEdge<-.012))return false;
  if(p.people>1 && p.fill>1.55 && p.coverage<.64)return false;
  if(p.headUncertain && !p.hasFace && p.detail<7 && (p.coverage<.66 || p.subjectArea>.86))return false;
  return true;
}

function paletteDistance(a,b){
  if(!a||!b)return 1;
  let sum=0;
  for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i]);
  return sum/2;
}

function albumOrder(selected){
  if(selected.length<=3||!selected[0].palette)return selected;
  const remaining=selected.slice(1),firstLook=[selected[0]];
  while(firstLook.length<3){
    let next=0,merit=-Infinity;
    for(const [i,c] of remaining.entries()){
      const difference=Math.min(...firstLook.map(p=>paletteDistance(p.palette,c.palette)));
      const newView=firstLook.every(p=>p.scene!==c.scene);
      const value=c.score+.53*Math.min(.78,difference)+.11*Number(newView)-.025*(c.sceneRank-1);
      if(value>merit){merit=value;next=i;}
    }
    firstLook.push(remaining.splice(next,1)[0]);
  }
  return [...firstLook,...remaining];
}

function rankScene(frames,mode,target) {
  if(!frames.length)throw Error("这个区间没有可读取的画面，请扩大范围。");
  // Use the initial, evenly spaced pass for the subject prior. Refining near a face must not change the genre.
  const baseline=frames.filter(f=>!f.fine);
  const ordered=(baseline.length?baseline:frames).slice().sort((a,b)=>a.time-b.time);
  const counts=ordered.map(f=>f.byRatio.portrait.people);
  const positives=counts.filter(n=>n>0);
  const expected=positives.length?Math.max(1,median(positives)):0;
  const landmarkView=mode==="auto" && ordered.filter(f=>f.landmarkFirst).length>=Math.max(2,Math.ceil(ordered.length*.30))
    && ordered.every(f=>!f.byRatio.portrait.people || f.byRatio.portrait.subjectArea<.055);
  // Pre-scored crop fixtures already specify a genre. Decoded videos always
  // carry subject observations, including an empty array when nobody was found.
  const measured=ordered.every(f=>Array.isArray(f.subjects));
  const leads=measured?(target?anchoredSubjects(frames,target):shotSubjects(frames)):null;
  const portrait=mode==="portrait" || (mode==="auto" && (leads?leads.size>0:!landmarkView&&expected>0));
  const interval=ordered.length>1?(ordered.at(-1).time-ordered[0].time)/(ordered.length-1):0;
  const options=(f,k)=>f.personCrops?.get(leads?.get(f)?.primary)?.[k] || (!portrait && f.scenery?f.scenery[k]:f.byRatio[k]);
  const passes=new Map();
  const chronological=frames.slice().sort((a,b)=>a.time-b.time);
  for(let i=1;i<chronological.length-1;i++){
    const f=chronological[i];if(!f.bandLuma)continue;
    let l=i-1,r=i+1;
    while(l>0 && f.time-chronological[l].time<.25)l--;
    while(r+1<chronological.length && chronological[r].time-f.time<.25)r++;
    if(f.time-chronological[l].time>.95 || chronological[r].time-f.time>.95)continue;
    const band=passingBand(chronological[l].bandLuma,f.bandLuma,chronological[r].bandLuma);
    if(band)passes.set(f,band);
  }
  const result={};
  for(const ratio of photoRatios){
    let eligible=portrait && frames.some(f=>f.byRatio[ratio.key].people)
      ? frames.filter(f=>f.byRatio[ratio.key].people) : frames;
    if(measured){
      eligible=eligible.filter(f=>{
        if(!portrait)return !f.food && !leads.has(f) && scenicEligible(f,options(f,ratio.key)) &&
          !ordered.some(g=>Math.abs(g.time-f.time)<.52 && (g.food || g.stillLife || g.subjects.some(b=>b.h>.45)));
        const lead=leads.get(f),q=options(f,ratio.key);
        if(!lead || q.genre!=="portrait" || (target && (!f.personCrops?.has(lead.primary) || q.edgeCuts)))return false;
        const b=lead.primary;
        if(b.pose){
          const neighbours=ordered.filter(g=>Math.abs(g.time-f.time)>.15 && Math.abs(g.time-f.time)<1)
            .map(g=>leads.get(g)?.primary.pose).filter(Boolean);
          if(neighbours.length>=2 && neighbours.every(p=>Math.hypot(...p.map((v,i)=>v-b.pose[i]))>.115))return false;
        }
        return q.people===lead.persons.length && Math.abs(q.subjectX-b.x-b.w/2)<.012 && Math.abs(q.subjectY-b.y-b.h/2)<.012;
      });
    }
    const candidates=eligible.map(f=>{
      const q=options(f,ratio.key);
      let score=q.score,neighbourCount=null;
      const lead=leads?.get(f),face=lead?.primary.quality;
      if(face)score+=.055*Math.min(1,face.detail/18)-.14*face.clipped;
      if(landmarkView && q.rules?.includes("landmark-first"))score+=.10;
      if(portrait && !target && expected && !q.rules?.includes("foreground-person"))score-=.72*(1-Math.min(1,q.people/expected));
      const band=passes.get(f),crop=q.crop;
      const passingForeground=!!(band && (band.left+band.right)*.5*f.sourceWidth>crop.x && (band.left+band.right)*.5*f.sourceWidth<crop.x+crop.w);
      if(passingForeground)score-=.22;
      if(portrait && !q.people)score-=.30;
      if(portrait && q.people && interval>0 && interval<=1.1 && ordered.length>=4){
        const supporting=ordered.filter(g=>{
          const delta=Math.abs(g.time-f.time),ref=g.byRatio[ratio.key];
          return ref.people && delta>interval*.46 && delta<=Math.min(1.3,interval*2.35)
            && Math.abs(ref.subjectX-q.subjectX)<.21 && Math.abs(ref.subjectY-q.subjectY)<.28;
        });
        // A single detector response on an object in the background should not beat a sequence of identifiable people.
        neighbourCount=supporting.length;
        score+=supporting.length?Math.min(.12,.07*supporting.length):-.15;
      }
      // Compare nearby exposures of the same head area. Persistent light clothing does not count as a passing fleck.
      if(q.people && q.speckle>.018){
        const neighbours=frames.filter(v=>Math.abs(v.time-f.time)>.001 && Math.abs(v.time-f.time)<.62)
          .map(v=>v.byRatio[ratio.key]).filter(v=>v.people===q.people && Math.abs(v.headX-q.headX)<.22);
        if(neighbours.length)score-=Math.min(.12,Math.max(0,q.speckle-median(neighbours.map(v=>v.speckle)))*1.6);
      }
      return {...q,upperView:lead?.primary.upperView,subjectKind:lead?.kind,genre:portrait&&!q.people?"unlocated":q.genre,time:f.time,seek:f.seek,exact:f.exact,score,neighbourCount,passingForeground,view:f.view,palette:f.palette};
    }).filter(reliableCrop).sort((a,b)=>b.score-a.score||a.time-b.time);
    const selected=variedChoices(candidates,ordered.at(-1).time-ordered[0].time);
    if(portrait){
      // Geometry picks the pose family; let the image model compare nearby
      // qualified exposures before collapsing them to a single moment.
      for(const p of selected){
        p.nearby=[-1,1].flatMap(direction=>{
          const neighbour=candidates.find(c=>{
            const delta=(c.time-p.time)*direction;
            return delta>=.10 && delta<=.56 && c.score>=p.score-.10 &&
              c.people===p.people && c.hasFace===p.hasFace && c.subjectKind===p.subjectKind &&
              Math.abs(c.coverage-p.coverage)<.08 && c.upperView && p.upperView &&
              visualDistance(c.upperView,p.upperView)<.105 &&
              selected.every(s=>s===p||Math.abs(s.time-c.time)>Math.abs(p.time-c.time));
          });
          if(!neighbour)return [];
          const {signature,view,palette,upperView,figureView,nearby,...clean}=neighbour;
          return [clean];
        });
      }
    }
    result[ratio.key]=selected.length?{...selected[0],samples:frames.length,expectedPeople:expected,alternatives:selected.slice(1)}:null;
  }
  for(const r of photoRatios.filter(r=>r.key==="portrait"||r.key==="square")){
    const own=result[r.key],other=result[r.key==="square"?"portrait":"square"];
    if(!own||!other||own.time===other.time)continue;
    const q=options(frames.find(f=>f.time===other.time),r.key);
    const gains=Object.entries(own.factors).map(([k,v])=>[k,v-(q.factors[k]??0)]).sort((a,b)=>b[1]-a[1]);
    own.compared={time:other.time,advantage:gains[0][0],headY:q.headY,coverage:q.coverage};
  }
  return result;
}

// A travel film can alternate people, buildings and open landscapes. Score each
// continuous view on its own terms before comparing near-duplicates across cuts.
function splitViews(ordered){
  const coarse=ordered.filter(f=>!f.fine);
  if(coarse.length<2 || !coarse[0].view)return [ordered];
  const starts=[ordered[0].time],cuts=[];
  let run=0;
  for(let i=1;i<coarse.length;i++){
    const a=coarse[i-1],b=coarse[i],next=coarse[i+1];
    const gap=paletteDistance(a.palette,b.palette);
    const cut=visualDistance(a.view,b.view)>.156 && gap>.22;
    const prevHas=a.byRatio.portrait.people>0,nowHas=b.byRatio.portrait.people>0;
    const shift=prevHas!==nowHas && i>=2 && next && (coarse[i-2].byRatio.portrait.people>0)===prevHas
      && (next.byRatio.portrait.people>0)===nowHas && gap>.18 && visualDistance(a.view,b.view)>.075;
    if((cut||shift||b.time-starts.at(-1)>12) && i-run>=2){
      starts.push((a.time+b.time)/2);cuts.push({a,b});run=i;
    }
  }
  const views=starts.map(()=>[]);let index=0;
  for(const f of ordered){
    while(index+1<starts.length && f.time>=starts[index+1])index++;
    let belongs=index;
    if(f.fine && f.view){
      const cut=cuts[index-1]?.b.time>f.time?index-1:index;
      const pair=cuts[cut];
      if(pair && f.time>pair.a.time && f.time<pair.b.time){
        const distance=ref=>visualDistance(f.view,ref.view)+.20*paletteDistance(f.palette,ref.palette);
        const left=distance(pair.a),right=distance(pair.b);
        if(Math.abs(left-right)>.025)belongs=left<right?cut:cut+1;
      }
    }
    views[belongs].push(f);
  }
  return views;
}

// During a dissolve, the candidate approximates a weighted blend of the two
// surrounding source views. A hard cut usually matches one endpoint instead.
export function blendedView(a,b,c){
  if(!a||!b||!c||a.length!==b.length||b.length!==c.length)return false;
  let energy=0,dot=0,movement=0;
  for(let i=0;i<a.length;i++){
    const d=c[i]-a[i],v=b[i]-a[i];energy+=d*d;dot+=d*v;movement+=v*v;
  }
  if(energy<a.length*14**2)return false;
  const mix=dot/energy;
  return mix>.15 && mix<.85 && (movement-dot*mix)<energy*.065;
}
function stableViews(ordered){
  const coarse=ordered.filter(f=>!f.fine);
  let left=-1,right=0;
  return ordered.filter(f=>{
    while(left+1<coarse.length&&coarse[left+1].time<=f.time-.28)left++;
    while(right<coarse.length&&coarse[right].time<f.time+.28)right++;
    const a=coarse[left],b=coarse[right];
    return !(a&&b&&f.time-a.time<1.05&&b.time-f.time<1.05&&blendedView(a.view,f.view,b.view));
  });
}
export function rankPhotos(frames,mode="auto",target=null){
  if(!frames.length)throw Error("这个区间没有可读取的画面，请扩大范围。");
  const usable=stableViews(frames.filter(f=>!f.blank).sort((a,b)=>a.time-b.time));
  if(!usable.length)throw Object.assign(new Error("这段只有近乎纯色的画面，暂时没有可选照片。可换个片段。"),{code:"PHOTO_RANGE"});
  const nearest=target?usable.filter(f=>!f.fine).reduce((a,b)=>Math.abs(a.time-target.time)<Math.abs(b.time-target.time)?a:b):null;
  const groups=splitViews(usable).filter(group=>!target||group.includes(nearest)).map((group,i)=>{
    const ranked=rankScene(group,mode,target);
    if(mode==="auto"){
      const observed=group.filter(f=>f.food && !f.fine);
      for(const {key} of photoRatios){
        const edible=group.filter(f=>f.foodCrops?.[key] && observed.some(g=>g!==f &&
          Math.abs(g.time-f.time)>=.08 && Math.abs(g.time-f.time)<=1.5 &&
          Math.hypot(g.food.dish.x+g.food.dish.w/2-f.foodCrops[key].foodX,g.food.dish.y+g.food.dish.h/2-f.foodCrops[key].foodY)<.18))
          .map(f=>({...f.foodCrops[key],time:f.time,seek:f.seek,exact:f.exact,view:f.view,palette:f.palette}))
          .sort((a,b)=>b.score-a.score||a.time-b.time);
        if(edible.length){
          const list=[...choicesFor(ranked[key]),...variedChoices(edible,group.at(-1).time-group[0].time)].sort((a,b)=>b.score-a.score);
          ranked[key]={...list[0],alternatives:list.slice(1)};
        }
      }
    }
    return {i,ranked};
  });
  const result={};
  for(const {key} of photoRatios){
    const selected=[];
    const keep=(p,i,rank)=>{
      if(selected.some(s=>{
        if(s.genre!==p.genre)return false;
        if(s.scene===i+1&&distinctPose(s,p))return false;
        if(s.time===p.time || (p.signature && s.signature && visualDistance(s.signature,p.signature)<.070))return true;
        if(!s.palette||!p.palette)return false;
        const palette=paletteDistance(s.palette,p.palette);
        if(s.scene===i+1&&s.genre==="landscape"&&p.genre==="landscape"&&Math.abs(s.time-p.time)<4&&palette<.29)return true;
        if(s.scene===i+1 && Math.abs(s.time-p.time)<1.65)return true;
        if(palette<.15 && s.view && p.view && visualDistance(s.view,p.view)<.24)return true;
        return s.scene===i+1 && palette<.19 && Math.abs(s.time-p.time)<7;
      }))return;
      const {alternatives,samples,compared,...pick}=p;
      selected.push({...pick,scene:i+1,sceneRank:rank+1});
    };
    // Cover different scenes before offering variations of an already represented scene.
    const sorted=groups.map(g=>({...g,list:choicesFor(g.ranked[key])})).filter(g=>g.list.length)
      .sort((a,b)=>b.list[0].score-a.list[0].score||a.i-b.i);
    for(const g of sorted)keep(g.list[0],g.i,0);
    for(const g of sorted)g.list.slice(1).forEach((p,j)=>keep(p,g.i,j+1));
    if(!selected.length){result[key]=null;continue;}
    const clean=albumOrder(selected).map(({signature,view,palette,figureView,upperView,...pick})=>pick);
    const compared=groups.length===1?groups[0].ranked[key].compared:null;
    result[key]={...clean[0],samples:frames.length,sceneCount:groups.length,alternatives:clean.slice(1),...(compared?{compared}:{})};
  }
  return result;
}

export function choiceCaption(p,first){
  if(p.genre==="food")return p.withCompanion?"食物与桌边搭配同框":"保留食物主体";
  if(p===first){
    if(p.genre==="portrait")return p.people>1?"优先兼顾同框人物":p.hasFace?"优先兼顾脸部与留白":"优先保留人物范围";
    if(p.genre==="landscape")return p.reflection?"兼顾上下呼应的纹理":"兼顾主景与周围层次";
    return "建议看原帧核对";
  }
  if(p.hasFace && first.hasFace && Math.abs(p.headHeight-first.headHeight)>.055)
    return p.headHeight>first.headHeight?"脸部占比更大":"周围环境更多";
  if(p.genre==="portrait" && Math.abs(p.fill-first.fill)>.09)return p.fill>first.fill?"人物占幅更大":"人物占幅更小";
  if(p.genre==="landscape" && p.lineY!=null && first.lineY!=null && Math.abs(p.lineY-first.lineY)>.07)
    return p.lineY>first.lineY?"横向分界更靠下":"横向分界更靠上";
  return p.time<first.time?"片段中较早的画面":"片段中较晚的画面";
}

export function pickReason(p) {
  if(p.genre==="food"&&p.cropFood)return "裁图里可以辨认出餐食，主要的食物区域落在画幅内。";
  if(p.genre==="food"&&p.foodHeat)return "相邻原帧都有餐食线索。这个裁框覆盖了模型最关注的食物区域，盘边可以在原帧对照中核对。";
  if(p.genre==="city")return "场景模型在原画中识别到街景或建筑特征。"+basicReason(p);
  if(p.genre==="other")return "本张保留在全部照片中，题材尚不明确。"+basicReason(p);
  if(p.genre==="food")return "连续原帧中检测到食物。这个裁框保留了约 "+Math.round(p.foodFit*100)+"% 的食物检测区域。"+(p.withCompanion?"旁边的饮品或食物也一同入镜。":"取景集中在食物及周围的摆盘。");
  const keys=p.rules||[];
  const first=keys.find(k=>["landmark-first","foreground-person","context-pair","lead-right","lead-left","travel-prop","opening","crest","axis"].includes(k));
  return (p.subjectKind==="anchored"?"按你点选的人物在本镜头内取景。":subjectReasons[p.subjectKind]||"")+(first?guideDescriptions[first]:"")+basicReason(p)+(p.passingForeground?"画面中有一条短暂掠过的前景，建议核对。":"")+(keys.includes("matte")?guideDescriptions.matte:"");
}

function basicReason(p) {
  const pct=n=>Math.round(100*n)+"%";
  if(p.rules?.includes("figure-in-landscape"))return "人物给这处风景提供尺度。取景保留了约 "+pct(p.figureFit)+" 的检测人物区域，人物中心位于距画面左侧 "+pct(p.figureX)+" 的位置。";
  if(p.genre==="unlocated")return "本段没有可靠定位到人物。这里只能按画面层次推荐一个裁框，头脸、表情和动作请看原帧核对。";
  if(p.genre==="portrait"){
    const first=p.hasFace?"检测到脸部，脸部位置":"根据人物范围估计，头部位置";
    const vertical=p.headY<.23?"靠近上边缘":p.headY>.56?"偏低":"位于画面上半部";
    let reason=p.hasFace?first+vertical+"，距上沿约 "+pct(p.headY)+"。":
      p.coverage>=.98?"裁框保留了检出的人物范围，已比较上下留白。":"在目标画幅内优先保留了人物上身。";
    if(p.gearCoverage!==null && p.gearCoverage>=.88)reason+="裁框也保留了与动作相邻的器材。";
    else if(p.people>1)reason+="已同时比较 "+p.people+" 个主要人物的留边。";
    else if(p.bottom<.60)reason+="主体下方仍有较多环境。";
    if(p.coverage<.78)reason+="这张取景较紧，请核对身体边缘。";
    if(p.speckle>.053)reason+="头部和上身附近有零碎亮斑，建议核对遮挡。";
    else if(!p.hasFace)reason+="未可靠辨出正脸，表情和遮挡请看原帧。";
    else if(p.subjectSeparation<.42)reason+="人与近旁背景色调接近，可看原帧核对轮廓。";
    else if(reason.endsWith("。") && p.people===1 && p.gearCoverage===null)reason+="主体与周围背景有可辨的明暗或色彩差异。";
    return reason;
  }
  if(p.reflection && p.lineY>=0 && p.lineY<=1)return "横向分界约在距上沿 "+pct(p.lineY)+" 处，上下有相似纹理。这一裁框给两侧景物都留了空间，可核对是否为完整倒影。";
  if(p.lineY!==null && p.lineY>=0 && p.lineY<=1)return "横向明暗或色彩分界位于距上沿 "+pct(p.lineY)+" 处。裁框兼顾上下两部分，并保留原画约 "+pct(p.retained)+" 的色彩与纹理特征。";
  if(p.prominence>.50 && p.featureX>.04 && p.featureX<.96)return "没有稳定的横向分界。成片把较连贯的明暗或色彩变化留在距左边 "+pct(p.featureX)+" 的位置，同时给周围景物留边。";
  return "画面缺少能稳定区分的单一主景。本帧按整体明暗、纹理和原景保留量推荐，请核对窄画幅里最想保留的位置。";
}

