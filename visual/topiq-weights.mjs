import {tensorRuntime} from "./model.mjs?edition=109";
import {loadWeightModel} from "./model-download.mjs?edition=109";

let archive, model;

function weightArchive() {
  archive ??= loadWeightModel("aesthetic", async (spec, readWeights) => {
    const buffer = await readWeights();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
    const hash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
    if (hash !== spec.sha256) throw Error("照片精评权重校验失败");
    return {spec, buffer};
  }).catch(error => {
    archive = null;
    throw error;
  });
  return archive;
}

// Scanning only needs the verified archive. Expand the quantized tensors on the first crop.
export async function prepareTOPIQWeights() {
  await (model || weightArchive());
}

async function initialize() {
  const [tf, {spec, buffer}] = await Promise.all([tensorRuntime(), weightArchive()]);
  const values = tf.tidy(() => spec.weights.map(item => {
    if (item.shapeOnly) return item.value;
    if (item.value) return tf.tensor(item.value, item.shape);
    const count = item.shape.reduce((a, b) => a * b, 1);
    if (item.f !== undefined) return tf.tensor(new Float32Array(buffer.buffer, item.f, count).slice(), item.shape);
    const channels = item.shape.at(-1);
    const scale = new Float32Array(buffer.buffer, item.scale, channels);
    const quantized = new Int8Array(buffer.buffer, item.q, count);
    const values = new Float32Array(count);
    for (let i = 0; i < count; i++) values[i] = quantized[i] * scale[i % channels];
    return tf.tensor(values, item.shape);
  }));
  archive = null;
  return {tf, values};
}

export function loadTOPIQModel() {
  model ??= initialize().catch(error => {
    model = null;
    throw error;
  });
  return model;
}
