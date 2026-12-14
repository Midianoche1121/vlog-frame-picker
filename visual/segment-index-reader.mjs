import {yieldProcessing} from "./scan-scheduling.mjs?edition=108";
const clamp=(value,low,high)=>Math.min(high,Math.max(low,value));
export const posterEdge=448;
export const sampleInterval=duration=>duration>240?2.5:clamp(duration/70,1.0,2.5);

export async function sampleTimes(duration,keyAt,signal){
  const step=sampleInterval(duration),last=Math.max(0,duration-.06),times=[Math.min(.06,last)];
  let cursor=times[0];
  while(cursor+step<last-.01){
    signal.throwIfAborted();
    const limit=cursor+step;
    // An indexed key frame allows the decoder to skip the preceding GOP entirely.
    // Long GOPs and unindexed formats keep the same upper bound on sample spacing.
    const key=keyAt?await keyAt(limit+.018):NaN;
    cursor=Number.isFinite(key)&&key>cursor+.68*step&&key<=limit+.025?key:limit;
    times.push(cursor);
  }
  if(last-cursor>step*.37)times.push(last);
  return times;
}

export async function openIndexedReader(asset){
  if(typeof VideoDecoder==="undefined")return null;
  let input;
  try{
    const {Input,BlobSource,UrlSource,ALL_FORMATS,CanvasSink,EncodedPacketSink}=await import("./vendor/mediabunny-1.66.2.mjs");
    input=new Input({formats:ALL_FORMATS,source:asset.blob?new BlobSource(asset.blob):new UrlSource(asset.url)});
    const track=await input.getPrimaryVideoTrack();
    if(!track || !await track.canDecode()){input.dispose();return null;}
    const first=await track.getFirstTimestamp(),offset=first<0||first>=asset.duration?first:0;
    const toTrack=t=>Math.max(first,t+offset);
    const packets=new EncodedPacketSink(track);
    const longest=Math.max(asset.width,asset.height);
    const scale=Math.min(1,posterEdge/longest);
    const sink=new CanvasSink(track,{width:Math.max(1,Math.round(asset.width*scale)),height:Math.max(1,Math.round(asset.height*scale)),fit:"contain",poolSize:1});
    return {
      async keyAt(t){
        const key=await packets.getKeyPacket(toTrack(t),{metadataOnly:true});
        return key?Math.max(0,key.timestamp-offset):NaN;
      },
      async read(times,inspect,signal){
        const rows=[];let index=0;
        for await(const frame of sink.canvasesAtTimestamps(times.map(toTrack))){
          signal.throwIfAborted();
          const seek=times[index++];
          if(frame){
            const row=await inspect(frame.canvas,Math.max(0,frame.timestamp-offset));
            rows.push({...row,seek,exact:true});
          }
        }
        if(times.length&&!rows.length)throw Error("未能从视频轨道读取画面。");
        return rows;
      },
      close(){input.dispose();}
    };
  }catch{input?.dispose();return null;}
}

// A single consumer requests one bounded window at a time. The worker owns the
// decoder; transferred frames are released as soon as the inspector has read them.
export async function openWorkerReader(asset,signal) {
  if (!asset.blob || typeof Worker !== "function" || typeof OffscreenCanvas !== "function") return null;
  signal.throwIfAborted();
  let worker;
  try {
    worker = new Worker(new URL("./segment-scan-worker.mjs?edition=110", import.meta.url), {type:"module"});
  } catch { return null; }

  let pending, closed = false;
  const abort = () => close(signal.reason);
  function close(error = new Error("视频解码线程已关闭")) {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", abort);
    worker.terminate();
    clearTimeout(pending?.timer);
    pending?.reject(error);
    pending = null;
  }
  worker.onerror = event => { event.preventDefault(); close(new Error(event.message || "视频解码线程未能运行")); };
  worker.onmessageerror = () => close(new Error("无法读取后台解码结果"));
  worker.onmessage = ({data}) => {
    const job = pending;
    clearTimeout(job?.timer);
    pending = null;
    if (!job) {
      if (Array.isArray(data.result)) for (const row of data.result) row?.bitmap?.close();
      return;
    }
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data.result);
  };
  function request(type, payload = {}) {
    if (closed) return Promise.reject(new Error("视频解码线程已关闭"));
    return new Promise((resolve, reject) => {
      const timer=setTimeout(()=>close(new Error("视频解码线程未响应")),type==="schedule"?90000:45000);
      pending = {resolve, reject, timer};
      try { worker.postMessage({type,...payload}); }
      catch (error) { close(error); }
    });
  }
  signal.addEventListener("abort", abort, {once:true});
  try {
    const ready = await request("open", {asset:{blob:asset.blob, width:asset.width, height:asset.height, duration:asset.duration}});
    if (!ready) { close(); return null; }
  } catch {
    close(); signal.throwIfAborted(); return null;
  }
  return {
    times: () => request("schedule"),
    async read(times, inspect) {
      const frames = await request("read", {times});
      try {
        signal.throwIfAborted();
        // JPEG encoding and sharpness checks run on the main thread even with worker decode.
        // Yield between frames, never inside a measurement or while a hidden tab is throttled.
        const rows=[];
        let sliceStart=performance.now();
        for(const {bitmap,time,seek,exact} of frames){
          rows.push({...inspect(bitmap,time),seek,exact});
          if(rows.length<frames.length&&!globalThis.document?.hidden&&performance.now()-sliceStart>=10){
            await yieldProcessing();
            signal.throwIfAborted();
            sliceStart=performance.now();
          }
        }
        return rows;
      } finally {
        for (const {bitmap} of frames) bitmap.close();
      }
    },
    close
  };
}
