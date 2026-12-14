import {openIndexedReader, sampleTimes} from "./segment-index-reader.mjs?edition=110";

let reader, duration;
const signal = new AbortController().signal;
self.onmessage = async ({data}) => {
  const transfer = [];
  try {
    let result;
    switch (data.type) {
      case "open":
        if (typeof OffscreenCanvas === "function" && typeof createImageBitmap === "function") {
          reader = await openIndexedReader(data.asset);
        }
        duration = data.asset.duration;
        result = Boolean(reader);
        break;
      case "schedule":
        result = await sampleTimes(duration, reader.keyAt, signal);
        break;
      case "read":
        result = await reader.read(data.times, async (canvas, time) => {
          const bitmap = await createImageBitmap(canvas);
          transfer.push(bitmap);
          return {bitmap, time};
        }, signal);
        break;
      default:
        throw new Error("未知的视频解码请求");
    }
    self.postMessage({result}, transfer);
  } catch (error) {
    for (const bitmap of transfer) bitmap.close();
    self.postMessage({error:error.message || "后台解码失败"});
  }
};
