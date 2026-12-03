import {clamp, visibleFraction} from "./geometry.mjs";
import {pictureBounds,travelStructure} from "./photo-scene-rules.mjs?edition=101";

const cols=32, rows=24;
const unit = n => clamp(n,0,1);
export const inside = (n,low,high,falloff) => unit(1-Math.max(0,low-n,n-high)/falloff);
const percentile=(values,p=.5)=>values.sort((a,b)=>a-b)[Math.floor((values.length-1)*p)] || 0;
const index=(x,y)=>clamp(y,0,rows-1)*cols+clamp(x,0,cols-1);

// Fractional-cell summed areas keep the two-axis crop search independent of video resolution.
function summed(cells,key) {
  const table=new Float64Array((cols+1)*(rows+1)), stride=cols+1;
  for(let y=0;y<rows;y++) {
    let run=0;
    for(let x=0;x<cols;x++) {
      run+=cells[index(x,y)][key];
      table[(y+1)*stride+x+1]=table[y*stride+x+1]+run;
    }
  }
  function at(nx,ny) {
    const x=clamp(nx*cols,0,cols), y=clamp(ny*rows,0,rows);
    const ix=Math.min(cols-1,Math.floor(x)),iy=Math.min(rows-1,Math.floor(y));
    const fx=x-ix,fy=y-iy,i=iy*stride+ix;
    return (1-fy)*((1-fx)*table[i]+fx*table[i+1])+fy*((1-fx)*table[i+stride]+fx*table[i+stride+1]);
  }
  return r=>at(r.x+r.w,r.y+r.h)-at(r.x,r.y+r.h)-at(r.x+r.w,r.y)+at(r.x,r.y);
}

function terrain(cells) {
  // A coherent boundary must extend over many columns. A single tree, cloud or face cannot set the horizon.
  let boundary=null;
  for(let row=3;row<rows-3;row++) {
    const differences=[];
    for(let x=0;x<cols;x++) {
      const a=cells[index(x,row-2)],b=cells[index(x,row+1)];
      differences.push({lum:(a.mean-b.mean),blue:(a.by-b.by),red:(a.rg-b.rg)});
    }
    const dl=percentile(differences.map(d=>d.lum)), db=percentile(differences.map(d=>d.blue));
    const dr=percentile(differences.map(d=>d.red));
    const strength=Math.hypot(dl,db*.85,dr*.65);
    if(strength<16)continue;
    const votes=differences.filter(d=>(dl*d.lum+.72*db*d.blue+.42*dr*d.red)/strength>12).length/cols;
    if(votes<.65)continue;
    const quality=votes*Math.min(1,strength/72);
    if(!boundary||quality>boundary.quality)boundary={y:row/rows,quality};
  }
  if(boundary && boundary.quality<.28)boundary=null;
  if(boundary) {
    // Compare left-to-right detail patterns in mirrored bands after removing each band’s mean brightness.
    const mid=Math.round(boundary.y*rows),reach=Math.min(mid,rows-mid,7);
    let cross=0,va=0,vb=0,matches=0;
    for(let d=1;d<reach;d++) {
      const a=[],b=[];
      for(let x=0;x<cols;x++) {a.push(cells[index(x,mid-d-1)].mean);b.push(cells[index(x,mid+d)].mean);}
      const ma=a.reduce((s,v)=>s+v,0)/cols,mb=b.reduce((s,v)=>s+v,0)/cols;
      for(let x=0;x<cols;x++) {const da=a[x]-ma,db=b[x]-mb;cross+=da*db;va+=da*da;vb+=db*db;matches++;}
    }
    boundary.reflection=matches>0 && Math.min(va,vb)/matches>110 && cross/Math.max(1,Math.sqrt(va*vb))>.70;
  }
  // Find a region of connected local contrast, instead of centring on a single edge or hot pixel.
  let feature, best=-Infinity;
  const meanMass=cells.reduce((s,c)=>s+c.mass,0)/cells.length;
  for(let y=1;y<rows-1;y++)for(let x=1;x<cols-1;x++) {
    let weight=0,sx=0,sy=0;
    for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++) {
      const cx=clamp(x+i,0,cols-1),cy=clamp(y+j,0,rows-1);
      const m=Math.max(.1,cells[index(cx,cy)].mass-meanMass*.78)*(3-Math.abs(i))*(3-Math.abs(j));
      sx+=(cx+.5)*m;sy+=(cy+.5)*m;weight+=m;
    }
    const merit=weight*(.9+.1*(1-Math.abs((x+.5)/cols-.5)*2));
    if(merit>best){best=merit;feature={x:sx/weight/cols,y:sy/weight/rows,prominence:weight/(81*meanMass)};}
  }
  return {boundary,feature};
}

export function inspectPixels({data,width,height}) {
  const luma=new Uint8Array(width*height);
  for(let i=0;i<luma.length;i++){const p=i*4;luma[i]=Math.round(.213*data[p]+.715*data[p+1]+.072*data[p+2]);}
  const cells=Array.from({length:cols*rows},()=>({n:0,mean:0,edge:0,clip:0,rg:0,by:0}));
  for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
    const i=y*width+x,p=i*4,v=luma[i],c=cells[index(Math.floor(x*cols/width),Math.floor(y*rows/height))];
    c.n++;c.mean+=v;c.rg+=data[p]-data[p+1];c.by+=data[p+2]-(data[p]+data[p+1])/2;c.clip+=+(v<8||v>247);
    c.edge+=Math.min(70,Math.abs(4*v-luma[i-1]-luma[i+1]-luma[i-width]-luma[i+width])*.6+
      (Math.abs(luma[i+1]-luma[i-1])+Math.abs(luma[i+width]-luma[i-width]))*.14);
  }
  let mean=0,rg=0,by=0;
  for(const c of cells){for(const key of ["mean","rg","by","edge","clip"])c[key]/=c.n||1;mean+=c.mean;rg+=c.rg;by+=c.by;}
  mean/=cells.length;rg/=cells.length;by/=cells.length;
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++) {
    const c=cells[index(i,j)],a=cells[index(i-2,j)],b=cells[index(i+2,j)],u=cells[index(i,j-2)],v=cells[index(i,j+2)];
    const contrast=Math.abs(c.mean-(a.mean+b.mean+u.mean+v.mean)/4);
    c.mass=2+Math.min(26,c.edge)*.65+contrast*.35+Math.abs(c.mean-mean)*.055+
      Math.min(125,Math.hypot(c.rg-rg,c.by-by))*.25;
  }
  const mass=cells.reduce((s,c)=>s+c.mass,0);
  const bounds=pictureBounds({data,width,height});
  return {width,height,data,luma,cells,mass,bounds,structure:travelStructure(cells,cols,rows,bounds),totalMass:summed(cells,"mass"),totalEdge:summed(cells,"edge"),
    totalClip:summed(cells,"clip"),...terrain(cells)};
}

export function regionStats(grid,r) {
  const count=Math.max(.0001,r.w*r.h*cols*rows);
  return {detail:grid.totalEdge(r)/count,clipped:unit(grid.totalClip(r)/count),retained:unit(grid.totalMass(r)/grid.mass)};
}

// A mostly stationary shot can have one moving feature (a wave, a waterfall, drifting foliage).
// Compare large cells, remove a global exposure change and ignore isolated noise and camera pans.
export function landscapeMotion(previous,current) {
  if(!previous || previous.length!==current.length)return null;
  const exposure=percentile(current.map((c,i)=>c.mean-previous[i].mean));
  const delta=current.map((c,i)=>{
    const p=previous[i];
    return Math.hypot(c.mean-p.mean-exposure,(c.rg-p.rg)*.55,(c.by-p.by)*.65);
  });
  if(delta.filter(n=>n<5).length<delta.length*.57)return null;
  const seen=new Uint8Array(delta.length);
  let total=0,biggest=0,region=null;
  for(let i=0;i<delta.length;i++){
    if(seen[i] || delta[i]<11)continue;
    const group=[i];seen[i]=1;let weight=0;
    for(let j=0;j<group.length;j++){
      const n=group[j],x=n%cols,y=Math.floor(n/cols);
      weight+=Math.min(60,delta[n]-7);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const u=x+dx,v=y+dy,k=v*cols+u;
        if(u<0 || u>=cols || v<0 || v>=rows || seen[k] || delta[k]<11)continue;
        seen[k]=1;group.push(k);
      }
    }
    if(group.length<4)continue;
    total+=weight;
    if(weight>biggest){biggest=weight;region=group;}
  }
  if(!region || region.length<8 || region.length>delta.length*.30 || biggest<120 || biggest<total*.50)return null;
  const mask=Array.from({length:delta.length},()=>({weight:0}));let x=0,y=0;
  for(const i of region){
    const w=Math.min(60,delta[i]-7);mask[i].weight=w;
    x+=w*(i%cols+.5)/cols;y+=w*(Math.floor(i/cols)+.5)/rows;
  }
  return {x:x/biggest,y:y/biggest,weight:biggest,sum:summed(mask,"weight")};
}

function pixel(grid,x,y){
  const i=clamp(Math.round(y*grid.height),0,grid.height-1)*grid.width+clamp(Math.round(x*grid.width),0,grid.width-1),p=i*4;
  return {v:grid.luma[i],rg:grid.data[p]-grid.data[p+1],by:grid.data[p+2]-(grid.data[p]+grid.data[p+1])*.5};
}
function samplePatch(grid,box,body) {
  let points=0,separated=0,sparks=0,detail=0;
  for(let j=1;j<=12;j++) {
    const y=box.y+box.h*j/13;
    const sides=[-.24,-.09,1.09,1.24].map(x=>pixel(grid,body.x+body.w*x,y));
    const ref={v:percentile(sides.map(p=>p.v)),rg:percentile(sides.map(p=>p.rg)),by:percentile(sides.map(p=>p.by))};
    for(let i=1;i<=14;i++) {
      const x=box.x+box.w*i/15,p=pixel(grid,x,y),stepX=1.8/grid.width,stepY=1.8/grid.height;
      const around=[pixel(grid,x-stepX,y).v,pixel(grid,x+stepX,y).v,pixel(grid,x,y-stepY).v,pixel(grid,x,y+stepY).v];
      const near=percentile(around.slice());
      const distance=Math.hypot((p.v-ref.v)*.75,p.rg-ref.rg,(p.by-ref.by)*.85);
      separated+=unit((distance-13)/43);points++;
      // A small bright neutral fleck on contrasting detail is a risk signal. A smooth light face or white shirt is not.
      sparks+=+(p.v>100 && Math.abs(p.rg)<38 && Math.abs(p.by)<40 && p.v-near>24 && Math.min(...around)<p.v-35);
      detail+=Math.min(34,Math.abs(p.v-near));
    }
  }
  return {separated:separated/points,sparks:sparks/points,detail:detail/points};
}

function assignFaces(people,faces){
  const candidates=[];
  for(const f of faces)for(const p of people){
    const x=(f.x+f.w/2-p.x)/p.w,y=(f.y+f.h/2-p.y)/p.h;
    if(x<-.06 || x>1.06 || y<-.08 || y>(p.h>.80?.73:.58))continue;
    candidates.push({f,p,cost:Math.abs(x-.5)*.7+Math.abs(y-.19)-.16*(f.confidence??.7)});
  }
  const used=new Set(),matched=new Map();
  for(const {p,f} of candidates.sort((a,b)=>a.cost-b.cost)){
    if(used.has(f)||matched.has(p))continue;
    used.add(f);matched.set(p,f);
  }
  return matched;
}

function headFor(p,matched) {
  if(matched)return {...matched,measured:true};
  const h=p.h*.28,w=Math.min(p.w*.60,h*.87);
  return {x:p.x+p.w/2-w/2,y:p.y+p.h*.045,w,h,measured:false};
}

export function describePeople(grid,people,faces=[],props=[]) {
  const measured=assignFaces(people,faces);
  return people.map(body=>{
    const head=headFor(body,measured.get(body));
    const chin={x:body.x+body.w*.18,y:body.y+body.h*.31,w:body.w*.64,h:body.h*.55};
    const patches=[samplePatch(grid,head,body),samplePatch(grid,chin,body)];
    const separation=patches[0].separated*.42+patches[1].separated*.58;
    const speckle=patches[0].sparks*.72+patches[1].sparks*.28;
    const clarity=unit(.61*separation+.25*(1-unit(speckle/.10))+.14*unit(patches[0].detail/8));
    const gear=props.filter(b=>{
      const x=b.x+b.w/2,y=b.y+b.h/2;
      return b.w*b.h<.72 && Math.abs(x-body.x-body.w/2)<body.w*.65+b.w*.52
        && Math.abs(y-body.y-body.h/2)<body.h*.7+b.h*.5;
    });
    // A profile often has no face landmark. The box centre alone can leave a nose
    // or the back of a head outside the crop, especially in a two-person frame.
    const dx=head.measured?head.w*.09:Math.max(head.w*.23,body.w*.09),dy=head.h*(head.measured?.08:.16);
    const left=Math.max(0,head.x-dx),top=Math.max(0,head.y-dy);
    const safeHead={x:left,y:top,w:Math.min(1,head.x+head.w+dx)-left,h:Math.min(1,head.y+head.h+dy)-top};
    return {body,head,safeHead,gear,separation,speckle,clarity};
  });
}

export function portraitScene(subjects) {
  const main=subjects.slice().sort((a,b)=>b.body.w*b.body.h-a.body.w*a.body.h)[0];
  const important=subjects.filter(s=>s===main || s.body.w*s.body.h>=main.body.w*main.body.h*.20);
  const envelope=important.reduce((b,s)=>({l:Math.min(b.l,s.body.x),r:Math.max(b.r,s.body.x+s.body.w),
    t:Math.min(b.t,s.body.y),b:Math.max(b.b,s.body.y+s.body.h)}),{l:1,r:0,t:1,b:0});
  return {main,important,envelope};
}

export function scorePortrait(scene,r,stats,scale) {
  const {main,important,envelope:e}=scene,body=main.body,head=main.head;
  const headX=(head.x+head.w*.5-r.x)/r.w,headY=(head.y+head.h*.46-r.y)/r.h;
  const bottom=(e.b-r.y)/r.h,fill=(e.r-e.l)/r.w;
  const coverage=Math.min(...important.map(s=>visibleFraction(s.body,r)));
  const headFit=Math.min(...important.map(s=>visibleFraction(s.head,r)));
  const safeHeadFit=Math.min(...important.map(s=>visibleFraction(s.safeHead||s.head,r)));
  const headEdge=Math.min(...important.map(s=>Math.min(s.head.x-r.x,r.x+r.w-s.head.x-s.head.w)/r.w));
  const close=body.w*body.h>.29 || head.h>.19;
  const ideal=close?.47:.38;
  const visibleGear=main.gear.length?Math.min(...main.gear.map(g=>visibleFraction(g,r))):null;
  const left=Math.min(e.l,...main.gear.map(g=>g.x)),right=Math.max(e.r,...main.gear.map(g=>g.x+g.w));
  const balance=unit(1-Math.abs(((left+right)*.5-r.x)/r.w-.5)/.40);
  const centerRoom=inside(headX,important.length>1?.15:.30,important.length>1?.85:.69,.25);
  const upperRoom=unit(1-Math.abs(headY-ideal)/.31);
  const bottomRoom=inside(bottom,close?.84:.61,close?1.55:.97,.34);
  const margins=inside(fill,.51,.87,.47);
  const bodyCoverage=close?inside(coverage,.80,1,.52):coverage;
  const separation=important.reduce((sum,s)=>sum+s.separation,0)/important.length;
  const speckle=important.reduce((sum,s)=>sum+s.speckle,0)/important.length;
  const scaleCost=(1-scale)*.13;
  const cutAtBothEnds=!head.measured && body.y<.018 && body.y+body.h>.976 && body.w>.23;
  const edgeOccluder=cutAtBothEnds && (body.x<.04 || body.x+body.w>.96);
  const factors={head:.19*headFit,coverage:.14*bodyCoverage,placement:.18*upperRoom+.046*centerRoom+.055*balance,
    foreground:.09*bottomRoom,fill:.05*margins,visibility:.16*main.clarity+.12*separation-.22*unit(speckle/.11),
    evidence:.095*(head.measured?1:0)+.095*(body.score??.70),gear:visibleGear===null?0:.062*visibleGear,
    exposure:.038*(1-stats.clipped),resolution:-scaleCost};
  factors.headEdge=-.34*(1-safeHeadFit)-.12*(1-unit(headEdge/.055));
  if(cutAtBothEnds)factors.edgeIntrusion=edgeOccluder?-.23:-.12;
  let edgeCuts=false;
  if(scene.secondary){
    edgeCuts=scene.secondary.some(s=>{const fit=visibleFraction(s.safeHead||s.head,r);return fit>.055&&fit<.92;});
    factors.foregroundSubject=edgeCuts?-.45:-.035;
  }
  return {factors,genre:"portrait",people:important.length,coverage,headFit,safeHeadFit,headEdge,edgeCuts,edgeOccluder,subjectArea:body.w*body.h,fill,headY,headX,bottom,hasFace:head.measured,headUncertain:close&&!head.measured,
    faceBox:head.measured?{x:(head.x-r.x)/r.w,y:(head.y-r.y)/r.h,w:head.w/r.w,h:head.h/r.h}:null,
    headHeight:head.h/r.h,subjectX:body.x+body.w*.5,subjectY:body.y+body.h*.5,subjectSeparation:separation,
    speckle,gearCoverage:visibleGear,margin:Math.min(headX,1-headX),...stats};
}

export function scoreLandscape(grid,r,stats,scale) {
  const f=grid.feature, line=grid.boundary;
  const px=(f.x-r.x)/r.w,py=(f.y-r.y)/r.h;
  const fy=inside(py,.17,.81,.24),fx=inside(px,.21,.79,.24);
  const quality=unit(f.prominence*.90);
  const top={...r,h:r.h*.32},bottom={...r,y:r.y+r.h*.69,h:r.h*.31};
  const topDensity=grid.totalMass(top)/(top.w*top.h*grid.mass);
  const bottomDensity=grid.totalMass(bottom)/(bottom.w*bottom.h*grid.mass);
  const lineY=line?(line.y-r.y)/r.h:null;
  const goal=line?.reflection?.5:bottomDensity>=topDensity?.34:.66;
  const lineFit=line?unit(1-Math.abs(lineY-goal)/.48):0;
  const density=stats.retained/(r.w*r.h);
  const factors={feature:quality*(.21*fx+.13*fy),context:.23*stats.retained,
    layers:.095*unit(topDensity/1.05)+.12*unit(bottomDensity/1.08),
    boundary:line?.quality*.32*lineFit||0,density:.12*unit(density/1.45),detail:.045*unit(stats.detail/18),
    exposure:.12*(1-Math.min(1,stats.clipped*2.5)),resolution:-.17*(1-scale),
    shift:-.035*Math.abs(r.x+r.w/2-.5)};
  const motion=grid.motion;
  const motionCoverage=motion?unit(motion.sum(r)/motion.weight):null;
  if(motion){
    const mx=(motion.x-r.x)/r.w,my=(motion.y-r.y)/r.h;
    factors.motion=.23*motionCoverage+.11*inside(mx,.20,.80,.20)*inside(my,.17,.83,.20);
  }
  return {factors,genre:"landscape",people:0,coverage:0,fill:0,margin:0,featureX:px,featureY:py,
    prominence:f.prominence,lineY,reflection:!!line?.reflection,lineQuality:line?.quality||0,motionCoverage,topDensity,bottomDensity,...stats};
}
