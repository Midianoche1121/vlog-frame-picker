import {clamp} from "./geometry.mjs";

const middle=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];
const average=values=>values.reduce((a,b)=>a+b,0)/Math.max(1,values.length);
const unit=n=>clamp(n,0,1);

// A pair of uniformly dark strips must end at matching, abrupt boundaries.
// A dusk sky or a dark foreground alone does not establish a baked-in matte.
export function pictureBounds({data,width,height}){
  function pair(depth,widthAcross,vertical,inset=0){
    const line=k=>{
      let dark=0,light=0;
      for(let i=0;i<40;i++){
        const u=Math.min(widthAcross-1,Math.floor((inset+(1-2*inset)*(i+.5)/40)*widthAcross));
        const off=4*(vertical?u*width+k:k*width+u);
        const bright=Math.max(data[off],data[off+1],data[off+2]);
        if(bright<20)dark++;
        if(bright>35)light++;
      }
      return {dark,light};
    };
    function edge(reverse){
      const at=k=>line(reverse?depth-1-k:k);
      let n=0;
      const limit=Math.floor(depth*.41);
      while(n<limit&&at(n).dark>=39)n++;
      if(n<Math.max(2,depth*.018)||n>=limit)return 0;
      return Math.max(at(n+1).light,at(n+2).light)>=22?n:0;
    }
    const a=edge(false),b=edge(true);
    return a&&b&&Math.abs(a-b)<=Math.max(2,depth*.012)?[a/depth,b/depth]:[0,0];
  }
  if(width<48||height<36)return {x:0,y:0,w:1,h:1};
  let [left,right]=pair(width,height,true),[top,bottom]=pair(height,width,false);
  if(!left||!top){
    // A corner credit can touch just one strip of a pillarboxed photograph.
    // Require matching abrupt boundaries in two interior bands before accepting a single axis.
    const sides=left?[left,right]:pair(width,height,true,.20);
    const ends=top?[top,bottom]:pair(height,width,false,.20);
    if(sides[0]&&ends[0]){[left,right]=sides;[top,bottom]=ends;}
    else{
      const agrees=(a,b)=>a[0]>0&&b[0]>0&&a.every((v,i)=>Math.abs(v-b[i])<.015);
      if(!left&&agrees(sides,pair(width,height,true,.12)))[left,right]=sides;
      if(!top&&agrees(ends,pair(height,width,false,.12)))[top,bottom]=ends;
    }
  }
  return {x:left,y:top,w:1-left-right,h:1-top-bottom};
}

function openingInRows(rows,cols){
  const edges=[];
  for(const row of rows){
    const smooth=row.map((c,x)=>(c.mean*2+row[Math.max(0,x-1)].mean+row[Math.min(cols-1,x+1)].mean)/4);
    const flank=Math.max(average(smooth.slice(0,3)),average(smooth.slice(-3)));
    if(flank>112)continue;
    let begin=-1,widest=null;
    for(let x=1;x<cols;x++){
      if(smooth[x]>flank+32){if(begin<0)begin=x;}
      else if(begin>=0){if(!widest||x-begin>widest[1]-widest[0])widest=[begin,x];begin=-1;}
    }
    if(!widest||widest[0]<2||widest[1]>cols-2)continue;
    const [l,r]=widest;
    if(r-l<cols*.2||r-l>cols*.74||average(smooth.slice(l,r))-flank<48)continue;
    edges.push([l/cols,r/cols]);
  }
  if(edges.length<rows.length*.63)return null;
  const l=middle(edges.map(a=>a[0])),r=middle(edges.map(a=>a[1]));
  if(edges.filter(e=>Math.abs(e[0]-l)<.095&&Math.abs(e[1]-r)<.095).length<rows.length*.58)return null;
  return {left:l,right:r,x:(l+r)/2};
}

function mirroredAxis(rows,width){
  const reach=Math.floor(width*.21);
  let winner=null;
  for(let axis=width*.24;axis<=width*.76;axis+=.5){
    let good=0,sum=0;
    for(const row of rows){
      const left=[],right=[];
      for(let d=1;d<=reach;d++){
        left.push(row[Math.round(axis-d)].mean);right.push(row[Math.round(axis+d)].mean);
      }
      const ml=average(left),mr=average(right);
      let aa=0,bb=0,ab=0,mismatch=0;
      for(let i=0;i<left.length;i++){
        const a=left[i]-ml,b=right[i]-mr;aa+=a*a;bb+=b*b;ab+=a*b;
        mismatch+=Math.abs(left[i]-right[i]);
      }
      if(Math.min(aa,bb)/reach<115)continue;
      const corr=ab/Math.max(1,Math.sqrt(aa*bb));
      if(corr>.66&&mismatch/reach<34){good++;sum+=corr;}
    }
    if(good<Math.ceil(rows.length*.58))continue;
    const strength=sum/rows.length;
    if(!winner||strength>winner.strength)winner={x:(axis+.5)/width,strength};
  }
  return winner;
}

function silhouette(topRows,width,height){
  const heights=Array(width).fill(null);
  for(let x=0;x<width;x++){
    const a=topRows[0][x],b=topRows[1][x];
    if(Math.min(a.mean,b.mean)<65 || Math.max(a.edge,b.edge)>12 || Math.abs(a.mean-b.mean)>24)continue;
    const different=c=>Math.hypot(c.mean-a.mean,.6*(c.by-a.by),.55*(c.rg-a.rg))>33;
    for(let y=2;y<Math.min(topRows.length-1,height*.71);y++){
      if(different(topRows[y][x])&&different(topRows[y+1][x])){heights[x]=y;break;}
    }
  }
  let best=null;
  for(let x=4;x<width-4;x++){
    const y=heights[x];if(y==null)continue;
    const left=heights.slice(Math.max(0,x-6),x-2).filter(v=>v!=null);
    const right=heights.slice(x+3,Math.min(width,x+7)).filter(v=>v!=null);
    if(left.length<2||right.length<2)continue;
    const rise=Math.min(middle(left),middle(right))-y;
    if(rise<Math.max(2.5,height*.13))continue;
    if(![heights[x-1],heights[x+1]].some(v=>v!=null&&Math.abs(v-y)<=2))continue;
    const merit=rise-.22*Math.abs(x-width/2)/width;
    if(!best||merit>best.merit)best={x:(x+.5)/width,y:y/height,merit};
  }
  return best;
}

export function travelStructure(cells,cols,rows,bounds){
  const x0=clamp(Math.round(bounds.x*cols),0,cols-1),x1=clamp(Math.round((bounds.x+bounds.w)*cols),x0+1,cols);
  const y0=clamp(Math.round(bounds.y*rows),0,rows-1),y1=clamp(Math.round((bounds.y+bounds.h)*rows),y0+1,rows);
  const width=x1-x0,height=y1-y0;
  if(width<16||height<12)return {};
  const matrix=Array.from({length:height},(_,y)=>cells.slice((y+y0)*cols+x0,(y+y0)*cols+x1));
  const midRows=matrix.slice(Math.floor(height*.19),Math.ceil(height*.78));
  const win=openingInRows(midRows,width),axis=mirroredAxis(midRows,width),crest=silhouette(matrix,width,height);
  const srcX=x=>(x0+x*width)/cols;
  return {
    opening:win&&{x:srcX(win.x),left:srcX(win.left),right:srcX(win.right)},
    axis:axis&&{x:srcX(axis.x),strength:axis.strength},
    crest:crest&&{x:srcX(crest.x),y:(y0+crest.y*height)/rows}
  };
}

// Measure walking direction only when two previous samples agree and enough
// background cells remain stationary. A camera pan alone must not create lead room.
export function walkingDirection(body,time,previous,cells,cols){
  if(!body||body.inferred||body.h<.10)return 0;
  const cx=b=>b.x+b.w*.5,cy=b=>b.y+b.h*.5;
  const earlier=previous.filter(p=>p.time<time-.08 && time-p.time<2.1 && p.bodies?.length).slice(-2);
  if(earlier.length<2 || time-earlier[1].time>1.2)return 0;
  const matches=earlier.map(p=>p.bodies.filter(b=>!b.inferred && Math.abs(cy(b)-cy(body))<.12 && b.h/body.h>.68 && b.h/body.h<1.45)
    .sort((a,b)=>Math.abs(cx(a)-cx(body))-Math.abs(cx(b)-cx(body)))[0]);
  if(matches.some(b=>!b))return 0;
  const delta1=cx(matches[1])-cx(matches[0]),delta2=cx(body)-cx(matches[1]);
  if(delta1*delta2<=0||Math.min(Math.abs(delta1),Math.abs(delta2))<.008||Math.max(Math.abs(delta1),Math.abs(delta2))>.16)return 0;
  const masks=[body,...matches],rows=cells.length/cols;
  for(const anchor of earlier){
    const diffs=[];
    for(let i=0;i<cells.length;i+=2){
      const x=(i%cols+.5)/cols,y=(Math.floor(i/cols)+.5)/rows;
      if(!masks.some(b=>x>b.x-.05&&x<b.x+b.w+.05&&y>b.y-.05&&y<b.y+b.h+.05))diffs.push(cells[i].mean-anchor.values[i*3]);
    }
    if(diffs.length<cells.length*.14)return 0;
    const exposure=middle(diffs);
    if(diffs.filter(d=>Math.abs(d-exposure)<11).length<diffs.length*.74)return 0;
  }
  return Math.sign(delta2);
}

// A pole passing the window changes a narrow vertical strip in one frame.
// Both neighbouring frames must agree there and across most of the background.
export function passingBand(before,now,after,cols=32){
  if(!before||!after||!now||before.length!==now.length||after.length!==now.length)return null;
  const rows=now.length/cols;
  const votes=new Uint8Array(cols);let stable=0;
  for(let i=0;i<now.length;i++){
    if(Math.abs(before[i]-after[i])>24)continue;
    stable++;
    const a=now[i]-before[i],b=now[i]-after[i];
    if(a*b>0&&Math.min(Math.abs(a),Math.abs(b))>28)votes[i%cols]++;
  }
  if(stable<now.length*.62)return null;
  const strong=Array.from(votes,(v,i)=>v>=rows*.55?i:-1).filter(i=>i>=0);
  if(!strong.length||strong.length>cols*.16||strong.at(-1)-strong[0]+1!==strong.length)return null;
  return {left:strong[0]/cols,right:(strong.at(-1)+1)/cols};
}

export function compositionGuide(grid,scene){
  const {axis,opening,crest}=grid.structure||{};
  if(!scene)return {axis,opening,crest,landmarkFirst:grid.landmarkFirst};
  const body=scene.main.body,area=body.w*body.h,center=body.x+body.w*.5;
  const environment=area<=.095&&body.h<.53;
  let companion=null;
  if(environment){
    const anchor=crest||opening||axis;
    if(anchor && Math.abs(anchor.x-center)>.10 && Math.abs(anchor.x-center)<.66)companion=anchor;
  }
  return {body,environment,companion,heading:scene.heading||0,multiple:scene.important.length>1,props:scene.main.gear||[]};
}

// A landmark can be the dominant subject even if people appear in every frame.
// Only prefer the scenery when all detected people are small, to one side and
// clearly separated from the same independent feature in the background.
export function peripheralPeople(scene,structure){
  if(!scene)return false;
  const anchor=structure?.crest||structure?.opening||structure?.axis;
  if(!anchor)return false;
  const sides=scene.important.map(s=>s.body.x+s.body.w*.5-anchor.x);
  return scene.important.every(({body,head},i)=>!head.measured && body.h<.31 && body.w*body.h<.037
    && (body.x+body.w*.5<.26 || body.x+body.w*.5>.74) && Math.abs(sides[i])>.29 && sides[i]*sides[0]>0);
}

export function guideScore(g,r){
  const px=x=>(x-r.x)/r.w,py=y=>(y-r.y)/r.h;
  const room=(t,margin)=>unit(Math.min(t,1-t)/margin);
  let adjustment=0;
  if(g.opening||g.axis){
    const axis=g.opening||g.axis;
    adjustment+=.10-.28*unit(Math.abs(px(axis.x)-.5)/.41);
    if(g.opening){
      adjustment-=.11*(1-room(px(g.opening.left),.045))+.11*(1-room(px(g.opening.right),.045));
    }
  }
  if(g.crest){
    adjustment+=.055*room(px(g.crest.x),.16)-.23*(1-room(px(g.crest.x),.065))-.18*(1-room(py(g.crest.y),.065));
  }
  if(g.landmarkFirst){
    const anchor=g.crest||g.opening||g.axis;
    const offCenter=Math.abs(px(anchor.x)-.5);
    adjustment+=.06-.44*unit(Math.max(0,offCenter-.12)/.30);
  }
  if(g.environment){
    adjustment+=.09*(r.w*r.h);
    if(g.companion){
      adjustment+=.10*room(px(g.companion.x),.10)-.23*(1-room(px(g.companion.x),.04));
      if(g.companion.y!=null)adjustment-=.12*(1-room(py(g.companion.y),.055));
    }
  }
  if(g.heading){
    const ahead=g.heading>0?1-px(g.body.x+g.body.w):px(g.body.x);
    const behind=g.heading>0?px(g.body.x):1-px(g.body.x+g.body.w);
    adjustment+=.13*clamp((ahead-behind)/.38,-1,1);
  }
  for(const b of g.props||[]){
    if(b.label!=="umbrella"&&b.label!=="suitcase")continue;
    const xFit=room(px(b.x),.025)*room(px(b.x+b.w),.025);
    const yFit=room(py(b.y),.025)*room(py(b.y+b.h),.025);
    adjustment+=.10*xFit*yFit-.14*(1-xFit*yFit);
  }
  return clamp(adjustment,-.41,.17);
}

export function guideEvidence(g,r,bounds){
  const evidence=[],within=x=>x>=r.x+r.w*.025&&x<=r.x+r.w*.975;
  if(g.opening && within(g.opening.left)&&within(g.opening.right))evidence.push("opening");
  else if((g.opening||g.axis)&&Math.abs(((g.opening||g.axis).x-r.x)/r.w-.5)<.13)evidence.push("axis");
  if(g.crest && within(g.crest.x)&&g.crest.y>r.y+r.h*.03&&g.crest.y<r.y+r.h*.9)evidence.push("crest");
  if(g.companion && within(g.companion.x)&&within(g.body.x+g.body.w*.5))evidence.push("context-pair");
  else if(g.environment)evidence.push("small-person");
  if(g.multiple)evidence.push("group");
  if(g.props?.some(b=>["umbrella","suitcase"].includes(b.label)&&within(b.x)&&within(b.x+b.w)&&b.y>=r.y&&b.y+b.h<=r.y+r.h))evidence.push("travel-prop");
  if(g.heading){
    const a=g.heading>0?r.x+r.w-g.body.x-g.body.w:g.body.x-r.x;
    const b=g.heading>0?g.body.x-r.x:r.x+r.w-g.body.x-g.body.w;
    if(a>b+.035*r.w)evidence.push(g.heading>0?"lead-right":"lead-left");
  }
  if(bounds&&(bounds.w<.98||bounds.h<.98))evidence.push("matte");
  return evidence;
}

export const guideDescriptions={
  "landmark-first":"人物较小，集中在画面一侧。试框把与人群分开的主要轮廓保留下来。",
  "travel-prop":"裁框同时保留人物和邻近的伞或行李，便于核对动作与道具的关系。",
  "foreground-person":"这位人物在原片里占幅较大，和旁边的人拉开了距离。裁框给其头部两侧留出空间，也避开了旁人的头部边缘。",
  opening:"保留了亮处左右两侧的暗边，能看出从前景往里看的层次。",
  axis:"左右有成对的明暗结构，裁框让它们的共同轴线靠近中间。",
  crest:"裁框保留了天际线上突起的轮廓，并给顶部留出间隔。",
  "context-pair":"原画中的人物较小，取景同时保留了人物和远处的独立结构。",
  "small-person":"人物占原画较少，已把周围环境一并纳入取景比较。",
  group:"同时核对主要人物的头部和两侧边界，裁掉头部过多的候选会跳过。",
  "lead-right":"邻近画面中人物相对背景向右移动，右侧多留了活动空间。",
  "lead-left":"邻近画面中人物相对背景向左移动，左侧多留了活动空间。",
  matte:"从原片检测到的实画区域取图，已避开成对的固定黑边。"
};
