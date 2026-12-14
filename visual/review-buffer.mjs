// Keep compressed crops, never the scan player's reusable video/canvas.
// The source identity, decode mode and precise seek matter even when two
// album keys round to the same millisecond.
export function createReviewBuffer(encode) {
  const entries=new Map();
  const maxBytes=8*1024*1024;
  let bytes=0,active=0,reading=null;

  function drop(key) {
    const entry=entries.get(key);
    if(!entry)return;
    bytes-=entry.size;entries.delete(key);
  }
  function matches(entry,source,pick) {
    return entry && entry.source===source && entry.seek===pick.seek &&
      entry.time===pick.time && entry.exact===pick.exact;
  }
  function capture(source,key,image,pick,demanded) {
    const {w,h}=pick.crop;
    if(!demanded && (active>=2 || w*h>1920*1080))return null;
    if(matches(entries.get(key),source,pick))return entries.get(key).ready;
    drop(key);
    while(entries.size>=8)drop(entries.keys().next().value);
    const entry={source,seek:pick.seek,time:pick.time,exact:pick.exact,size:0};
    entries.set(key,entry);active++;
    // encode copies the crop synchronously before the reader advances.
    // Never await the optional JPEG on the thumbnail path.
    entry.ready=(async()=>{
      try {
        const blob=await encode(image,pick);
        if(!blob || blob.size>maxBytes){
          if(entries.get(key)===entry)drop(key);
          return blob||null;
        }
        if(entries.get(key)===entry){
          bytes+=blob.size;entry.size=blob.size;
          while(bytes>maxBytes)drop(entries.keys().next().value);
        }
        return blob;
      }catch{
        if(entries.get(key)===entry)drop(key);
        return null;
      }finally{active--;}
    })();
    return entry.ready;
  }

  // The thumbnail reader consumes seeks in ascending order. Share only the
  // one currently being read, never wait for the remainder of a batch.
  function follow(source,items,keyOf,canWarm){
    const queue=items.slice().sort((a,b)=>a.pick.seek-b.pick.seek);
    let current;
    function next(){
      const item=queue.shift();
      if(!item){current=null;return;}
      const {seek,time,exact}=item.pick;
      reading=current={source,seek,time,exact,key:keyOf(item)};
    }
    function finish(){
      if(reading===current)reading=null;
      current?.resolve?.(null);
      current=null;
    }
    next();
    function frame(image,pick,i){
      if(!current||reading!==current)return;
      const key=keyOf(items[i]);
      if(current.key!==key||!matches(current,source,pick)){finish();return;}
      const wanted=!!current.resolve;
      const job=wanted||canWarm(key)?capture(source,key,image,pick,wanted):null;
      current.resolve?.(job);
      reading=null;
      next();
    }
    return {frame,finish};
  }
  function lookup(source,key,pick){
    const entry=entries.get(key);
    if(matches(entry,source,pick))return entry.ready;
    const pending=reading;
    if(pending?.key!==key||!matches(pending,source,pick))return null;
    return pending.ready??=new Promise(resolve=>{pending.resolve=resolve;});
  }
  function clear(){reading?.resolve?.(null);reading=null;entries.clear();bytes=0;}
  return {follow,lookup,clear};
}
