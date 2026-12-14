// Give other tasks a turn between batches, including when the page is not painting.
export function yieldProcessing() {
  if (globalThis.scheduler?.yield) return globalThis.scheduler.yield();
  return new Promise(resolve => {
    const {port1, port2} = new MessageChannel();
    port1.onmessage = () => { port1.close(); port2.close(); resolve(); };
    port2.postMessage(null);
  });
}

// Media and GPU callbacks can be suspended in a hidden tab. Only charge time
// against a stall timeout while the page is visible. Real error events still win.
export function visibleTimeout(expire, milliseconds) {
  const page = globalThis.document;
  let timer = null, started, remaining = milliseconds;
  function clear() {
    clearTimeout(timer);
    timer = null;
    page?.removeEventListener("visibilitychange", update);
  }
  function update() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
      remaining = Math.max(0, remaining - (performance.now() - started));
    }
    if (page?.hidden) return;
    started = performance.now();
    timer = setTimeout(() => { clear(); expire(); }, remaining);
  }
  page?.addEventListener("visibilitychange", update);
  update();
  return clear;
}

// TF.js WebGL normally waits for readback with a timer. Browsers can stretch
// every such poll to a second in a hidden tab. Read explicitly between model
// steps there, keeping the normal non-blocking path when the page is visible.
export async function readTensor(tensor,rows=false){
  if(tensor==null)return undefined;
  const sync=rows?"arraySync":"dataSync";
  if((globalThis.document?.hidden||typeof globalThis.WorkerGlobalScope==="function")&&globalThis.tf?.getBackend?.()==="webgl"&&typeof tensor[sync]==="function"){
    return tensor[sync]();
  }
  return rows?tensor.array():tensor.data();
}
