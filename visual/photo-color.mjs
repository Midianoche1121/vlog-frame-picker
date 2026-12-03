import {clamp} from "./geometry.mjs";

export const looks=[
  {id:"original",name:"原色",base:[0,0,0,0,0,0]},
  {id:"soft",name:"柔光人像",group:"人像",base:[.08,-22,15,-8,4,8],note:"提起暗部，柔化脸部亮暗交界"},
  {id:"petal",name:"蜜桃柔雾",group:"人像",base:[.16,-28,20,-14,5,14],shade:[12,0,10],sun:[14,3,5],fade:8,note:"粉杏色落在亮部，阴影保留淡紫"},
  {id:"porcelain",name:"冷瓷白",group:"人像",base:[.13,-15,17,-3,-20,-16],shade:[0,9,14],sun:[1,4,10],note:"降低杂色，给明亮肤色添一层冷光"},
  {id:"honey",name:"蜜糖琥珀",group:"人像",base:[.02,-14,6,12,12,21],shade:[9,2,-8],sun:[24,10,-9],vignette:.10,note:"金色侧光配焦糖色阴影，画面边缘略暗"},
  {id:"vista",name:"晴山青调",group:"风景",base:[.02,-18,9,14,22,-7],note:"加强山水的冷暖和明暗层次"},
  {id:"pine",name:"深林墨绿",group:"风景",base:[-.10,-23,4,19,9,-5],shade:[-12,9,2],sun:[9,10,-8],foliage:[-19,3,-15],vignette:.12,note:"压深林间阴影，把叶片收进墨绿色"},
  {id:"coast",name:"海盐汽水",group:"风景",base:[.13,-22,15,-4,19,-11],shade:[-15,17,21],sun:[11,12,-6],fade:6,note:"水面偏青蓝，明亮处保留沙色"},
  {id:"dusk",name:"紫霞日落",group:"风景",base:[-.05,-22,11,10,13,6],shade:[13,-9,27],sun:[32,9,-18],note:"紫色阴影衬出橙金色的亮部"},
  {id:"brunch",name:"窗边早午餐",group:"美食",base:[.13,-18,14,-3,13,7],sun:[8,6,0],note:"提亮盘面和食材，保留白盘的层次"},
  {id:"toast",name:"焦糖烘焙",group:"美食",base:[-.04,-18,5,18,14,24],shade:[10,0,-8],sun:[19,9,-12],vignette:.12,note:"金棕色和较深的阴影突出酥皮纹理"},
  {id:"market",name:"莓果市集",group:"美食",base:[.03,-22,8,10,22,0],red:[25,-9,4],shade:[0,4,8],note:"选择性加强红色，让莓果和番茄更醒目"},
  {id:"bistro",name:"烛光小馆",group:"美食",base:[-.18,-26,2,21,1,14],shade:[3,-9,0],sun:[26,10,-14],vignette:.30,note:"压暗四角，把光线留给桌上的菜"},
  {id:"story",name:"暖调纪实",group:"胶片",base:[-.07,-16,8,12,-20,13],note:"收敛饱和度，让暖亮部和冷暗部形成层次"},
  {id:"mono",name:"人文黑白",group:"胶片",base:[0,-14,10,23,0,0],note:"去除颜色，突出人物轮廓和明暗纹理"},
  {id:"print",name:"褪色相纸",group:"胶片",base:[.04,-24,14,-13,-26,12],shade:[3,9,8],sun:[15,6,-9],fade:18,grain:9,note:"抬起黑位，保留旧相纸的暖色和细颗粒"},
  {id:"slide",name:"反转片",group:"胶片",base:[-.07,-20,1,26,27,1],shade:[-3,-1,10],grain:5,vignette:.12,note:"较深的黑位配浓郁色彩，保留细颗粒"},
  {id:"leak",name:"橙红漏光",group:"胶片",base:[.02,-16,7,9,-9,8],leak:true,grain:9,fade:6,note:"从画面左缘透入橙红光斑，叠加胶片颗粒"},
  {id:"teal",name:"青橙银幕",group:"电影",base:[-.04,-18,6,17,9,4],shade:[-25,17,22],sun:[30,10,-19],note:"阴影推向青色，亮部转为琥珀色"},
  {id:"midnight",name:"午夜钴蓝",group:"电影",base:[-.24,-18,2,20,-8,-18],shade:[-14,-3,26],sun:[-7,6,24],vignette:.18,note:"钴蓝色贯穿暗部和高光，四角渐暗"},
  {id:"silver",name:"漂银街头",group:"电影",base:[-.06,-18,0,36,-52,-6],grain:10,shade:[0,3,6],note:"低饱和、高反差和粗颗粒强调街头质感"},
  {id:"garnet",name:"石榴红幕",group:"电影",base:[-.10,-22,7,19,-8,5],shade:[19,-11,4],sun:[25,1,-8],red:[20,-9,-3],vignette:.18,note:"深酒红阴影和暗角衬出画面里的红色"},
  {id:"neon",name:"霓虹夜游",group:"实验",base:[-.08,-20,8,20,22,-2],palette:["17102e","542587","ea3996","34dfdf","fff4c5"],ink:.74,note:"从紫色暗部过渡到桃红与电光青"},
  {id:"infrared",name:"粉色红外",group:"实验",base:[.04,-17,15,11,14,-5],foliage:[151,-78,75],shade:[11,-2,14],sun:[10,4,9],note:"将绿色植被转成粉红，蓝天保留冷色"},
  {id:"cyanotype",name:"蓝晒印相",group:"实验",base:[.04,-15,7,13,0,0],palette:["081b3c","104978","39859a","a8c8b7","fcf1d2"],grain:7,note:"按明暗映射普鲁士蓝与米白，模拟蓝晒印相"},
  {id:"riso",name:"莓红网点",group:"实验",base:[.03,-10,8,5,0,0],palette:["302052","a52862","ff5c78","ffb68f","fff3d0"],dots:true,grain:5,note:"用莓红、紫墨和随明暗变化的网点模拟套色印刷"},
  {id:"cyber",name:"电玩色阶",group:"实验",base:[0,-15,12,16,0,0],palette:["18233f","364079","8767bd","48c4ab","f5ddad"],levels:8,note:"把连续影调收束成八档电玩配色"},
  {id:"thermal",name:"热像幻彩",group:"实验",base:[0,-8,10,4,0,0],palette:["100a32","22359d","a12bab","f15235","ffd02a","fffbd3"],note:"沿亮度依次映射蓝、紫、橙和亮黄"},
  {id:"solar",name:"日蚀反相",group:"实验",base:[0,-12,7,8,0,0],palette:["082431","3f7680","e4a485","652e68","ab9abd","fff0d8"],note:"反转部分中间调，再用铜色和紫色描出层次"},
  {id:"pop",name:"波普海报",group:"实验",base:[.03,-18,10,15,18,4],poster:true,note:"把彩色通道压成大片色块，形成海报效果"}
];
const catalogue=new Map(looks.map(look=>[look.id,look]));
export const controls=[
  {key:"strength",name:"风格强度",min:0,max:100,step:1},
  {key:"exposure",name:"曝光补偿",min:-1.5,max:1.5,step:.05},
  {key:"highlights",name:"高光",min:-65,max:65,step:1},
  {key:"shadows",name:"阴影",min:-65,max:65,step:1},
  {key:"contrast",name:"对比度",min:-50,max:50,step:1},
  {key:"saturation",name:"饱和度",min:-75,max:75,step:1},
  {key:"warmth",name:"冷暖",min:-55,max:55,step:1}
];
const sat01=x=>clamp(x,0,1);
const luma=(r,g,b)=>.2126*r+.7152*g+.0722*b;
function quantile(hist,count,p){
  const target=Math.max(1,Math.ceil(count*p));let total=0;
  for(let i=0;i<hist.length;i++){total+=hist[i];if(total>=target)return i/255;}
  return 1;
}

export function measureColor(image,face) {
  const hist=new Uint32Array(256),skin=new Uint32Array(256);
  let pixels=0,saturation=0,faceCount=0;
  const data=image.data,w=image.width,h=image.height;
  const stride=Math.max(1,Math.floor(Math.sqrt(w*h/38000)));
  for(let y=0;y<h;y+=stride)for(let x=0;x<w;x+=stride){
    const i=(y*w+x)*4,r=data[i],g=data[i+1],b=data[i+2],v=Math.round(luma(r,g,b));
    hist[v]++;pixels++;saturation+=(Math.max(r,g,b)-Math.min(r,g,b))/255;
    if(face && Math.abs((x+.5)/w-face.x-face.w*.5)<face.w*.33 && Math.abs((y+.5)/h-face.y-face.h*.5)<face.h*.34){
      skin[v]++;faceCount++;
    }
  }
  return {p10:quantile(hist,pixels,.10),mid:quantile(hist,pixels,.5),p95:quantile(hist,pixels,.95),
    saturation:saturation/Math.max(1,pixels),faceMid:faceCount>=12?quantile(skin,faceCount,.50):null};
}

export function recommendLook(pick,stats) {
  if(pick.genre==="food")return "brunch";
  if(pick.genre==="portrait")return pick.hasFace?"soft":"story";
  if(pick.genre==="unlocated")return "soft";
  return stats.saturation<.035 && stats.p95-stats.p10>.53?"mono":"vista";
}
export function recipeFor(id,stats) {
  const style=catalogue.get(id)||looks[0];
  let [exposure,highlights,shadows,contrast,saturation,warmth]=style.base;
  if(style.id!=="original"){
    exposure+=clamp((.47-stats.mid)*.58,-.18,.20);
    if(stats.p95>.80)highlights-=Math.round((stats.p95-.80)*105);
    if(stats.p10<.19)shadows+=Math.round((.19-stats.p10)*63);
    if(style.id==="soft" && stats.faceMid!==null && stats.faceMid<.46)shadows+=Math.round((.46-stats.faceMid)*45);
    if(style.id==="vista")saturation-=Math.round(clamp((stats.saturation-.17)*60,0,15));
    if(stats.p95-stats.p10>.78)contrast-=6;
  }
  return {id:style.id,strength:100,exposure:Math.round(exposure*20)/20,highlights,shadows,contrast,saturation,warmth};
}
export function colorNote(state,stats,pick) {
  if(isOriginal(state))return "当前显示原色，可选一种风格或直接微调。";
  const info=[];
  const initial=recipeFor(state.id,stats),changed=controls.filter(c=>state[c.key]!==initial[c.key]);
  if(changed.length)info.push("已手动调整"+changed.map(c=>c.name).join("、"));
  else if(catalogue.get(state.id)?.note)info.push(catalogue.get(state.id).note);
  if(!info.length)info.push("从原色出发调整当前照片");
  if(stats.p95>.80 && state.highlights<0)info.push("原图亮部较多，已压低高光");
  else if(stats.p10<.19 && state.shadows>0)info.push("原图暗部较深，已提起部分阴影");
  if(pick.faceBox && state.id!=="mono" && catalogue.get(state.id)?.group!=="实验")info.push("检测到的脸部区域减弱偏色");
  return info.join("。")+"。";
}
export function isOriginal(s){
  return s.strength===0 || (s.id==="original" && controls.slice(1).every(c=>s[c.key]===0));
}
const linear=v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);
const srgb=v=>v<=.0031308?12.92*v:1.055*Math.pow(v,1/2.4)-.055;

function inkPalette(style,settings){
  if(!style.palette)return null;
  const stops=style.palette.map(hex=>[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)));
  const colors=new Float32Array(256*3);
  for(let i=0;i<256;i++){
    let t=i/255;
    if(style.levels)t=Math.round(t*(style.levels-1))/(style.levels-1);
    const at=t*(stops.length-1),k=Math.min(stops.length-2,Math.floor(at)),f=at-k;
    const [r,g,b]=stops[k].map((v,c)=>v+(stops[k+1][c]-v)*f);
    const y=luma(r,g,b),sat=1+(settings.saturation-style.base[4])/100,warm=(settings.warmth-style.base[5])*.50;
    colors.set([y+(r-y)*sat+warm,y+(g-y)*sat,y+(b-y)*sat-warm],3*i);
  }
  return colors;
}

// Anchor grain to the photo, including when an export draws only a strip.
function grainAt(x,y){
  let n=Math.imul(x+19,0x1f1f1f1f)^Math.imul(y+37,0x45d9f3b);
  n=Math.imul(n^(n>>>16),0x45d9f3b);
  return ((n^(n>>>16))>>>0)/4294967295-.5;
}

// Precompute the luminance curve once. Preserve hue at gamut boundaries by compressing chroma as a unit.
export function colorTransform(s) {
  const style=catalogue.get(s.id)||looks[0];
  const tone=new Float32Array(256),tint=new Float32Array(256*3),gain=2**s.exposure;
  for(let i=0;i<256;i++){
    const old=i/255;
    let light=srgb(Math.max(0,linear(old)*gain));
    if(light>1)light=1;
    const mid=4*light*(1-light);
    light+=s.shadows/100*.47*mid*(1-light)**2 + s.highlights/100*.40*mid*light**2;
    light+=(light-.48)*s.contrast/95*(.42+.58*mid);
    if(s.id==="story")light+=.027*(1-light)**3;
    if(style.fade)light+=style.fade/255*(1-light)**2;
    tone[i]=255*sat01(light);
    for(let c=0;c<3;c++)tint[3*i+c]=(style.shade?.[c]||0)*(1-old)**1.4+(style.sun?.[c]||0)*old**1.2;
  }
  return {settings:s,tone,style,tint,inks:inkPalette(style,s)};
}

export function applyColor(image,transform,face=null,top=0,fullHeight=image.height) {
  const {settings:s,tone,style,tint,inks}=transform;
  if(isOriginal(s))return image;
  const data=image.data,w=image.width,h=image.height,mix=s.strength/100;
  const mono=s.id==="mono",story=s.id==="story",vista=s.id==="vista",graphic=style.group==="实验";
  const textureScale=1/Math.max(w,fullHeight),dotScale=58*textureScale;
  const fx=face?(face.x+face.w*.5)*w:0, fy=face?(face.y+face.h*.52)*fullHeight:0;
  const sx=face?1/Math.max(1,face.w*w*.73):0,sy=face?1/Math.max(1,face.h*fullHeight*.77):0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4,r=data[i],g=data[i+1],b=data[i+2],v=luma(r,g,b),n=v/255;
    const protect=face&&!graphic?sat01(1-(((x-fx)*sx)**2+((y+top-fy)*sy)**2))*.72:0;
    const gray=mono?(.28*r+.60*g+.12*b):v,target=tone[Math.round(gray)];
    const vivid=1+(s.saturation/100)*(1-protect);
    const warmth=(1-protect)*s.warmth/100*(.40+2*n*(1-n))*40;
    const split=story?(n-.44)*18*(1-protect):0;
    let cr=mono?0:(r-v)*vivid+warmth+split;
    let cb=mono?0:(b-v)*vivid-warmth-split+(vista?(1-n)*4*(1-protect):0);
    let cg=mono?0:(g-v)*vivid;
    const index=3*Math.round(v);
    cr+=tint[index]*(1-protect);cg+=tint[index+1]*(1-protect);cb+=tint[index+2]*(1-protect);
    if(style.foliage||style.red){
      const vector=style.foliage||style.red;
      const key=style.foliage?Math.min(g-b,(g-r)*1.6+8):r-Math.max(g,b);
      const amount=sat01((key-4)/52)*(1-protect);
      cr+=vector[0]*amount;cg+=vector[1]*amount;cb+=vector[2]*amount;
    }
    const shift=luma(cr,cg,cb);cr-=shift;cg-=shift;cb-=shift;
    const high=Math.max(cr,cg,cb),low=Math.min(cr,cg,cb);
    const gamut=Math.min(1,high>0?(255-target)/high:1,low<0?target/-low:1);
    let rr=target+cr*gamut,gg=target+cg*gamut,bb=target+cb*gamut;
    if(inks){
      const j=3*Math.round(target),amount=style.ink??1;
      rr+=(inks[j]-rr)*amount;gg+=(inks[j+1]-gg)*amount;bb+=(inks[j+2]-bb)*amount;
    }
    if(style.poster){
      rr=Math.round(rr/51)*51;gg=Math.round(gg/51)*51;bb=Math.round(bb/51)*51;
    }
    const px=(x+.5)/w,py=(y+top+.5)/fullHeight;
    if(style.dots){
      const u=((x+.5)*.94+(y+top+.5)*.34)*dotScale,vv=((y+top+.5)*.94-(x+.5)*.34)*dotScale;
      const dx=u-Math.floor(u)-.5,dy=vv-Math.floor(vv)-.5;
      const coverage=sat01((.47*(1-target/255)-dx*dx-dy*dy)*12+.5);
      rr+=(42-rr)*coverage*.70;gg+=(20-gg)*coverage*.70;bb+=(73-bb)*coverage*.70;
    }
    if(style.leak){
      const glow=sat01(1-((px+.11)/.58)**2-((py-.77)/.72)**2);
      rr+=(255-rr)*glow*.86;gg+=(177-gg)*glow**2*.65;bb+=(82-bb)*glow**3*.48;
    }
    const dim=style.vignette?1-style.vignette*sat01(((px-.5)**2+(py-.5)**2-.038)*2.25):1;
    const grain=style.grain?style.grain*grainAt(Math.floor(px*w*textureScale*620),Math.floor(py*fullHeight*textureScale*620)):0;
    data[i]=r+mix*(rr*dim+grain-r);data[i+1]=g+mix*(gg*dim+grain-g);data[i+2]=b+mix*(bb*dim+grain-b);
  }
  return image;
}
