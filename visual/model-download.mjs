import {tensorRuntime} from "./model.mjs?edition=101";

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

function finishedShard(model, bytes) {
  // Requests already in flight can finish after a sibling failed.
  if (model.phase !== "downloading") return;
  model.loaded += bytes;
  notify();
}

async function readSceneWeights(root, spec, model) {
  const parts = [];
  for (let first = 0; first < spec.shards.length; first += 4) {
    const batch = await Promise.all(spec.shards.slice(first, first + 4).map(async shard => {
      const response = await fetch(new URL(shard.name, root));
      if (!response.ok) throw Error("旅行画面模型文件缺失");
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== shard.bytes) throw Error("旅行画面模型文件不完整");
      finishedShard(model, bytes.byteLength);
      return bytes;
    }));
    parts.push(...batch);
  }
  const buffer = new Uint8Array(spec.bytes);
  let offset = 0;
  for (const part of parts) {
    buffer.set(new Uint8Array(part), offset);
    offset += part.byteLength;
  }
  return buffer;
}

async function readAestheticWeights(root, spec, model) {
  const buffer = new Uint8Array(spec.size);
  let next = 0, offset = 0;
  const jobs = spec.parts.map(([name, size]) => {
    const at = offset;
    offset += size;
    return {name, size, at};
  });
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++];
      const response = await fetch(new URL(job.name, root));
      if (!response.ok) throw Error("美学权重不可用 " + job.name);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length !== job.size) throw Error("美学权重分片不完整");
      buffer.set(bytes, job.at);
      finishedShard(model, bytes.byteLength);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return buffer;
}

async function readManifest(root, model) {
  const response = await fetch(new URL("weights.json", root));
  if (!response.ok) throw Error(model.name + "模型清单读取失败");
  return response.json();
}

export async function loadWeightModel(key, initialize) {
  const model = {...bundles[key], phase: "preparing", loaded: 0};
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
      const buffer = key === "scene"
        ? await readSceneWeights(root, spec, model)
        : await readAestheticWeights(root, spec, model);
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
