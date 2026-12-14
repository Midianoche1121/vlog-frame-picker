import {visibleTimeout} from "./scan-scheduling.mjs?edition=108";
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

// A file picker can return after its tab has lost focus. Some browsers then
// hold loadeddata indefinitely. Use the same local WebCodecs reader as the
// scanner in that case, keeping one reusable surface for playhead consumers.
const indexedPlayers = new WeakMap();
export async function indexedPlayer(file, signal) {
  const {Input, BlobSource, ALL_FORMATS, CanvasSink} = await import("./vendor/mediabunny-1.66.2.mjs");
  signal.throwIfAborted();
  const input = new Input({formats: ALL_FORMATS, source: new BlobSource(file)});
  const dispose = () => input.dispose();
  signal.addEventListener("abort", dispose, {once:true});
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !await track.canDecode()) throw Error("视频轨道不可用");
    const duration = await input.computeDuration();
    const first = await track.getFirstTimestamp();
    const offset = first < 0 || first >= duration ? first : 0;
    const sink = new CanvasSink(track, {poolSize:1});
    // CanvasSink owns one reusable frame. The scan player grants exclusive
    // access until the caller has consumed it, including asynchronous reads.
    let surface;
    const toTrack = time => Math.max(first,time+offset);
    const draw = (frame,time,job) => {
      signal.throwIfAborted();
      job?.throwIfAborted();
      if (!frame) throw Error("当前时间没有可读画面");
      if (!surface) {
        surface = frame.canvas;
        surface.videoWidth = surface.width;
        surface.videoHeight = surface.height;
        surface.duration = duration;
      } else if (surface !== frame.canvas) {
        surface.getContext("2d").drawImage(frame.canvas,0,0);
      }
      surface.currentTime = time;
    };
    const seek = async (time,job) => {
      signal.throwIfAborted();
      draw(await sink.getCanvas(toTrack(time)),time,job);
    };
    seek.samples = async (times,job,sample) => {
      const values = [];
      for await (const frame of sink.canvasesAtTimestamps(times.map(toTrack))) {
        draw(frame,times[values.length],job);
        values.push(sample(surface));
      }
      if (values.length !== times.length) throw Error("相邻画面读取不完整");
      return values;
    };
    await seek(0);
    indexedPlayers.set(surface, seek);
    return surface;
  } catch (error) {
    signal.removeEventListener("abort", dispose);
    if (!signal.aborted) dispose();
    throw error;
  }
}

// Read in the selection event, before the workspace's lazy import. If the
// browser defers the native player, let the first usable decoder win.
export function prepareImport(file) {
  const url = URL.createObjectURL(file);
  const native = new AbortController(), fallback = new AbortController();
  const player = openVideo(url, {signal: native.signal});
  let started = false;
  const page = document;
  let tryIndexed, watchdog;
  const onVisibility = () => { if (page.hidden) tryIndexed(); };
  const background = new Promise(resolve => {
    tryIndexed = () => {
      if (started || fallback.signal.aborted || typeof VideoDecoder !== "function") return;
      started = true;
      // An unsupported codec still has the original, visible-tab player.
      indexedPlayer(file, fallback.signal).then(resolve, () => {});
    };
    // A different window can cover the page before visibilitychange fires.
    page.addEventListener("visibilitychange", onVisibility);
    globalThis.addEventListener?.("blur", tryIndexed);
    if (page.hidden || page.hasFocus?.() === false) tryIndexed();
    else watchdog = setTimeout(tryIndexed, 1200);
  });
  const unwatch = () => {
    clearTimeout(watchdog);
    page.removeEventListener("visibilitychange", onVisibility);
    globalThis.removeEventListener?.("blur", tryIndexed);
  };
  const ready = Promise.race([player,background]).then(video => {
    unwatch();
    if (indexedPlayers.has(video)) native.abort();
    else fallback.abort();
    return video;
  }, error => {unwatch();fallback.abort();throw error;});
  // Decoding can fail before the workspace is available to handle the error.
  ready.catch(() => {});
  let closed = false;
  return {
    ready,
    close() {
      if (closed) return;
      closed = true;
      unwatch();
      native.abort();
      fallback.abort();
      player.then(releaseVideo, () => {});
      URL.revokeObjectURL(url);
    }
  };
}

// Chrome may postpone loading a new, paused video until its tab is visible.
// Reuse the already decoded import player. Hold its playhead exclusively until
// the caller has sampled the frame (including asynchronous portrait checks).
export function scanPlayer(video) {
  let tail = Promise.resolve();
  return async function acquire(signal) {
    signal?.throwIfAborted();
    const previous = tail;
    let release;
    tail = new Promise(resolve => { release = resolve; });
    await previous;
    if (signal?.aborted) {
      release();
      signal.throwIfAborted();
    }
    return { video, release };
  };
}

export async function acquireVideo(asset, signal) {
  if (asset.scanPlayer) return asset.scanPlayer(signal);
  const video = await openVideo(asset.url, {signal});
  return {video, release: () => releaseVideo(video)};
}

export async function seekVideo(video, time, signal) {
  signal?.throwIfAborted();
  const position = clamp(time, 0, Math.max(0, video.duration - 0.025));
  const indexed = indexedPlayers.get(video);
  if (indexed) return indexed(position, signal);
  if (video.readyState >= 2 && Math.abs(video.currentTime - position) < 0.0005 && !video.seeking) return;
  const ready = mediaEvent(video, "seeked", 8000, signal);
  video.currentTime = position;
  await ready;
}

// Consume each frame before the decoder reuses its canvas. A monotonic
// batch can decode adjacent frames without seeking to the same key twice.
export async function sampleNeighbors(video,times,signal,sample) {
  signal.throwIfAborted();
  const indexed = indexedPlayers.get(video);
  if (indexed) return indexed.samples(times,signal,sample);
  const values = [];
  for (const time of times) {
    await seekVideo(video,time,signal);
    signal.throwIfAborted();
    values.push(sample(video));
  }
  return values;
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
