// One request at a time per job ID. Closing a film must not deliver its
// candidates, progress, or model notifications to the next one.
let shared,nextId=0;
function channel(){
  const worker=new Worker(new URL("./vision-worker.mjs?edition=110",import.meta.url),{type:"module"});
  const jobs=new Map();
  const connection={request,release,weights:null,owner:null};
  function close(reason){
    if(shared===connection)shared=null;
    worker.terminate();
    connection.closed=true;
    for(const job of jobs.values())job.finish(reason);
  }
  function release(owner){
    if(owner!==connection.owner)return;
    connection.weights=null;
    connection.owner=null;
    for(const job of jobs.values())job.finish(new DOMException("影片已更换","AbortError"));
    worker.postMessage({type:"release",owner});
  }
  worker.onerror=e=>{e.preventDefault();close(Error("独立识别线程不可用"));};
  worker.onmessageerror=()=>close(Error("未能读取识别结果"));
  worker.onmessage=({data})=>{
    if(data.lost){close(Error("图形加速中断"));return;}
    if(data.weights){
      if(data.owner!==connection.owner)return;
      for(const job of jobs.values())if(job.type==="prepare")job.reset();
      connection.weights?.(data.model,data.weights);
      return;
    }
    const job=jobs.get(data.id);
    if(!job)return;
    if(data.progress){job.reset();job.progress?.(...data.progress);return;}
    if(data.error)job.finish(Object.assign(Error(data.error),{code:data.code}));
    else job.finish(null,data.result);
  };
  function request(type,payload,signal,progress){
    signal.throwIfAborted();
    if(connection.closed)return Promise.reject(Error("选片线程已关闭"));
    const id=++nextId;
    return new Promise((resolve,reject)=>{
      let timer;
      function finish(error,result){
        clearTimeout(timer);jobs.delete(id);
        signal.removeEventListener("abort",abort);
        if(error)reject(error);else resolve(result);
      }
      function abort(){
        worker.postMessage({type:"cancel",id});
        finish(signal.reason);
      }
      function reset(){
        clearTimeout(timer);
        timer=setTimeout(()=>close(Error("选片线程未响应")),type==="open"?20000:150000);
      }
      signal.addEventListener("abort",abort,{once:true});
      jobs.set(id,{finish,progress,type,reset});
      reset();
      try{worker.postMessage({owner:connection.owner,type,id,payload});}
      catch(e){finish(e);}
    });
  }
  return connection;
}
export async function connectVision(asset,onWeights){
  if(asset.compute||!asset.blob||typeof Worker!=="function"||typeof OffscreenCanvas!=="function"||typeof VideoDecoder!=="function")return;
  const {blob,width,height,duration}=asset,signal=asset.controller.signal;
  signal.throwIfAborted();
  let client;
  try{client=shared??=channel();}catch{return;}
  const owner=++nextId;
  if(client.owner)client.release(client.owner);
  client.owner=owner;
  client.weights=onWeights;
  const release=()=>client.release(owner);
  signal.addEventListener("abort",release,{once:true});
  try{
    await client.request("open",{blob,width,height,duration},signal);
    signal.throwIfAborted();
  }catch{
    release();signal.removeEventListener("abort",release);
    signal.throwIfAborted();
    return;
  }
  // Fall back only on transport failure, never bypass a failed model check.
  // Dispatch a single compute batch at a time. The independent segment
  // reader can still decode the next window while recognition runs.
  let busy;
  asset.compute=async(type,payload,job,progress,local)=>{
    while(busy)await busy;
    job.throwIfAborted();
    signal.throwIfAborted();
    if(client.owner!==owner)throw new DOMException("影片已更换","AbortError");
    let releaseSlot;
    busy=new Promise(resolve=>{releaseSlot=resolve;});
    try{return await client.request(type,payload,job,progress);}
    catch(error){
      signal.throwIfAborted();job.throwIfAborted();
      if(!client.closed||!local)throw error;
      delete asset.compute;delete asset.weightState;
      return local();
    }finally{
      busy=null;
      releaseSlot();
    }
  };
}
