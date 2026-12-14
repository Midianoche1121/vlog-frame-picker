import {surface} from "./scan-surfaces.mjs?edition=109";
import {boxedOverlay,titleBounds} from "./photo-quality.mjs?edition=109";

// Work in the final crop. The same reader accepts an index poster and a
// decoded source frame; their pixel dimensions can differ by an order of magnitude.
function relativeBox(box,crop,size){
  return {x:(box.x*size.width-crop.x)/crop.w,y:(box.y*size.height-crop.y)/crop.h,
    w:box.w*size.width/crop.w,h:box.h*size.height/crop.h};
}

function headRegion(pick,context,size,pixels){
  const head=context.head||pick.sourceHead||pick.portraitProof?.head;
  if(head)return relativeBox(head,pick.crop,size);
  if(pick.faceBox)return pick.faceBox;
  if(Number.isFinite(pick.headX)&&pick.headHeight>0){
    const h=pick.headHeight,w=.82*h*pixels.height/pixels.width;
    return {x:pick.headX-w/2,y:pick.headY-.46*h,w,h};
  }
  const body=context.body||pick.sceneObjects?.filter(b=>b.label==="person").sort((a,b)=>b.w*b.h-a.w*a.h)[0];
  if(!body)return null;
  return relativeBox({x:body.x+.20*body.w,y:body.y,w:.60*body.w,h:.34*body.h},pick.crop,size);
}

// Find bands of repeated light strokes with dark outlines. Width, position
// and line spacing matter: subtitles near the bottom and lettering on a
// facade should generally survive.
function centralTitle(pixels,luma,genre,suggested=false){
  const {width:w,height:h,data}=pixels,lines=[];
  const stroke=Math.max(1,Math.round(Math.min(w,h)/90)),gap=Math.max(1,Math.round(h*.009));
  let band;
  function close(){
    if(band){
      const height=band.bottom-band.top+1,width=band.right-band.left+1;
      if(height>=Math.max(3,h*.023)&&height<h*.45&&width>=w*(suggested?.22:.36)&&
          band.hits>=width*height*.065)lines.push(band);
    }
    band=null;
  }
  for(let y=Math.max(stroke,Math.floor(h*.14));y<Math.min(h-stroke,h*.83);y++){
    let left=w,right=0,hits=0,runs=0,previous=-4;
    for(let x=stroke+1;x<w-stroke-1;x++){
      const i=y*w+x,k=i*4,v=luma[i];
      if(v<182||Math.max(data[k],data[k+1],data[k+2])-Math.min(data[k],data[k+1],data[k+2])>48)continue;
      if(v-Math.min(luma[i-stroke],luma[i+stroke],luma[i-w*stroke],luma[i+w*stroke])<105)continue;
      if(x-previous>2)runs++;
      previous=x;left=Math.min(left,x);right=x;hits++;
    }
    if(hits>=Math.max(5,w*.03)&&runs>=3&&right-left>w*(suggested?.20:.32)){
      if(!band)band={top:y,bottom:y,left,right,hits:0};
      band.bottom=y;band.left=Math.min(band.left,left);band.right=Math.max(band.right,right);band.hits+=hits;
    }else if(band&&y-band.bottom>gap)close();
  }
  close();
  for(const [i,line] of lines.entries()){
    const width=line.right-line.left+1,height=line.bottom-line.top+1;
    const cy=(line.top+line.bottom)/(2*h);
    if(cy<.25||cy>.74)continue;
    if(height>h*.065&&width>w*(suggested?.23:.72)&&line.left<w*.65&&line.right>w*.35)return true;
    const next=lines[i+1];
    if(!next)continue;
    const overlap=Math.min(line.right,next.right)-Math.max(line.left,next.left);
    const nextHeight=next.bottom-next.top+1,shorter=Math.min(width,next.right-next.left+1);
    if(next.top-line.bottom<h*.07&&shorter>w*(suggested?.30:.45)&&overlap>shorter*.7&&
        Math.min(height,nextHeight)>.48*Math.max(height,nextHeight)&&next.bottom-line.top>h*.073)return true;
  }
  // This fallback runs only after the learned edit classifier agrees.
  // It covers gold or coloured lettering; normal scene colour alone is insufficient.
  const box=titleBounds(pixels,{maxHeight:.60,coloredOnly:true});
  return (!!box&&box.y+box.h*.5>.24&&box.y+box.h*.5<.73&&box.w>.40&&box.h>.060)||coloredLetterBand(pixels,luma);

}

// Coloured serif titles can be thin and have no outline. Require several
// separate, aligned letter-sized components on a predominantly dark band.
function coloredLetterBand({width:w,height:h,data},luma){
  const mask=new Uint8Array(w*h),queue=new Int32Array(w*h),letters=[];
  for(let y=Math.floor(h*.15);y<h*.76;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x,k=i*4,hi=Math.max(data[k],data[k+1],data[k+2]),lo=Math.min(data[k],data[k+1],data[k+2]);
    mask[i]=Number(hi>150&&hi-lo>65);
  }
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;let a=0,b=1;queue[0]=i;mask[i]=0;
    let left=w,right=0,top=h,bottom=0,count=0;
    while(a<b){const at=queue[a++],x=at%w,y=Math.floor(at/w);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);count++;
      for(const dy of [-1,0,1])for(const dx of [-1,0,1]){const xx=x+dx,yy=y+dy;if(xx<0||xx>=w||yy<0||yy>=h)continue;const j=yy*w+xx;if(mask[j]){mask[j]=0;queue[b++]=j;}}
    }
    const ww=right-left+1,hh=bottom-top+1,fill=count/(ww*hh);
    if(hh>h*.035&&hh<h*.32&&ww>w*.006&&ww<w*.24&&count>5&&fill>.065&&fill<.90)letters.push({left,right,top,bottom,hh,count});
  }
  for(const lead of letters){
    const group=letters.filter(c=>Math.abs(c.bottom-lead.bottom)<h*.045&&c.hh>lead.hh*.45&&c.hh<lead.hh*2.2);
    if(group.length<3)continue;
    const left=Math.min(...group.map(c=>c.left)),right=Math.max(...group.map(c=>c.right)),top=Math.min(...group.map(c=>c.top)),bottom=Math.max(...group.map(c=>c.bottom));
    if(right-left<w*.30||group.reduce((sum,c)=>sum+c.count,0)<w*h*.005)continue;
    let dark=0,n=0;for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){dark+=Number(luma[y*w+x]<85);n++;}
    if(dark/n>.48)return true;
  }
  return false;
}

// Fine edge density and broad tonal transitions are measured separately.
// A blurred car still contains broad shapes, unlike a plain wall or calm sky.
function streetFrame(luma,w,h,pick,objects,judgeClutter){
  const columns=6,rows=6,r=Math.max(3,Math.min(6,Math.round(Math.min(w,h)/36)));
  const cells=Array.from({length:rows*columns},()=>({sharp:0,broad:0,fine:0,contrast:0,n:0}));
  let hardEdges=0,alignedEdges=0;
  for(let y=r;y<h-r;y+=2)for(let x=r;x<w-r;x+=2){
    const i=y*w+x,v=luma[i],left=luma[i-1],right=luma[i+1],up=luma[i-w],down=luma[i+w];
    const fine=Math.abs(2*v-left-right)+Math.abs(2*v-up-down);
    const wide=Math.max(Math.abs(luma[i-r]-luma[i+r]),Math.abs(luma[i-r*w]-luma[i+r*w]));
    const cell=cells[Math.floor(y*rows/h)*columns+Math.floor(x*columns/w)];
    const dx=Math.abs(left-right),dy=Math.abs(up-down);
    if(Math.max(dx,dy)>15&&fine>11){
      cell.sharp++;hardEdges++;
      if(Math.max(dx,dy)>3*Math.min(dx,dy))alignedEdges++;
    }
    if(wide>14)cell.broad++;
    cell.fine+=Math.min(80,fine);cell.contrast+=Math.min(100,wide);cell.n++;
  }
  for(const cell of cells){
    cell.sharp/=Math.max(1,cell.n);cell.broad/=Math.max(1,cell.n);
    cell.acuity=cell.fine/Math.max(1,cell.contrast);
  }
  const upper=cells.slice(0,18).map(c=>c.sharp).sort((a,b)=>a-b)[12];
  const soft=c=>c.broad>.09&&c.sharp<Math.min(.085,upper*.40)&&c.acuity<.49;
  const lower=cells.slice(18),middle=lower.filter((_,i)=>i%6>=1&&i%6<=4);
  if(upper>.13&&lower.filter(soft).length>=10&&middle.filter(soft).length>=7&&
      lower.slice(0,12).filter(soft).length>=6)return "foreground-blur";

  if(!judgeClutter)return null;
  const active=cells.filter(c=>c.sharp>.14).length;
  if(active<22)return null;
  // Estimate whether a compact part of the crop carries its visual weight.
  // An arch, street axis or isolated subject can organize a detailed scene.
  const total=cells.reduce((sum,c)=>sum+c.sharp,0);
  let strongest=0;
  for(let y=0;y<rows-1;y++)for(let x=0;x<columns-1;x++){
    const i=y*columns+x;
    strongest=Math.max(strongest,cells[i].sharp+cells[i+1].sharp+cells[i+columns].sharp+cells[i+columns+1].sharp);
  }
  const occupied=objects.filter(b=>b.score>=.40&&b.x+b.w/2>.03&&b.x+b.w/2<.97&&b.y+b.h/2>.04&&b.y+b.h/2<.96)
    .map(b=>{
      const area=Math.max(0,Math.min(1,b.x+b.w)-Math.max(0,b.x))*Math.max(0,Math.min(1,b.y+b.h)-Math.max(0,b.y));
      return {x:b.x+b.w/2,y:b.y+b.h/2,area,cut:area<.78*b.w*b.h};
    }).filter(b=>b.area>.009).sort((a,b)=>b.area-a.area);
  const distinct=[];
  for(const b of occupied)if(!distinct.some(o=>Math.abs(o.x-b.x)<.15&&Math.abs(o.y-b.y)<.16))distinct.push(b);
  if(distinct[0]?.area>.16&&distinct[0].area>2.4*(distinct[1]?.area||0))return null;
  const structure=alignedEdges>.72*hardEdges||pick.rules?.some(rule=>["axis","opening","landmark-first","context-pair"].includes(rule));
  if(structure&&distinct.length<4)return null;
  const strength=strongest/total;
  const large=distinct.filter(b=>b.area>.025);
  if(strength<.205&&large.reduce((s,b)=>s+b.area,0)>.25&&large.filter(b=>b.cut).length>=2&&large.length>=3)
    return "competing-subjects";
  return null;
}

export function cropReviewer(){
  const canvas=surface(),ctx=canvas.getContext("2d",{alpha:false,willReadFrequently:true});
  return (image,size,pick,context={})=>{
    const iw=image.videoWidth||image.naturalWidth||image.displayWidth||image.width;
    const ih=image.videoHeight||image.naturalHeight||image.displayHeight||image.height;
    const sx=iw/size.width,sy=ih/size.height,c=pick.crop;
    const scale=Math.min(sx,sy,320/Math.max(c.w,c.h));
    const w=Math.max(1,Math.round(c.w*scale)),h=Math.max(1,Math.round(c.h*scale));
    if(w<16||h<16)return "insufficient-detail";
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;ctx.imageSmoothingQuality="high";}
    ctx.drawImage(image,c.x*sx,c.y*sy,c.w*sx,c.h*sy,0,0,w,h);
    const pixels=ctx.getImageData(0,0,w,h),data=pixels.data,luma=new Uint8Array(w*h);
    for(let i=0,k=0;i<luma.length;i++,k+=4)luma[i]=(2*data[k]+7*data[k+1]+data[k+2])/10;
    const head=headRegion(pick,context,size,pixels);
    if(head&&boxedOverlay(pixels,head))return "covered-head";
    if(context.titleSuggestion&&centralTitle(pixels,luma,pick.genre,true))return "central-title";
    const objects=context.objects||pick.sceneObjects||[];
    const traffic=pick.genre==="landscape"&&objects.some(b=>["car","bus","truck"].includes(b.label)&&b.w*b.h>.12);
    if(pick.genre==="city"||pick.genre==="other"||traffic){
      const placed=objects.map(b=>({...relativeBox(b,c,size),score:b.score}));
      return streetFrame(luma,w,h,pick,placed,pick.genre==="city"||context.street);
    }
    return null;
  };
}
