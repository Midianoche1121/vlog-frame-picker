// The two models load at different points in the same selection session.
const bundles = {
  scene: {folder: "travel-vision", name: "场景识别", parallel: 4},
  aesthetic: {folder: "topiq-tf", name: "照片精评", parallel: 3}
};
const models = Object.values(bundles);
for (const model of models) {
  model.root = new URL("./vendor/" + model.folder + "/", import.meta.url);
  model.phase = "idle";
  model.loaded = 0;
  model.total = 0;
}

const listeners = new Set();
let lastTick;

export function modelDownloadProgress() {
  const loaded = models.reduce((sum, model) => sum + model.loaded, 0);
  const total = models.every(model => model.total > 0)
    ? models.reduce((sum, model) => sum + model.total, 0) : 0;
  const percent = total ? (loaded === total ? 100 : Math.min(99, Math.round(100 * loaded / total))) : null;
  return {loaded, total, percent, models: models.map(({name, phase}) => ({name, phase}))};
}

export function observeModelDownloads(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(phaseChanged = false, changedModel = null) {
  const {percent, loaded} = modelDownloadProgress();
  // If one manifest is unavailable, the UI can still report bytes as they arrive.
  const tick = percent ?? Math.floor(loaded / 1e6);
  if (!phaseChanged && tick === lastTick) return;
  lastTick = tick;
  for (const listener of listeners) listener(changedModel);
}

function manifest(model) {
  model.manifest ??= (async () => {
    const response = await fetch(new URL("weights.json", model.root));
    if (!response.ok) throw Error(model.name + "模型清单读取失败");
    const spec = await response.json();
    const scene = model === bundles.scene;
    const parts = scene ? spec.shards.map(({name, bytes}) => [name, bytes]) : spec.parts;
    const total = scene ? spec.bytes : spec.size;
    let offset = 0;
    const shards = parts.map(([name, size]) => {
      if (!Number.isSafeInteger(size) || size <= 0) throw Error(model.name + "权重分片大小无效");
      const shard = {name, size, start: offset};
      offset += size;
      return shard;
    });
    if (!offset || offset !== total) throw Error(model.name + "权重清单大小不符");
    model.total = total;
    notify(true);
    return {spec, shards};
  })().catch(error => {
    model.manifest = null;
    throw error;
  });
  return model.manifest;
}

async function readShard(model, shard, buffer, signal) {
  const response = await fetch(new URL(shard.name, model.root), {signal});
  if (!response.ok) throw Error(model.name + "权重分片读取失败");
  let received = 0;
  function append(chunk) {
    signal.throwIfAborted();
    if (received + chunk.byteLength > shard.size) throw Error(model.name + "权重分片大小不符");
    buffer.set(chunk, shard.start + received);
    received += chunk.byteLength;
    model.loaded += chunk.byteLength;
    notify();
  }
  const reader = response.body?.getReader?.();
  if (reader) {
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        append(value);
      }
    } finally {
      reader.releaseLock();
    }
  } else {
    append(new Uint8Array(await response.arrayBuffer()));
  }
  if (received !== shard.size) throw Error(model.name + "权重分片不完整");
}

async function readWeights(model, shards) {
  const buffer = new Uint8Array(model.total);
  const controller = new AbortController();
  let next = 0;
  async function worker() {
    while (next < shards.length) {
      controller.signal.throwIfAborted();
      await readShard(model, shards[next++], buffer, controller.signal);
    }
  }
  model.phase = "downloading";
  notify(true);
  try {
    await Promise.all(Array.from({length: Math.min(shards.length, model.parallel)}, worker));
  } catch (error) {
    controller.abort();
    throw error;
  }
  model.phase = "initializing";
  notify(true);
  return buffer;
}

export async function loadWeightModel(key, initialize) {
  const model = bundles[key];
  model.loaded = 0;
  model.phase = "preparing";
  notify(true);
  // Only the two small manifests are needed to know the combined denominator.
  // The other model's binary shards still wait for its actual consumer.
  for (const other of models) if (other !== model) manifest(other).catch(() => {});
  try {
    const {spec, shards} = await manifest(model);
    const result = await initialize(spec, () => readWeights(model, shards));
    model.phase = "ready";
    notify(true, model);
    return result;
  } catch (error) {
    model.phase = "failed";
    notify(true, model);
    throw error;
  }
}
