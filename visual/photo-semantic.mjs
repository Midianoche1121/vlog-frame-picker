import {surface} from "./scan-surfaces.mjs?edition=109";
import {readTensor} from "./scan-scheduling.mjs?edition=108";
import {loadFoodPrior} from './food-prior.mjs'
// Self-hosted photo semantics. Rows are returned only for categories with positive visual evidence.
import {tensorRuntime} from './model.mjs?edition=109'
import {loadSceneClassifier} from './scene-classifier.mjs?edition=109'
const modelURL = (name) => new URL('./vendor/scene-semantic/' + name, import.meta.url)
const networkModels=new Map(), pieces=new Map()
async function localFile(name, binary=false, expected) {
  for(let attempt=0;attempt<2;attempt++){
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000)
    try{
      const response=await fetch(modelURL(name),{signal:controller.signal,cache:attempt?'reload':'default'})
      if(!response.ok)throw Error('视觉模型资源未能下载')
      if(!binary)return await response.json()
      const bytes=await response.arrayBuffer()
      if(expected){
        if(bytes.byteLength!==expected.length)throw Error('模型文件下载不完整')
        if(globalThis.crypto?.subtle){
          const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
          if(Array.from(digest,v=>v.toString(16).padStart(2,'0')).join('')!==expected.sha256)throw Error('模型文件校验失败')
        }
      }
      return bytes
    }catch(error){if(attempt)throw error}
    finally{clearTimeout(timeout)}
  }
}
async function loadNet(tf, name) {
  const weights=localFile('food.bin',true,{length:1331184,sha256:'348f5ed91f27fd234dfd5d480dce9d7e41c0f8b34da3905f9a92895d041f185b'})
  const [spec, bytes] = await Promise.all([localFile(name + '.json'), weights])
  const kernels = []
  try {
    for (const item of spec.weights) {
      const {shape, depthwise} = item
      const length = shape.reduce((n, x) => n * x, 1)
      const channels = depthwise ? shape[2] : shape[3]
      const quantized = new Int8Array(bytes, item.kernel, length)
      const scales = new Float32Array(bytes, item.scale, channels)
      const float = new Float32Array(length)
      for (let i = 0; i < length; i++) float[i] = quantized[i] * scales[i % channels]
      kernels.push({w: tf.tensor4d(float, shape), b: tf.tensor1d(new Float32Array(bytes, item.bias, channels)), depthwise})
    }
  } catch (error) {
    for (const {w,b} of kernels) { w.dispose(); b.dispose() }
    throw error
  }
  const prior=name==='food'?await loadFoodPrior(tf,localFile).catch(()=>null):null
  const totalUses = new Map()
  for (const op of spec.ops) {
    for (const key of [op.input, op.right]) if (key !== undefined) totalUses.set(key, (totalUses.get(key) ?? 0) + 1)
  }
  function forward(pixels, pooledOnly = false, summaries = null) {
    const uses = new Map(totalUses)
    let input = pixels.toFloat()
    if (name === 'food' || name === 'scene') input = input.div(255).sub(tf.tensor1d([.485,.456,.406])).div(tf.tensor1d([.229,.224,.225]))
    const values = new Map([[spec.input, input]])
    let output, pooled
    for (const o of spec.ops) {
      const x = values.get(o.input)
      if (pooledOnly && o.type === 'head') return x.mean([1,2])
      if(prior && o.type==='head')pooled=x.mean([1,2])
      output = tf.tidy(() => {
        let y
        switch (o.type) {
          case 'conv':
          case 'head': {
            const kernel = kernels[o.weight]
            const source = o.inputScale ? x.mul(o.inputScale) : x
            y = kernel.depthwise
              ? tf.depthwiseConv2d(source, kernel.w, o.stride, o.pad)
              : tf.conv2d(source, kernel.w, o.stride, o.pad)
            y = y.add(kernel.b)
            break
          }
          case 'add': y = x.add(o.right === undefined ? o.constant : values.get(o.right)); break
          case 'mul': y = x.mul(o.right === undefined ? o.constant : values.get(o.right)); break
          case 'mean': y = x.mean([1,2], true); break
          case 'swish': y = x.mul(x.add(3).clipByValue(0,6)).div(6); break
          case 'pad': y = tf.pad(x, [[0,0],[o.size,o.size],[o.size,o.size],[0,0]]); break
          case 'pool': y = tf.maxPool(x, o.size, o.stride, 'valid'); break
          default: throw new Error('模型含未支持的图像操作')
        }
        if (o.activation === 1) return y.relu()
        if (o.activation === 3) return y.clipByValue(0,6)
        return y
      })
      if (summaries && [5,8,17,33,47,59].includes(o.out)) {
        const moments = tf.moments(output, [1,2])
        for (const stat of [moments.mean, moments.variance.maximum(0).sqrt()]) {
          summaries.push(stat.div(stat.square().sum(1,true).sqrt().maximum(1e-8)))
        }
      }
      values.set(o.out, output)
      for (const key of [o.input,o.right]) {
        if (key === undefined) continue
        const left = uses.get(key) - 1; uses.set(key, left)
        if (!left) { values.get(key).dispose(); values.delete(key) }
      }
    }
    return {output,pooled}
  }
  return {
    labels: spec.labels,
    async pooled(views, multiscale) {
      const {features, texture} = tf.tidy(() => {
        const summaries = multiscale ? [] : null
        const pixels = tf.stack(views.map(view => tf.browser.fromPixels(view, 3)))
        const features = forward(pixels, true, summaries)
        return summaries ? {features,texture:tf.concat(summaries,1)} : {features}
      })
      try {
        const [pooled, details] = await Promise.all([readTensor(features),readTensor(texture)])
        return multiscale ? {pooled,texture:details} : pooled
      } finally { features.dispose(); texture?.dispose() }
    },
    async predict(views, heat) {
      const data = tf.tidy(() => {
        const input = tf.stack(views.map(c => tf.browser.fromPixels(c,3)))
        const {output,pooled} = forward(input)
        const base=tf.softmax(output.mean([1,2]))
        return {p: prior?prior.predict(pooled,base):base, maps: heat ? output : null}
      })
      try {
        const [probabilities, activations] = await Promise.all([readTensor(data.p), readTensor(data.maps)])
        const channels = data.p.shape[1]
        const size = data.maps?.shape[1] || 0
        return views.map((_, i) => ({p: probabilities.subarray(i*channels,(i+1)*channels), maps:activations?.subarray(i*size*size*channels,(i+1)*size*size*channels),size}))
      } finally { data.p.dispose(); data.maps?.dispose() }
    },
    dispose() { prior?.dispose(); for (const {w,b} of kernels) { w.dispose(); b.dispose() } }
  }
}
const placeNames = {
  'forest_path':'林间小径','forest_road':'林间道路','forest/broadleaf':'阔叶林','rainforest':'密林','bamboo_forest':'竹林',
  'field_road':'田间小路','field/wild':'野外草地','field/cultivated':'田野','mountain_path':'山间小路','mountain':'山地','mountain_snowy':'雪山',
  'pasture':'牧场','hayfield':'草场','cliff':'山崖','beach':'海滩','coast':'海岸','ocean':'海面','lake/natural':'湖泊','valley':'山谷','waterfall':'瀑布',
  'watering_hole':'水边风景','swimming_hole':'天然水潭','park':'公园','creek':'溪流','glacier':'冰川','snowfield':'雪原',
  'church/indoor':'教堂室内','church/outdoor':'教堂外观','tower':'塔楼','mosque/outdoor':'清真寺外观','temple/asia':'寺庙建筑',
  'alley':'街巷','street':'城市街道','medina':'老城街巷','plaza':'城市广场','embassy':'城市建筑','residential_neighborhood':'街区',
  'crosswalk':'街口','shopfront':'街边店面','general_store/outdoor':'街边店面','inn/outdoor':'旅店外观','chalet':'山间小屋','cabin/outdoor':'林间木屋','castle':'城堡','palace':'宫殿','museum/outdoor':'博物馆外观','building_facade':'建筑立面',
  'apartment_building/outdoor':'住宅建筑','skyscraper':'高楼','bridge':'桥梁','canal/urban':'城中河道','courtyard':'庭院','downtown':'市中心','village':'村落'
}
const natural = new Set(('badlands bamboo_forest beach botanical_garden butte canal/natural canyon cliff coast corn_field creek crevasse desert/sand desert/vegetation desert_road farm field/cultivated field/wild field_road forest/broadleaf forest_path forest_road glacier grotto hayfield hot_spring ice_floe ice_shelf iceberg islet lagoon lake/natural marsh mountain mountain_path mountain_snowy ocean orchard pasture pond rainforest rice_paddy river rock_arch ski_slope snowfield swamp tundra valley vineyard volcano waterfall wave wheat_field watering_hole swimming_hole tree_farm japanese_garden formal_garden zen_garden park').split(' '))
const urban = new Set(('alley amphitheater apartment_building/outdoor aqueduct arch atrium/public bazaar/outdoor bridge building_facade canal/urban castle church/indoor church/outdoor courthouse courtyard crosswalk downtown doorway/outdoor embassy fountain harbor hotel/outdoor library/outdoor lighthouse mansion mausoleum medina mosque/outdoor museum/outdoor office_building pagoda palace plaza promenade residential_neighborhood ruin shopfront skyscraper street synagogue/outdoor temple/asia tower viaduct village').split(' '))
const edibleSetting = new Set(('bakery/shop dining_room dining_hall coffee_shop restaurant cafeteria delicatessen restaurant_patio restaurant_kitchen food_court fastfood_restaurant diner/outdoor ice_cream_parlor sushi_bar pizzeria market/indoor kitchen candy_store butchers_shop').split(' '))
for(const label of ['general_store/outdoor','inn/outdoor','cabin/outdoor','chalet','hunting_lodge/outdoor','motel'])urban.add(label)
const extent = {x:0,y:0,w:1,h:1}
export function placeGroups(output,labels) {
  if(output?.travelScene)return output
  const ordered = Array.from(output,(score,id) => ({label:labels[id],score})).sort((a,b) => b.score-a.score)
  function group(set, fallback, threshold) {
    const rows = ordered.slice(0,8).filter(r => set.has(r.label))
    if (!rows.length) return null
    const score = rows.reduce((sum,r) => sum+r.score, 0)
    if (score < threshold || rows[0].score < .09) return null
    if (!set.has(ordered[0].label) && !(rows.length>=2 && score>=.44 && rows[0].score>=ordered[0].score*.65))return null
    return {...extent,label:rows[0].label,evidence:placeNames[rows[0].label] || fallback,score}
  }
  const city=group(urban,'城市建筑',.33),nature=group(natural,'自然风景',.33)
  return {city:city&&(!nature||city.score>=nature.score)?city:null,nature:nature&&(!city||nature.score>city.score)?nature:null,
    sceneLabels:ordered.slice(0,5),dining:ordered.slice(0,7).reduce((sum,r)=>sum+(edibleSetting.has(r.label)?r.score:0),0)}
}
const whole = [0,0,1,1], lower = [.07,.48,.93,1], middle = [.18,.18,.82,.84]
const servingItems = new Set(['bowl','plate','fork','knife','spoon','chopsticks','dining table'])
const indoorItems = new Set([...servingItems,'cup','wine glass','laptop','keyboard','mouse','tv','book','cell phone','bed','couch','microwave','oven','refrigerator'])
function objectContext(objects,[left,top,right,bottom]){
  const area=(right-left)*(bottom-top)
  let tableware=false,foreground=false
  for(const object of objects){
    if(object.score<.45||!indoorItems.has(object.label))continue
    const w=Math.max(0,Math.min(right,object.x+object.w)-Math.max(left,object.x))
    const h=Math.max(0,Math.min(bottom,object.y+object.h)-Math.max(top,object.y))
    const coverage=w*h/area
    if(servingItems.has(object.label)&&coverage>(object.label==='dining table' ? .25 : .018))tableware=true
    if(coverage>.30)foreground=true
  }
  return {tableware,foreground}
}
const outdoorViews=new Set('balcony/exterior balcony/interior swimming_pool/outdoor lock_chamber highway picnic_area patio promenade boat_deck boardwalk pier driveway campsite wind_farm windmill ski_resort corral yard'.split(' '))
function regionsWithin(rects,{x,y,w,h}){
  return rects.map(([left,top,right,bottom])=>[x+w*left,y+h*top,x+w*right,y+h*bottom])
}
function viewsFor(source, rects) {
  const width = source.videoWidth || source.naturalWidth || source.displayWidth || source.width
  const height = source.videoHeight || source.naturalHeight || source.displayHeight || source.height
  if (!(width > 0 && height > 0)) throw new Error('当前画面还没有读到视频像素')
  return rects.map(([x,y,r,b]) => {
    const view = surface()
    view.width = view.height = 224
    view.getContext('2d',{alpha:false}).drawImage(source,width*x,height*y,width*(r-x),height*(b-y),0,0,224,224)
    return view
  })
}
function foodFocus(result, box) {
  const {size, maps} = result
  const k = result.p.length
  const strength = Array.from({length:size*size}, (_,i) => maps[i*k+1] - maps[i*k])
  const sorted = [...strength].sort((a,b)=>a-b)
  const floor = sorted[Math.floor(sorted.length*.73)]
  let mass=0, sx=0, sy=0, sx2=0, sy2=0
  for (let i=0; i<strength.length; i++) {
    const v = Math.max(0,strength[i]-floor)
    const x = (i%size+.5)/size, y=(Math.floor(i/size)+.5)/size
    mass+=v; sx+=x*v; sy+=y*v; sx2+=x*x*v; sy2+=y*y*v
  }
  if (!mass) return null
  const cx = sx/mass, cy=sy/mass
  // One weighted standard deviation marks the most responsive part of a dish.
  // It is a focus region for a crop, not a segmentation outline or plate boundary.
  const rx=Math.min(.42,Math.max(.10,Math.sqrt(Math.max(0,sx2/mass-cx*cx))))
  const ry=Math.min(.42,Math.max(.10,Math.sqrt(Math.max(0,sy2/mass-cy*cy))))
  const x = Math.max(0,cx-rx), y=Math.max(0,cy-ry)
  return {x:box[0]+x*(box[2]-box[0]), y:box[1]+y*(box[3]-box[1]), w:(Math.min(1,cx+rx)-x)*(box[2]-box[0]), h:(Math.min(1,cy+ry)-y)*(box[3]-box[1])}
}
function foodEvidence(rows,rects,dining=0,competingPlace=false){
  if(!rows.length)return null
  const order=rows.map(({p},i)=>({i,score:p[1]})).sort((a,b)=>b.score-a.score)
  const best=order[0],support=order[1]?.score??0
  const threshold=dining>=.26 ? .75 : support>=.82 ? .86 : .92
  if(best.score<threshold||competingPlace&&dining<.26&&rows.length>1&&support<.68)return null
  const focus=foodFocus(rows[best.i],rects[best.i])
  return focus?{dish:{label:'prepared food',score:best.score,region:'attention-core',...focus},companion:null,
    evidence:'画面中的餐食',source:'local-food-model'}:null
}

// A shadow boundary on fabric can be very sharp. Look for detail in more
// than one direction and in separated areas of the actual print. A narrow
// ridge stretching across a mostly quiet sky can also supply this evidence.
function hasSceneDetail(view){
  const {width:w,height:h}=view
  const {data}=view.getContext('2d').getImageData(0,0,w,h),gray=new Uint8Array(w*h)
  for(let i=0,k=0;i<gray.length;i++,k+=4)gray[i]=(2*data[k]+7*data[k+1]+data[k+2])/10
  const columns=new Set(),bands=new Set()
  let textured=0
  for(let row=0;row<4;row++)for(let col=0;col<5;col++){
    const left=Math.round(w*(.05+.18*col)),right=Math.round(w*(.05+.18*(col+1)))
    const top=Math.round(h*(.10+.185*row)),bottom=Math.round(h*(.10+.185*(row+1)))
    const directions=[0,0,0,0]
    let samples=0,edges=0
    for(let y=top;y<bottom;y+=3)for(let x=left;x<right;x+=3){
      const i=y*w+x,dx=gray[i+2]-gray[i-2],dy=gray[i+2*w]-gray[i-2*w]
      samples++
      if(Math.max(Math.abs(dx),Math.abs(dy))<12)continue
      const bin=Math.abs(dx)>2*Math.abs(dy)?0:Math.abs(dy)>2*Math.abs(dx)?1:dx*dy>0?2:3
      directions[bin]++;edges++
    }
    if(edges<samples*.105||edges-Math.max(...directions)<Math.max(3,edges*.18))continue
    textured++;columns.add(col);bands.add(row)
  }
  return textured>=3&&columns.size>=2&&(bands.size>=2||columns.size>=3)
}
function sharedNet(tf,name){
  if(!networkModels.has(name))networkModels.set(name,loadNet(tf,name).catch(error=>{networkModels.delete(name);throw error}))
  return networkModels.get(name)
}
export async function loadPhotoSemantics() {
  const tf=await tensorRuntime()
  const [food,scene]=await Promise.all([sharedNet(tf,'food').catch(()=>null),loadSceneClassifier(placeNames).catch(()=>null)])
  if(!food&&!scene)throw Error('未能载入风景与餐食识别')
  async function sceneView(source,input,bounds){
    if(!scene)return {city:null,nature:null,sceneLabels:[],dining:0}
    const [row]=await scene.predict([input],false)
    const categories=placeGroups(row.p,scene.labels)
    const leading=categories.sceneLabels[0]?.label
    const inset=bounds.w<.86||bounds.h<.86
    if(!categories.city&&!categories.nature&&(inset||outdoorViews.has(leading)||natural.has(leading)||urban.has(leading))){
      const views=regionsWithin([[.06,.025,.94,.68],[.19,.07,.81,.89],[.10,.41,.90,.96]],bounds)
      const places=(await scene.predict(viewsFor(source,views),false)).map(r=>placeGroups(r.p,scene.labels))
      let best
      for(const [key,threshold] of [['nature',.64],['city',.70]]){
        const signals=places.map(p=>p[key]).filter(Boolean).sort((a,b)=>b.score-a.score)
        if(signals.length&&(signals[0].score>=threshold||signals.length>=2&&signals[1].score>=.38)){
          const support=signals.reduce((sum,v)=>sum+v.score,0)
          if(!best||support>best.support)best={key,signal:signals[0],support}
        }
      }
      if(best)categories[best.key]=best.signal
    }
    return categories
  }
  // Only provisional landscape candidates need this extra inference. Batch
  // the final aspect ratios together, with bounded GPU memory on phones.
  async function reviewLandscapeCrops(source,size,crops,objects=[]){
    const decisions=new Array(crops.length).fill(null)
    for(let start=0;start<crops.length;start+=3){
      const rects=crops.slice(start,start+3).map(c=>[c.x/size.width,c.y/size.height,(c.x+c.w)/size.width,(c.y+c.h)/size.height])
      const input=viewsFor(source,rects),context=rects.map(r=>objectContext(objects,r))
      const meals=food?await food.predict(input,true):[]
      const suspect=rects.map((_,i)=>i).filter(i=>meals[i]?.p[1]>=(context[i].tableware ? .64 : .76))
      const centers=suspect.map(i=>{
        const [x,y,r,b]=rects[i]
        return regionsWithin([[.10,.10,.90,.90]],{x,y,w:r-x,h:b-y})[0]
      })
      const closer=suspect.length?await food.predict(viewsFor(source,centers),true):[]
      for(const [j,i] of suspect.entries()){
        const meal=foodEvidence([meals[i],closer[j]],[rects[i],centers[j]],context[i].tableware ? .30 : 0,true)
        if(meal)decisions[start+i]={genre:'food',confidence:meal.dish.score,evidence:meal.evidence,dish:meal.dish}
      }
      if(!scene)continue
      const remaining=rects.map((_,i)=>i).filter(i=>!decisions[start+i]&&!context[i].foreground&&
        !(meals[i]?.p[1]>.88||context[i].tableware&&meals[i]?.p[1]>.64)&&hasSceneDetail(input[i]))
      if(!remaining.length)continue
      const places=await scene.predict(remaining.map(i=>input[i]),false)
      for(const [j,i] of remaining.entries()){
        const {nature,sceneLabels}=placeGroups(places[j].p,scene.labels)
        if(!nature||nature.score<.43||!natural.has(sceneLabels[0].label)&&nature.score<.66)continue
        decisions[start+i]={genre:'landscape',confidence:nature.score,evidence:nature.evidence}
      }
    }
    return decisions
  }
  return {
    hasScene:!!scene,hasFood:!!food,reviewLandscapeCrops,
    async inspectScene(source,{bounds=extent}={}){
      return sceneView(source,viewsFor(source,regionsWithin([whole],bounds))[0],bounds)
    },
    async inspectFood(source,{regions=true,bounds=extent}={}) {
      if(!food)return null
      const rects = regionsWithin(regions ? [whole,lower,middle] : [whole],bounds)
      return foodEvidence(await food.predict(viewsFor(source,rects),true),rects)
    },
    async inspect(source,{regions=true,bounds=extent,objects=[]}={}) {
      const rects=regionsWithin(regions?[whole,lower,middle]:[whole],bounds),input=viewsFor(source,rects)
      const categories=await sceneView(source,input[0],bounds)
      const context=objectContext(objects,rects[0])
      const meals=food?await food.predict(input,true):[]
      const dish=foodEvidence(meals,rects,Math.max(categories.dining,context.tableware ? .30 : 0),
        categories.nature?.score>.7||categories.city?.score>.72)
      return {food:dish,city:categories.city,nature:context.foreground?null:categories.nature,sceneLabels:categories.sceneLabels,night:categories.night}
    }
  }
}

export async function loadPooledFoodFeatures({multiscale=false}={}) {
  const tf = await tensorRuntime()
  const model = await sharedNet(tf, 'food')
  return images => model.pooled(images, multiscale)
}
