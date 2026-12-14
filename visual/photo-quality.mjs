import {surface} from "./scan-surfaces.mjs?edition=109";
import {selectionAssessment,deliberatePortrait,firstUseMerit} from "./selection-policy.mjs?edition=102";
import {isolatedMuseumDisplay} from "./subject-semantics.mjs?edition=101";
import {confirmedMeal, foregroundInterruption, matchedPreference} from "./photo-pair.mjs?edition=101";
import {backlitScene,eveningComposition,finishAssessment} from "./photo-finish.mjs?edition=101";

const unit=value=>Math.max(0,Math.min(1,value));
const columns=10,rows=8;

// Evaluate edges inside textured patches. A smooth sky or an out-of-focus
// background should not outweigh a sharp ridge or an in-focus subject.
export function focusMap({width,height,data}){
  const count=columns*rows,grad=new Float64Array(count),lap=new Float64Array(count),hits=new Uint32Array(count);
  const luma=new Uint8Array(width*height);
  for(let i=0;i<luma.length;i++)luma[i]=(data[i*4]*2+data[i*4+1]*7+data[i*4+2])/10;
  for(let y=2;y<height-2;y+=2){
    const row=Math.min(rows-1,Math.floor(y*rows/height))*columns;
    for(let x=2;x<width-2;x+=2){
      const i=y*width+x,l=luma[i-1],r=luma[i+1],t=luma[i-width],b=luma[i+width];
      const strength=Math.max(Math.abs(l-r),Math.abs(t-b));
      if(strength<9)continue;
      const tile=row+Math.floor(x*columns/width);
      hits[tile]++;grad[tile]+=strength;
      lap[tile]+=Math.min(125,Math.abs(2*luma[i]-l-r)+Math.abs(2*luma[i]-t-b));
    }
  }
  const minimum=Math.max(4,width*height/count*.005);
  return Uint8Array.from(grad,(g,i)=>{
    if(hits[i]<minimum)return 0;
    return Math.round(255*(.70*unit((lap[i]/g-.15)/.83)+.30*unit((lap[i]/hits[i]-3)/22)));
  });
}

export function regionFocus(tiles,box={x:0,y:0,w:1,h:1}){
  if(!tiles?.length)return undefined;
  const values=[];
  for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
    const x=(i+.5)/columns,y=(j+.5)/rows;
    if(x>=box.x+box.w*.035&&x<=box.x+box.w*.965&&y>=box.y+box.h*.045&&y<=box.y+box.h*.86)
      values.push(tiles[j*columns+i]/255);
  }
  if(!values.length){
    const x=Math.min(columns-1,Math.max(0,Math.floor((box.x+box.w/2)*columns)));
    const y=Math.min(rows-1,Math.max(0,Math.floor((box.y+box.h/2)*rows)));
    return tiles[y*columns+x]/255;
  }
  values.sort((a,b)=>b-a);
  const useful=values.slice(0,Math.max(2,Math.ceil(values.length*.25)));
  return useful.reduce((sum,n)=>sum+n,0)/useful.length;
}

export function cropFocus(tiles,crop,asset){
  return regionFocus(tiles,{x:crop.x/asset.width,y:crop.y/asset.height,w:crop.w/asset.width,h:crop.h/asset.height});
}

// Burned-in title glyphs often share one flat fill and a dark outline across
// a narrow horizontal band. Preserve natural textured areas and small captions.
export function titleBounds({width:w,height:h,data},{maxHeight=.24,coloredOnly=false}={}){
  const count=new Uint32Array(513),colors=new Int16Array(w*h).fill(-1);
  for(let y=Math.max(2,Math.round(h*.14));y<Math.min(h-2,h*.82);y++)for(let x=2;x<w-2;x++){
    const i=y*w+x,k=i*4,r=data[k],g=data[k+1],b=data[k+2],hi=Math.max(r,g,b);
    const lo=Math.min(r,g,b),white=lo>205&&hi-lo<24;
    if(hi<138||hi-lo<75&&!white)continue;
    const dark=j=>Math.max(data[j],data[j+1],data[j+2])<76;
    if(![k-8,k+8,k-8*w,k+8*w,k-4*w+4,k+4*w-4].some(dark))continue;
    // A JPEG can spread the fill colour of one letter across neighbouring
    // 16-level bins. Use broader bins, then require consistent glyph geometry.
    const bin=white?512:(r>>5)*64+(g>>5)*8+(b>>5);colors[i]=bin;count[bin]++;
  }
  for(let bin=0;bin<count.length;bin++){
    if(coloredOnly&&bin===512)continue;
    if(count[bin]<Math.max(16,(bin===512?.0045:.0026)*w*h))continue;
    const xx=[],yy=[];
    for(let i=0;i<colors.length;i++)if(colors[i]===bin){xx.push(i%w);yy.push(Math.floor(i/w));}
    xx.sort((a,b)=>a-b);
    const n=xx.length,left=xx[Math.floor(n*.025)]/w,right=xx[Math.floor(n*.975)]/w;
    const top=yy[Math.floor(n*.025)]/h,bottom=yy[Math.floor(n*.975)]/h;
    if(right-left>(bin===512?.43:.31)&&bottom-top>.041&&bottom-top<maxHeight&&
        new Set(xx).size>.13*w)return {x:left,y:top,w:right-left,h:bottom-top};
  }
  return null;
}

export function visibleCoverage(box,crop,asset){
  const left=Math.max(0,box.x*asset.width),top=Math.max(0,box.y*asset.height);
  const right=Math.min(asset.width,(box.x+box.w)*asset.width),bottom=Math.min(asset.height,(box.y+box.h)*asset.height);
  const w=Math.max(0,Math.min(right,crop.x+crop.w)-Math.max(left,crop.x));
  const h=Math.max(0,Math.min(bottom,crop.y+crop.h)-Math.max(top,crop.y));
  return w*h/Math.max(1,(bottom-top)*(right-left));
}

// A pasted face sticker often has a sharp rectangular boundary. Search for four
// matching sides around the detected head. A single skyline, hat brim or window
// edge is insufficient. Side lengths are measured in source pixels.
export function boxedOverlay(pixels,head){
  const {width,height,data}=pixels;
  const span=Math.max(head.w*width,head.h*height);
  if(span<14)return false;
  const cx=(head.x+head.w/2)*width,cy=(head.y+head.h/2)*height;
  const xMin=Math.max(2,Math.floor(cx-span*1.55)),xMax=Math.min(width-3,Math.ceil(cx+span*1.55));
  const yMin=Math.max(2,Math.floor(cy-span*1.55)),yMax=Math.min(height-3,Math.ceil(cy+span*1.70));
  const half=Math.max(3,Math.round(span*.23));
  if(cx-half<xMin||cx+half>xMax||cy-half<yMin||cy+half>yMax)return false;
  function edgeRate(pos,start,end,vertical){
    let edges=0,count=0;
    const stride=vertical?4:4*width;
    for(let i=Math.ceil(start);i<=Math.floor(end);i++){
      const at=4*(vertical?i*width+pos:pos*width+i);
      // Compare both immediate neighbours. At a pasted edge this step is
      // stronger than either of the adjacent within-region changes.
      let jump=0,inner=0;
      for(let k=at;k<at+3;k++){
        jump=Math.max(jump,Math.abs(data[k+stride]-data[k-stride]));
        inner=Math.max(inner,Math.abs(data[k-2*stride]-data[k-stride]),Math.abs(data[k+2*stride]-data[k+stride]));
      }
      if(jump>28&&jump>inner*1.25)edges++;
      count++;
    }
    return edges/Math.max(1,count);
  }
  function sides(lo,hi,start,end,vertical){
    const hits=[];
    for(let p=Math.ceil(lo);p<=Math.floor(hi);p++){
      const score=edgeRate(p,start,end,vertical);
      if(score>.34)hits.push({p,score});
    }
    return hits.sort((a,b)=>b.score-a.score).slice(0,5);
  }
  const left=sides(xMin,cx-half,cy-half,cy+half,true),right=sides(cx+half,xMax,cy-half,cy+half,true);
  const top=sides(yMin,cy-half,cx-half,cx+half,false),bottom=sides(cy+half,yMax,cx-half,cx+half,false);
  function printedFill(left,top,right,bottom,requirePale){
    let flat=0,pale=0,ink=0,count=0;
    for(let y=top+2;y<bottom-1;y+=2)for(let x=left+2;x<right-1;x+=2){
      const i=4*(y*width+x);
      const light=k=>Math.max(data[k],data[k+1],data[k+2]);
      const value=light(i),across=light(i+4),below=light(i+4*width);
      if(value>170&&Math.abs(value-across)+Math.abs(value-below)<17){
        flat++;
        if(Math.min(data[i],data[i+1],data[i+2])>155&&value-Math.min(data[i],data[i+1],data[i+2])<50)pale++;
      }
      if(value<110&&Math.max(across,below,light(i-4),light(i-4*width))-value>80)ink++;
      count++;
    }
    return flat>.20*count&&(!requirePale||pale>.12*count)&&ink>.006*count;
  }
  function graphic(l,t,r,b){
    if(r-l<12||b-t<12||(r-l)/(b-t)<.65||(r-l)/(b-t)>1.55)return false;
    const edges=[edgeRate(l,t+1,b-1,true),edgeRate(r,t+1,b-1,true),
      edgeRate(t,l+1,r-1,false),edgeRate(b,l+1,r-1,false)].sort((a,b)=>a-b);
    const strength=edges.reduce((s,v)=>s+v,0),fullFrame=edges[0]>.42&&strength>2.55;
    return (fullFrame||edges[1]>.42&&edges[3]>.68&&strength>2.12)&&printedFill(l,t,r,b,!fullFrame);
  }
  for(const a of left)for(const b of right)for(const t of top)for(const d of bottom){
    if(graphic(a.p,t.p,b.p,d.p))return true;
  }
  // A sticker can itself fool the face detector. Locate contiguous light
  // printed regions around the upper body and examine their actual boundary.
  const cols=Math.floor((xMax-xMin)/2)+1,rows=Math.floor((yMax-yMin)/2)+1;
  const paper=new Uint8Array(cols*rows),queue=new Int32Array(cols*rows);
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const k=4*((yMin+2*y)*width+xMin+2*x),lo=Math.min(data[k],data[k+1],data[k+2]);
    paper[y*cols+x]=Number(lo>172&&Math.max(data[k],data[k+1],data[k+2])-lo<56);
  }
  for(let i=0;i<paper.length;i++){
    if(!paper[i])continue;
    let start=0,end=1,l=cols,t=rows,r=0,b=0;
    queue[0]=i;paper[i]=0;
    while(start<end){
      const j=queue[start++],x=j%cols,y=Math.floor(j/cols);
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
      if(x>0&&paper[j-1]){paper[j-1]=0;queue[end++]=j-1;}
      if(x+1<cols&&paper[j+1]){paper[j+1]=0;queue[end++]=j+1;}
      if(y>0&&paper[j-cols]){paper[j-cols]=0;queue[end++]=j-cols;}
      if(y+1<rows&&paper[j+cols]){paper[j+cols]=0;queue[end++]=j+cols;}
    }
    if(end<30||end<.18*(r-l+1)*(b-t+1))continue;
    l=xMin+2*l;r=xMin+2*r;t=yMin+2*t;b=yMin+2*b;
    if(r-l<span*.40||b-t<span*.40||Math.abs((l+r)/2-cx)>.85*span||Math.abs((t+b)/2-cy)>.85*span)continue;
    for(const pad of [0,1,2])if(graphic(Math.max(2,l-pad),Math.max(2,t-pad),Math.min(width-3,r+pad),Math.min(height-3,b+pad)))return true;
  }
  return false;
}

export function focusReader(){
  const canvas=surface(),ctx=canvas.getContext("2d",{willReadFrequently:true,alpha:false});
  return (image,rect)=>{
    const scale=Math.min(1,640/Math.max(rect.w,rect.h)),w=Math.max(1,Math.round(rect.w*scale)),h=Math.max(1,Math.round(rect.h*scale));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;ctx.imageSmoothingQuality="high";}
    ctx.drawImage(image,rect.x,rect.y,rect.w,rect.h,0,0,w,h);
    return focusMap(ctx.getImageData(0,0,w,h));
  };
}

// Measure readable detail in illuminated parts of a night scene. A dark sky
// is not a damaged highlight. Borders are excluded so subtitles and corner
// watermarks cannot by themselves establish a usable illuminated subject.
export function nightExposure(grid,crop,asset){
  const {luma,width,height}=grid;
  const left=Math.max(1,Math.floor((crop.x+.06*crop.w)*width/asset.width));
  const right=Math.min(width-1,Math.ceil((crop.x+.94*crop.w)*width/asset.width));
  const top=Math.max(1,Math.floor((crop.y+.12*crop.h)*height/asset.height));
  const bottom=Math.min(height-1,Math.ceil((crop.y+.86*crop.h)*height/asset.height));
  const levels=[],cells=new Uint16Array(24),totals=new Uint16Array(24);
  let count=0,lit=0,highlights=0,edge=0;
  for(let y=top;y<bottom;y+=2)for(let x=left;x<right;x+=2){
    const i=y*width+x,value=luma[i];
    const cell=Math.min(3,Math.floor(4*(y-top)/Math.max(1,bottom-top)))*6+
      Math.min(5,Math.floor(6*(x-left)/Math.max(1,right-left)));
    count++;totals[cell]++;highlights+=Number(value>247);
    if(value<24||value>247)continue;
    lit++;cells[cell]++;levels.push(value);
    edge+=Math.min(80,Math.abs(4*value-luma[i-1]-luma[i+1]-luma[i-width]-luma[i+width]));
  }
  levels.sort((a,b)=>a-b);
  const range=lit?(levels[Math.floor((lit-1)*.90)]-levels[Math.floor((lit-1)*.10)])/255:0;
  const detail=edge/Math.max(1,lit),litFraction=lit/Math.max(1,count),highlightFraction=highlights/Math.max(1,count);
  const occupied=Array.from(cells,(v,i)=>v>Math.max(2,totals[i]*.08));
  const rows=new Set(),cols=new Set();occupied.forEach((v,i)=>{if(v){rows.add(Math.floor(i/6));cols.add(i%6);}});
  const readable=litFraction>=.035&&range>=.18&&detail>=5&&rows.size>=2&&cols.size>=3&&highlightFraction<.10;
  return {readable,litFraction,highlightFraction,range,detail};
}

export function eligibleCandidate(p,verifiedFocus){
  if(!p||p.genre==="unlocated"||p.portraitProof?.incidental||p.portraitProof?.damaged||p.titleOverlay||p.blur>=.72)return false;
  const night=(p.genre==="landscape"||p.genre==="city")&&p.lightingVerified;
  const readableNight=night&&p.nightExposure?.readable;
  const exposure=readableNight?p.nightExposure.highlightFraction:p.clipped;
  if(exposure>(readableNight ? .10 : night ? .55 : .36)||p.detail<(night ? 1 : 1.4)||p.quality<(readableNight ? .22 : night ? .30 : .43))return false;
  if(p.genre==="portrait"){
    if(p.portraitProof?.accepted===false||p.subjectFit<.5||p.headFit<.9||p.edgeCuts)return false;
    const proof=p.portraitProof;
    if(proof&&!proof.environmental&&!proof.face&&(proof.peers>0||proof.merit<.50))return false;
  }
  return (verifiedFocus??p.focus??1)>=(night ? .22 : .29);
}

export function publishable(p,verifiedFocus){
  if(!eligibleCandidate(p,verifiedFocus)||p.candidateOnly||p.genre==="other"||p.confidence<.33)return false;
  if(isolatedMuseumDisplay(p))return false;
  const q=selectionAssessment(p);
  if(!q)return legacyPublishable(p,verifiedFocus);
  if(p.genre==="portrait"&&!deliberatePortrait(p,q))return false;
  if(p.genre==="portrait"&&p.portraitProof?.environmental&&!p.portraitProof.face&&p.bodyFit<.85)return false;
  if(p.genre==="food"&&(p.foodFit<.86||p.foodFill<.06||p.foodFill>1.15))return false;
  if(p.trafficForeground||foregroundInterruption(p))return false;
  // Shared calibrated assessment applies to every topic. A recognized dish
  // or face does not exempt a damaged composition from rejection.
  return q.bad<=.45;
}
function legacyPublishable(p,verifiedFocus){
  if(!eligibleCandidate(p,verifiedFocus)||p.candidateOnly||p.genre==="other"||p.confidence<.33)return false;
  const v=p.editorial,source=p.sourceEditorial;
  if(v&&(v.title>.82||source?.title>.85&&v.title>.46))return false;
  if(v?.title>=.68&&source?.title>=.52&&(p.genre==="portrait"||v.title>.74))return false;
  if(Number.isFinite(v?.scenicKeep)&&foregroundInterruption(p))return false;
  const verifiedMeal=confirmedMeal(p);
  const portrait=deliberatePortrait(p,selectionAssessment(p));
  if(!portrait&&!verifiedMeal&&v?.albumReject>.58&&v.albumKeep<.40)return false;
  if(p.overview&&p.genre==="portrait"){
    const m=p.portraitProof;
    if(!m?.accepted||!m.stable||m.closed||m.damaged||!(m.face||m.environmental||portrait))return false;
    if(m.environmental&&!m.face&&p.bodyFit<.85)return false;
    if(v?.portraitCrop<.30&&source?.portraitCrop-v.portraitCrop>.13)return false;
    if(!portrait&&v?.portraitIntent<.40&&v.albumKeep<.49&&!(m.environmental&&!m.face))return false;
    if(m.environmental&&!m.face&&v?.landscape>.75&&p.sceneObjects?.filter(b=>b.label==="person").every(b=>
      b.y>.60&&b.y+b.h>.95&&b.w*b.h<.09)&&p.sceneObjects.some(b=>b.label==="person"))return false;
  }
  if(p.genre==="food"&&(p.foodFit<.86||p.foodFill<.06||p.foodFill>1.15))return false;
  if(!v)return true;
  const frame=finishAssessment(p);
  if(!portrait&&!verifiedMeal&&frame&&frame.reject>.54&&frame.keep<.42)return false;
  if(frame&&frame.highTone<.20&&frame.peak<.36&&frame.horizontalDetail<.035)return false;
  if(frame&&p.genre==="food"&&frame.warmArea>.92&&frame.peak<.58&&v.reject>.18)return false;
  if(p.genre==="landscape"&&p.trafficForeground)return false;
  if(frame&&Number.isFinite(v.scenicKeep)){
    const boats=p.sceneObjects?.filter(b=>b.label==="boat"&&b.score>.46)??[];
    if(p.genre==="landscape"&&boats.length&&boats.every(b=>b.w*b.h<.012)&&
       frame.horizontalDetail<.057&&v.landmarkIntent<.53&&Math.max(v.sunset,v.night)<.55&&
       !p.sceneObjects.some(b=>b.label!=="boat"&&b.w*b.h>.025))return false;
    if(p.genre==="city"&&frame.highTone<.33&&frame.peak<.51&&frame.range<.25&&v.emptyView>.32&&
       Math.max(v.sunset,v.night)<.46)return false;
  }
  if(p.genre==="detail"&&p.detailSubject&&v.rating<4.20&&v.placeIntent<.56&&p.sceneObjects?.some(b=>
    ["dog","cat","horse","cow","sheep","giraffe","zebra"].includes(b.label)&&b.y+b.h>.94&&b.w*b.h>.12))return false;
  if(!portrait&&v.reject>.78&&v.keep<.28)return false;
  if(p.genre==="food"&&(v.food<.17||v.foodCrop<.30&&source?.foodCrop-v.foodCrop>.12||v.foodIntent<.27&&v.food<.55))return false;
  if(p.genre==="documentary"&&(v.documentary<(p.action ? .18 : .29)&&!(v.topicDocumentary>.72)||v.keep<.22))return false;
  if(p.genre==="detail"&&((!p.detailSubject&&v.detail<.45)||v.keep<.50))return false;
  return true;
}

export function editorialMerit(p){
  if(!publishable(p))return null;
  const q=selectionAssessment(p);
  return q?firstUseMerit(p,q.score):baseEditorialMerit(p);
}
function baseEditorialMerit(p){
  if(!publishable(p)||p.sourceRating!=null&&p.sourceRating<3.3&&p.quality<.72)return null;
  const aesthetic=unit(((p.editorial?.rating??p.sourceRating??4.3)-3.35)/2.45);
  const composition=unit(((p.composition??p.score??.85)-.45)/.93);
  const portrait=p.genre==="portrait"?(p.portraitProof?.merit??.5)-.5:0;
  const base=.27*(p.quality??.64)+.25*composition+.20*aesthetic+.10*(p.confidence??.65)+
    .06*unit((p.detail??8)/15)+.12*(p.focus??.55)+.32*portrait-.12*(p.clipped||0)-.19*(p.blur||0);
  const v=p.editorial;
  if(!v)return base;
  const topic=v[p.genre]??.5;
  const framing=p.genre==="portrait"?v.portraitCrop:p.genre==="food"?v.foodCrop:undefined;
  const light=p.genre==="landscape"||p.genre==="city"?Math.max(v.sunset,v.night):0;
  const finish=v.finish??v.keep;
  const plate=p.genre==="food"&&p.foodFill!=null?unit((.20-p.foodFill)/.15):0;
  const traffic=p.genre==="city"&&p.sceneObjects?.some(b=>["car","truck","bus"].includes(b.label)&&b.y+b.h>.82&&b.w*b.h>.07);
  const photography=.43*base+.17*v.keep+.19*finish+.11*aesthetic+.05*topic+.05*(1-v.reject)
    +.075*((framing??.5)-.5)+.035*light-.065*plate-.065*Number(!!traffic)
    +.035*Number(p.genre==="documentary"&&p.action);
  if(!Number.isFinite(v.albumKeep))return photography;
  const intent=({portrait:v.portraitIntent,food:v.foodIntent,documentary:v.storyIntent,detail:v.detailIntent,
    city:v.landmarkIntent,landscape:v.placeIntent})[p.genre]??.5;
  const semantic=.56*photography+.28*v.albumKeep+.09*(1-v.albumReject)+.07*intent;
  const frame=finishAssessment(p);
  if(!frame)return semantic;
  const completeDish=p.genre==="food"&&p.foodFit>=.94&&p.foodFill>=.16&&v.food>.65&&v.foodIntent>.48;
  const intactPortrait=p.genre==="portrait"&&p.bodyFit>.91&&p.portraitProof?.environmental;
  const narrow=p.genre==="landscape"&&p.sourceFraction<.53;
  const flatScenery=p.genre==="landscape"&&frame.range<.27&&frame.horizontalDetail<.036&&frame.peak<.70;
  const dishBonus=completeDish ? .07*unit((p.foodFill-.15)/.16) : 0;
  const motionSoftened=p.genre==="landscape"&&p.blur>.42&&frame.horizontalDetail<.035;
  const rank=.44*semantic+.43*frame.keep+.13*(1-frame.reject)+dishBonus+
    .035*Number(!!intactPortrait)-.055*Number(narrow)+.045*Number(!!p.lightingVerified)*light;
  const prior=backlitScene(p,frame)?Math.max(rank,.43+.33*v.finish+.035*Math.min(1,frame.range)):
    rank-.052*Number(flatScenery)-.042*Number(motionSoftened);
  const judged=matchedPreference(p);
  if(!judged)return prior;
  const risk=.58*v.pairReject+.42*judged.reject;
  const selection=.40*v.pairKeep+.22*judged.keep+.18*(1-risk)+.20*prior;
  if(confirmedMeal(p)){
    const fill=unit((p.foodFill-.055)/.19)*unit((1.24-p.foodFill)/.38);
    const plated=.34*v.plateKeep+.18*(1-v.plateReject)+.14*v.foodCrop+.11*fill+.11*p.focus+.12*prior;
    const intact=p.foodFit>=.95&&p.foodFill>=.11&&p.foodFill<=.90;
    const clear=intact ? .09*unit((v.foodIntent-.27)/.34)*unit((.53-v.plateReject)/.31) : 0;
    return .74*plated+.26*selection+clear;
  }
  if(eveningComposition(p,frame)&&risk<.52){
    const exposed=.50*prior+.30*v.finish+.12*(1-v.reject)+.08*(p.focus??.5);
    return Math.max(selection,exposed);
  }
  if(p.genre==="landscape"&&Number.isFinite(v.scenicKeep)){
    const scenic=.42*selection+.35*v.scenicKeep+.13*(1-v.scenicReject)+.10*prior;
    const weak=unit((v.emptyView-.50)/.36)*unit((.65-v.scenicKeep)/.28);
    return scenic-.11*weak-.07*unit((v.roadObstruction-.46)/.31);
  }
  if(backlitScene(p,frame)&&risk<.47)return Math.max(selection,.76*selection+.24*prior);
  return selection;
}
