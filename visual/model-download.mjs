import {readSlices} from "./weight-reader.mjs";
import {tensorRuntime} from "./model.mjs?edition=109";

// The release sizes let the meter show the combined denominator without requesting
// the other model's manifest. Each loader supplies its actual size when it runs.
const bundles = {
  scene: {name: "场景识别", folder: "travel-vision", total: 99_391_488, loaded: 0, phase: "idle"},
  aesthetic: {name: "照片精评", folder: "topiq-tf", total: 70_360_080, loaded: 0, phase: "idle"}
};
const listeners = new Set();

export function modelDownloadProgress() {
  const models = Object.values(bundles);
  const loaded = models.reduce((sum, model) => sum + model.loaded, 0);
  const total = models.reduce((sum, model) => sum + model.total, 0);
  const percent = loaded === total ? 100 : Math.min(99, Math.round(100 * loaded / total));
  return {loaded, total, percent, models: models.map(({name, phase}) => ({name, phase}))};
}

export function observeModelDownloads(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(changed = null) {
  if (!listeners.size) return;
  const event = changed && {name: changed.name, phase: changed.phase};
  queueMicrotask(() => {
    for (const listener of listeners) {
      try { listener(event); }
      catch (error) { console.warn("下载进度显示失败", error); }
    }
  });
}

// Preserve only incomplete validated buffers between retries in this tab.
const partial = new Map();
const aestheticHashes = {
  "weights-00.bin": "3b90b4d269e59dd87b46f36c911cf2bab88a72acf276f4749b47b37cdeecaed0",
  "weights-01.bin": "04fe242bda58ffc0bd4affa6c2d24e1dbcbe74cb84989f09d530558866008758",
  "weights-02.bin": "a5071ffeb858e526df54f2fb73ce786702fdba1c1744446b062dc30cbf145240",
  "weights-03.bin": "aece09ed2c2ba7bfff500a9b633757a7cf75321fecf20bbfea21915dc97c4f03",
  "weights-04.bin": "28e89813a8aa0b21857938772043e5fb6f3b3822a4cc7730d09274a5f5455f31",
  "weights-05.bin": "a5212a0b10ac2fe024379b2629c0fcfcb5e2554756a59f55f825343907d82d35",
  "weights-06.bin": "362f2e2e2267e36cf958d2290775cd98c7154b92c46ab4a1243afa848814f169",
  "weights-07.bin": "c5f7797bc594efdc0152a6cf0d787f39a12c595616af5fc8ed04e34ea9d83355",
  "weights-08.bin": "d311e3f816aa8a1a4bc8fb303684da631bac50e74dd8896b2af94e4143ebfeed",
  "weights-09.bin": "b2f85d56fc2d6d5b2d9eaea5ba2d4b93bafb17754a67d16777f8dfa484e04a61",
  "weights-10.bin": "7a916d40513c07e773ae8f89b59f4b051bd705bb8d9e5d05780f21f2a602ba9a",
  "weights-11.bin": "28fac878cb765cca5614f37e6e1969d579bad063840b77a642cba6a691752b28",
  "weights-12.bin": "1c164420c31963c85ade1517f5f44e884510160e523e1b9698cfa547c1009bd5",
  "weights-13.bin": "de38b8f5922f178183294f0db08c9ce2657ef0b9d73a4b69786e9f6754c50bb4",
  "weights-14.bin": "2b6456c33620e2537e3f32544d9f46656fb400e72e43befbd2904a91be2f5532",
  "weights-15.bin": "703d25b3e47d4acb9ac825a4ddc41f7a38aeff0060834c77469901afba76211c",
  "weights-16.bin": "f4ffb9d83774f06d11ea38790b03f5a66a8c23020ac21cdd112a1a65de87d065"
};
async function readManifest(root, model) {
  const response = await fetch(new URL("weights.json", root), {signal: AbortSignal.timeout(45000)});
  if (!response.ok) throw Error(model.name + "模型清单读取失败");
  return response.json();
}

export async function loadWeightModel(key, initialize) {
  const model = {...bundles[key], phase: "preparing", loaded: partial.get(key)?.loaded || 0};
  bundles[key] = model;
  const root = new URL("./vendor/" + model.folder + "/", import.meta.url);
  notify();
  try {
    let spec;
    if (key === "scene") {
      await tensorRuntime();
      spec = await readManifest(root, model);
    } else {
      [, spec] = await Promise.all([tensorRuntime(), readManifest(root, model)]);
    }
    model.total = key === "scene" ? spec.bytes : spec.size;
    const result = await initialize(spec, async () => {
      model.phase = "downloading";
      notify();
      const files = key==="scene" ? spec.shards : spec.parts.map(([name,bytes])=>({name,bytes,sha256:aestheticHashes[name]}));
      const buffer = await readSlices(root,files,model.total,partial,key,loaded=>{
        model.loaded=loaded;
        notify();
      });
      model.phase = "initializing";
      notify();
      return buffer;
    });
    model.phase = "ready";
    notify(model);
    return result;
  } catch (error) {
    model.phase = "failed";
    notify(model);
    throw error;
  }
}
