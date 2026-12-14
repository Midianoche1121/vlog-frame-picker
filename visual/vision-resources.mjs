// TF.js caches textures by shape. Scene recognition and the final crop
// scorer use different large shapes. Evict only already-free buffers at
// phase boundaries, keeping weights, compiled shaders and small buffers.
// During scoring, prefer reuse over eviction. Only drop one-off weight
// uploads or the largest workspaces when the inference shape changes.
export function trimVisionCache(tf, phase = "idle") {
  if (tf?.getBackend() !== "webgl") return;
  const pool = tf.backend().getTextureManager?.();
  if (!pool?.freeTextures || !pool.acquireTexture || !pool.releaseTexture) return;
  const env = tf.env();
  const key = "WEBGL_DELETE_TEXTURE_THRESHOLD";
  const previous = env.getNumber(key);
  try {
    // In the bundled runtime a key is rows_cols_format_packed. Match only
    // known float formats. The pool owns all allocation and deletion counts.
    env.set(key, 0);
    for (const [id, entries] of Object.entries(pool.freeTextures)) {
      if (!entries.length) continue;
      const match = /^(\d+)_(\d+)_(1|3)_(undefined|false|true)$/.exec(id);
      if (!match) continue;
      const [, rows, columns, format, flag] = match;
      const shape = [Number(rows), Number(columns)];
      const elements = shape[0] * shape[1];
      if (elements < 32768) continue;
      if (phase === "upload" &&
          (format !== "3" || flag !== "undefined" || elements < 1024 * 1024)) continue;
      if (phase === "resize" && elements < 2 * 1024 * 1024) continue;
      const packed = flag === "undefined" ? undefined : flag === "true";
      // RENDER for unpacked float32, UPLOAD for packed float32.
      const usage = format === "1" ? 0 : 1;
      if (usage === 0 && (packed || !env.getBool("WEBGL_RENDER_FLOAT32_ENABLED"))) continue;
      for (let n = entries.length; n > 0; n--) {
        const texture = pool.acquireTexture(shape, usage, packed);
        pool.releaseTexture(texture, shape, usage, packed);
        if (entries.length >= n) break;
      }
    }
  } finally {
    env.set(key, previous);
  }
}
