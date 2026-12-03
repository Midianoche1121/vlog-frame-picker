import {finishCoefficients as model} from "./photo-finish-coefficients.mjs?edition=101";

const cache=new WeakMap();
const mean=a=>a.reduce((sum,v)=>sum+v,0)/a.length;
const deviation=(a,m)=>Math.sqrt(Math.max(0,mean(a.map(v=>(v-m)**2))));

// The on-device color signature samples the actual finished crop on a 10 × 12 grid.
// This retains where contrast and color fall, which the global recognition vector discards.
export function finishAssessment(p){
  if(cache.has(p))return cache.get(p);
  const v=p.editorial,s=p.signature,c=p.crop;
  if(!v||s?.length!==360||!c?.h||!model.keys.every(k=>Number.isFinite(v[k])))return null;
  const l=[],sat=[],dx=[],dy=[],edge=[],center=[],centerColor=[],centerEdge=[];
  const top=[],bottom=[],horizontalBalance=[],layers=Array(10).fill(0);
  let clipped=0,warmSky=0,warmArea=0;
  for(let y=0;y<12;y++)for(let x=0;x<10;x++){
    const i=10*y+x,k=3*i,r=s[k]/255,g=s[k+1]/255,b=s[k+2]/255;
    const light=.21*r+.72*g+.07*b,color=Math.max(r,g,b)-Math.min(r,g,b);
    l.push(light);sat.push(color);if(light>.92||light<.055)clipped++;
    if(y<5)warmSky+=(r-b)/50;
    if(r-b>.24)warmArea++;
    const h=x?Math.abs(light-l[i-1]):0,d=y?Math.abs(light-l[i-10]):0;
    if(x)dx.push(h);if(y)dy.push(d);
    edge.push(h+d);
    if(x>=2&&x<8&&y>=3&&y<9)centerEdge.push(h+d);
    if(y>=9)bottom.push(h+d);if(y<3)top.push(h+d);
    if(y>=2&&y<5)layers[x]+=light/3;if(y>=8&&y<11)layers[x]-=light/3;
    if(x>=5)horizontalBalance.push(Math.abs(light-l[10*y+9-x]));
    if(x>=3&&x<7&&y>=4&&y<9){center.push(light);centerColor.push(color);}
  }
  const lum=mean(l),chroma=mean(sat);
  const spatial=[Math.log(c.w/c.h),lum,deviation(l,lum),chroma,deviation(sat,chroma),
    mean(dx),mean(dy),deviation(edge,mean(edge)),mean(centerEdge),mean(bottom),mean(top),
    mean(layers.map(Math.abs)),mean(horizontalBalance),clipped/120,mean(center)-lum,mean(centerColor)-chroma];
  const features=[...model.keys.map(k=>v[k]),...spatial];
  const predict=head=>1/(1+Math.exp(-features.reduce((sum,n,i)=>sum+head.w[i]*n,head.b)));
  const tones=l.slice().sort((a,b)=>a-b);
  const assessment={keep:predict(model.keep),reject:predict(model.reject),
    highTone:tones[107],range:tones[107]-tones[12],peak:tones[119],warmSky,warmArea:warmArea/120,
    horizontalDetail:mean(dx),skyContrast:mean(l.slice(0,50))-mean(l.slice(-40))};
  cache.set(p,assessment);return assessment;
}

// Backlit places often score poorly on uniform exposure. Look for an intact
// travel view, warm sky and a visible silhouette at the same time.
export function backlitScene(p,frame){
  const v=p.editorial;
  return !!(frame&&v&&["city","landscape"].includes(p.genre)&&p.sourceFraction>.62&&frame.range>.54&&
    frame.warmSky>.085&&frame.skyContrast>.10&&v.finish>.68&&
    Math.max(v.sunset,p.sourceEditorial?.sunset??0)>.27&&v.reject<.52);
}

export function eveningComposition(p,frame){
  const v=p.editorial;
  if(!frame||!Number.isFinite(v?.scenicKeep)||!["landscape","city"].includes(p.genre))return false;
  if(backlitScene(p,frame))return true;
  return !!p.lightingVerified&&p.sourceFraction>.62&&v.night>.52&&p.sourceEditorial?.night>.43&&
    v.finish>.62&&v.reject<.36&&frame.peak>.35&&frame.horizontalDetail>.028;
}
