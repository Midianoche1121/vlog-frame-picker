import {readTensor} from "./scan-scheduling.mjs?edition=108";
import {tensorRuntime} from "./model.mjs?edition=109";
import {loadTravelVision} from "./travel-vision.mjs?edition=109";
import {loadPooledFoodFeatures} from "./photo-semantic.mjs?edition=109";

const semanticSize = 768, appearanceSize = 960, textureSize = 1088, descriptorSize = 1024;
let loading;

// Keep previously saved photo preferences readable after replacing the image encoder.
// This projection was trained on paired outputs from the old and new visual models.
export function loadTravelDescriptor() {
  loading ??= Promise.all([
    tensorRuntime(), loadTravelVision(), loadPooledFoodFeatures({multiscale:true}),
    fetch(new URL("./travel-descriptor.bin", import.meta.url)).then(response => {
      if (!response.ok) throw Error("照片偏好特征读取失败");
      return response.arrayBuffer();
    })
  ]).then(([tf, vision, appearance, bytes]) => {
    const rows = semanticSize + appearanceSize + textureSize;
    const count = rows * descriptorSize;
    if (bytes.byteLength !== count + 8 * descriptorSize) throw Error("照片特征权重不完整");
    const packed = new Int8Array(bytes, 0, count);
    const scales = new Float32Array(bytes, count, descriptorSize);
    const matrix = Float32Array.from(packed, (value, i) => value * scales[i % descriptorSize]);
    const weights = tf.tensor2d(matrix, [rows, descriptorSize]);
    const bias = tf.tensor1d(new Float32Array(bytes, count + 4 * descriptorSize, descriptorSize));
    return async images => {
      const [semantic, {pooled,texture}] = await Promise.all([vision.encode(images), appearance(images)]);
      const result = tf.tidy(() => {
        const vectors = tf.tensor2d(pooled, [images.length, appearanceSize]);
        const norm = vectors.square().sum(1, true).sqrt().maximum(1e-8);
        const scales = tf.tensor2d(texture,[images.length,textureSize]).div(Math.sqrt(12));
        const inputs = tf.concat([tf.tensor2d(semantic), vectors.div(norm), scales], 1);
        const projected = inputs.matMul(weights).add(bias).relu();
        return projected.div(projected.square().sum(1, true).sqrt().maximum(1e-8));
      });
      try {
        return {semantic, pooled, texture, descriptor:await readTensor(result)};
      } finally { result.dispose(); }
    };
  }).catch(error => { loading = null; throw error; });
  return loading;
}
