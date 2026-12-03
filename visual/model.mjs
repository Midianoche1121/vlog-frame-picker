let loading;
const scripts = new Map();

function loadScript(name) {
  if (scripts.has(name)) return scripts.get(name);
  const loaded = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("vendor/" + name, import.meta.url).href;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error("模型运行库加载失败"));
    };
    document.head.append(script);
  }).catch((error) => {
    scripts.delete(name);
    throw error;
  });
  scripts.set(name, loaded);
  return loaded;
}

let runtime;
export function tensorRuntime(){
  runtime??=(async()=>{
    if(!Object.hasOwn(globalThis,"regeneratorRuntime"))globalThis.regeneratorRuntime=undefined;
    await loadScript("tf.min.js");
    if(typeof globalThis.tf?.ready!=="function")throw Error("视觉模型运行库初始化失败");
    try{await globalThis.tf.ready();}catch{await globalThis.tf.setBackend("cpu");}
    if(globalThis.tf.getBackend()==="cpu"){
      const {enableLocalWasmIfNeeded}=await import("./photo-wasm.mjs");
      await enableLocalWasmIfNeeded(globalThis.tf);
    }
    return globalThis.tf;
  })().catch(error=>{runtime=null;throw error;});
  return runtime;
}
async function loadModel() {
  // The vendored regenerator shim assigns this global in strict mode. Giving it
  // a binding lets it install normally under the site's script-src 'self' policy.
  await tensorRuntime();
  await loadScript("coco-ssd.min.js");
  const options = { base: "lite_mobilenet_v2", modelUrl: new URL("vendor/coco/model.json", import.meta.url).href };
  return globalThis.cocoSsd.load(options);
}

export function detector() {
  loading ??= loadModel().catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}

let faceLoading;
export function neuralFaceDetector(){
  faceLoading??=(async()=>{
    await tensorRuntime();
    await loadScript("blazeface/blazeface.min.umd.js");
    const modelUrl=new URL("vendor/blazeface/model.json",import.meta.url).href;
    return globalThis.blazeface.load({modelUrl,maxFaces:8,scoreThreshold:.82});
  })().catch(error=>{faceLoading=null;throw error;});
  return faceLoading;
}
