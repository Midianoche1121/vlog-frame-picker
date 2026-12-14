// Work in CSS pixels, using the chosen aspect ratios before any image loads.
// End a line as soon as it can fill the width at a comfortable height. The
// decision never depends on later photos, so appends only affect the open tail.
export function albumLines(ratios,width,gap){
  const lines=[];
  if(!(width>0))return lines;
  const target=Math.min(232,Math.max(180,width/5.2));
  const limit=Math.min(268,target*1.24);
  let start=0,sum=0;
  for(let i=0;i<ratios.length;i++){
    sum+=ratios[i];
    // Leave subpixel rounding room for flex items and their gaps.
    const height=(width-gap*(i-start)-.5)/sum;
    const full=height<=limit;
    if(full||i===ratios.length-1){
      // Match the preceding line rather than blowing up a lone last frame.
      const tailHeight=lines.at(-1)?.height??target;
      lines.push({start,end:i+1,height:full?height:tailHeight,full});
      start=i+1;sum=0;
    }
  }
  return lines;
}

// Keep articles as direct children for focus, selection and scroll bookmarks.
export function createAlbumLayout(grid){
  let ratios=[],lastWidth=0;
  function arrange(width){
    if(!ratios.length||!width||width===lastWidth)return;
    lastWidth=width;
    const gap=Math.min(18,Math.max(12,Math.round(width*.017)));
    grid.style.setProperty("--print-gap",gap+"px");
    const cells=grid.children;
    for(const {start,end,height} of albumLines(ratios,width,gap)){
      for(let i=start;i<end;i++){
        cells[i].style.setProperty("--print-width",(ratios[i]*height)+"px");
      }
    }
  }
  if(typeof ResizeObserver==="function"){
    const resize=new ResizeObserver(([entry])=>arrange(entry.contentRect.width));
    resize.observe(grid);
  }else window.addEventListener("resize",()=>arrange(grid.getBoundingClientRect().width));
  return next=>{
    // A new scan batch replaces the articles, not the containing column.
    // Reuse its last measured width instead of forcing a layout per batch.
    const knownWidth=lastWidth;
    ratios=next;lastWidth=0;
    grid.classList.toggle("justified",!!ratios.length);
    if(ratios.length)arrange(knownWidth||grid.getBoundingClientRect().width);
  };
}

// Up/down should follow the eye even when adjacent lines have different counts.
export function adjacentPrint(current,direction){
  const sibling=direction<0?"previousElementSibling":"nextElementSibling";
  let candidate=current[sibling];
  while(candidate&&candidate.offsetTop===current.offsetTop)candidate=candidate[sibling];
  if(!candidate)return null;
  const top=candidate.offsetTop,center=node=>node.offsetLeft+node.offsetWidth/2,x=center(current);
  let nearest=candidate,distance=Infinity;
  while(candidate&&candidate.offsetTop===top){
    const delta=Math.abs(center(candidate)-x);
    if(delta<distance){nearest=candidate;distance=delta;}
    candidate=candidate[sibling];
  }
  return nearest;
}
