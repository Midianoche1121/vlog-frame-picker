// A failed request may be resumed in the same tab. A verified byte range is never counted twice.
export async function readSlices(root,files,size,partial,key,onProgress,{request=fetch,backoff=400,timeout=60000}={}){
  let offset=0;
  const jobs=files.map(({name,bytes,sha256})=>{
    const at=offset;offset+=bytes;
    if(!Number.isSafeInteger(bytes)||bytes<=0||!sha256)throw Error("模型分片清单无效");
    return {name,at,bytes,sha256};
  });
  if(offset!==size)throw Error("模型文件大小不匹配");
  const revision=JSON.stringify(jobs);
  if(partial.get(key)?.revision!==revision)
    partial.set(key,{revision,data:new Uint8Array(size),done:new Set(),loaded:0});
  const state=partial.get(key);
  onProgress(state.loaded);
  let next=0,failure;
  async function pull(job){
    for(let i=0;i<3;i++){
      let terminal=false;
      try{
        const res=await request(new URL(job.name,root),{signal:AbortSignal.timeout(timeout),cache:i?"reload":"default"});
        if(!res.ok){
          terminal=[400,401,403,404,410].includes(res.status);
          throw Error("模型分片暂不可用 ("+res.status+")");
        }
        const data=new Uint8Array(await res.arrayBuffer());
        if(data.length!==job.bytes)throw Error("模型分片不完整");
        const hash=await crypto.subtle.digest("SHA-256",data);
        const hex=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
        if(hex!==job.sha256)throw Error("模型文件校验失败");
        state.data.set(data,job.at);
        state.done.add(job.at);state.loaded+=job.bytes;
        onProgress(state.loaded);
        return;
      }catch(e){
        if(terminal||i===2)throw e;
        if(failure)return;
        await new Promise(resolve=>setTimeout(resolve,backoff*2**i));
      }
    }
  }
  async function worker(){
    while(!failure&&next<jobs.length){
      const job=jobs[next++];
      if(!state.done.has(job.at))try{await pull(job);}catch(e){failure??=e;}
    }
  }
  await Promise.all(Array.from({length:key==="scene"?4:3},worker));
  if(failure)throw failure;
  partial.delete(key);
  return state.data;
}
