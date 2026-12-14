const bounds = {x:0,y:0,w:1,h:1};
const dot = (a,b) => a.reduce((s,v,i)=>s+v*b[i],0);
const sigmoid = n => 1/(1+Math.exp(-Math.min(30,Math.max(-30,n))));
const softmax = values => {
  const max=Math.max(...values),mass=values.map(v=>Math.exp(v-max));
  const sum=mass.reduce((s,v)=>s+v,0);
  return mass.map(v=>v/sum);
};
export function scoreScene(v,spec,displayNames={}) {
  const primary=softmax(spec.primary.w.map((w,i)=>dot(v,w)+spec.primary.b[i]));
  const [landscape,street,architecture,indoor,other]=primary,city=street+architecture;
  const night=sigmoid(dot(v,spec.night.w)+spec.night.b);
  const dining=sigmoid(dot(v,spec.dining.w)+spec.dining.b);
  const station=sigmoid(dot(v,spec.station.w)+spec.station.b);
  const populations={N:landscape,S:street,A:architecture,I:indoor};
  const fineScores=Object.fromEntries(Object.entries(spec.fine).map(([label,vector])=>[label,dot(v,vector)]));
  const labels=new Map([['other',other]]),leading={};
  for(const [group,names] of Object.entries(spec.labels)) {
    const probs=softmax(names.map(k=>fineScores[k]/.027));
    leading[group]=names[probs.indexOf(Math.max(...probs))];
    names.forEach((label,i)=>labels.set(label,(labels.get(label)||0)+populations[group]*probs[i]));
  }
  let sceneLabels=Array.from(labels,([label,score])=>({label,score})).sort((a,b)=>b.score-a.score);
  if(station>=.5) {
    const stations=['train_station/platform','airport_terminal','bus_station/indoor'];
    const label=stations.reduce((a,b)=>fineScores[a]>=fineScores[b]?a:b);
    sceneLabels=[{label,score:station},...sceneLabels.map(r=>({...r,score:r.score*(1-station)}))];
  }
  const eligible=Math.max(landscape,city)>indoor+other;
  const winner=eligible?(landscape>=city?'N':street>=architecture?'S':'A'):(indoor>=other?'I':'O');
  const signal=(key,score)=>({ ...bounds, label:leading[key], evidence:displayNames[leading[key]]||(key==='N'?'自然风景':'城市与建筑'),score});
  return {travelScene:true,sceneLabels:sceneLabels.slice(0,5),dining,night,station,primary,winner,
    nature:winner==='N'?signal('N',landscape):null,
    city:winner==='S'||winner==='A'?signal(winner,city):null};
}
let ready;
export function loadSceneClassifier(displayNames) {
  ready??=Promise.all([
    import('./travel-vision.mjs?edition=109').then(m=>m.loadTravelVision()),fetch(new URL('./travel-scene-head.json',import.meta.url)).then(r=>{
      if(!r.ok)throw Error('旅行场景分类器读取失败');
      return r.json();
    })
  ]).then(([vision,spec])=>{
    if(spec.width!==768||spec.version!==1||spec.primary.w.length!==5)throw Error('旅行场景分类器格式不符');
    return {labels:[],async predict(views){
      const features=await vision.encode(views);
      return features.map(v=>({p:scoreScene(v,spec,displayNames)}));
    }};
  }).catch(e=>{ready=undefined;throw e});
  return ready;
}
