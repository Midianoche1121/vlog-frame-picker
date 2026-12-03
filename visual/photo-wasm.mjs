// Invoke once from the shared runtime immediately after tf.ready(), before loading any models.
const wasmRoot = new URL('./vendor/scene-semantic/wasm/', import.meta.url)
let pending
async function setup(tf) {
  if (tf.getBackend() !== 'cpu' || typeof WebAssembly === 'undefined') return tf.getBackend()
  try {
    await new Promise((resolve,reject) => {
      const script = document.createElement('script')
      script.src = new URL('tf-backend-wasm.min.js',wasmRoot).href
      script.onload = resolve
      script.onerror = () => { script.remove(); reject(new Error('本地 WASM 组件载入失败')) }
      document.head.append(script)
    })
    tf.wasm.setWasmPaths(wasmRoot.href)
    tf.wasm.setThreadsCount(1)
    if (await tf.setBackend('wasm')) return 'wasm'
  } catch {
    // CSP, older browsers, and a missing optional binary can all leave plain CPU available.
  }
  await tf.setBackend('cpu')
  return 'cpu'
}
export function enableLocalWasmIfNeeded(tf) {
  pending ??= setup(tf)
  return pending
}
