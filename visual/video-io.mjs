import {visibleTimeout} from "./scan-scheduling.mjs";
import { clamp } from "./geometry.mjs";

// Some static hosts stream MP4s without a seekable HTTP range. Opening a local
// blob lets the playhead reach any frame as soon as the player is available.
export async function fetchVideoFile(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("影片读取失败");
  const file = await response.blob();
  signal.throwIfAborted();
  return file;
}

export function mediaEvent(element, name, timeout = 8000, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cancelTimeout = visibleTimeout(() => finish(new Error("读取素材超时")), timeout);
    const success = () => finish();
    const failed = () => finish(new Error("浏览器无法解码此素材"));
    const aborted = () => finish(signal.reason || new DOMException("Aborted", "AbortError"));
    function finish(error) {
      cancelTimeout();
      signal?.removeEventListener("abort", aborted);
      element.removeEventListener(name, success);
      element.removeEventListener("error", failed);
      if (error) reject(error);
      else resolve();
    }
    signal?.addEventListener("abort", aborted, {once: true});
    element.addEventListener(name, success, { once: true });
    element.addEventListener("error", failed, { once: true });
  });
}

export async function openVideo(url,{metadataOnly=false,signal}={}) {
  const video = document.createElement("video");
  video.preload = metadataOnly?"metadata":"auto";
  video.muted = true;
  video.playsInline = true;
  const ready = mediaEvent(video,metadataOnly?"loadedmetadata":"loadeddata",metadataOnly?30000:url.startsWith("blob:")?15000:45000,signal);
  video.src = url;
  if(metadataOnly)video.load();
  try {
    await ready;
    return video;
  } catch (error) {
    if(metadataOnly && !signal?.aborted && url.startsWith("blob:") && !video.error){
      // Some browsers defer metadata preloading on a detached, paused player.
      if(video.readyState>=1)return video;
      video.preload="auto";
      const retry=mediaEvent(video,"loadedmetadata",10000,signal);
      video.load();
      try{await retry;return video;}catch(retryError){error=retryError;}
    }
    releaseVideo(video);
    throw error;
  }
}

export function releaseVideo(video) {
  video.pause();
  video.removeAttribute("src");
  video.load();
}

export async function seekVideo(video, time, signal) {
  signal?.throwIfAborted();
  const position = clamp(time, 0, Math.max(0, video.duration - 0.025));
  if (video.readyState >= 2 && Math.abs(video.currentTime - position) < 0.0005 && !video.seeking) return;
  const ready = mediaEvent(video, "seeked", 8000, signal);
  video.currentTime = position;
  await ready;
}

export function saveDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
