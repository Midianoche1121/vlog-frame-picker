import pico from "./vendor/photo-face/pico.mjs";

const maxDimension = 448;
const minFaceSize = 18;
const minClusterScore = 8;
let loading;

function makeDetector(classify) {
  let context, grayscale;
  return function detectFaces(source) {
    if (!source.width || !source.height) return [];
    const scale = Math.min(1, maxDimension / Math.max(source.width, source.height));
    const width = Math.round(source.width * scale);
    const height = Math.round(source.height * scale);
    if (Math.min(width, height) < minFaceSize) return [];

    if (!context) {
      const canvas = typeof OffscreenCanvas === "function"
        ? new OffscreenCanvas(width, height) : document.createElement("canvas");
      context = canvas.getContext("2d", {alpha: false, willReadFrequently: true});
    }
    if (context.canvas.width !== width) context.canvas.width = width;
    if (context.canvas.height !== height) context.canvas.height = height;
    context.drawImage(source, 0, 0, width, height);
    const rgba = context.getImageData(0, 0, width, height).data;
    if (grayscale?.length !== width * height) grayscale = new Uint8Array(width * height);
    for (let i = 0, j = 0; i < grayscale.length; i++, j += 4) {
      grayscale[i] = (2 * rgba[j] + 7 * rgba[j + 1] + rgba[j + 2]) / 10;
    }

    const windows = pico.run_cascade({pixels: grayscale, nrows: height, ncols: width, ldim: width}, classify, {
      minsize: minFaceSize, maxsize: Math.min(width, height), shiftfactor: .12, scalefactor: 1.15
    });
    // Neighboring positive windows vote for one face in this frame.
    return pico.cluster_detections(windows, .22)
      .filter(([, , , score]) => score >= minClusterScore)
      .sort((a, b) => b[3] - a[3])
      .map(([row, column, size, score]) => ({
        x: (column - size / 2) / width, y: (row - size / 2) / height,
        w: size / width, h: size / height,
        confidence: score / (score + 5) // Bounded relative support from overlapping detections.
      }));
  };
}

async function loadCascade() {
  const response = await fetch(new URL("./vendor/photo-face/facefinder.bin", import.meta.url));
  if (!response.ok) throw new Error("人脸检测模型加载失败");
  const buffer = await response.arrayBuffer();
  // Verify the size and format of the bundled 468-tree, depth-6 facefinder cascade.
  const view = new DataView(buffer);
  if (buffer.byteLength !== 239632 || view.getInt32(0, true) !== 3 ||
      view.getInt32(8, true) !== 6 || view.getInt32(12, true) !== 468) {
    throw new Error("人脸检测模型格式错误");
  }
  return makeDetector(pico.unpack_cascade(new Int8Array(buffer)));
}

export function loadFaceDetector() {
  loading ??= loadCascade().catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}
