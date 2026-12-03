// Shared V4 pooled features feed the ImageNet post-pooling classifier.
// The actual crop focus remains the supervised travel-food CAM.
export async function loadFoodPrior(tf, localFile) {
  const spec=await localFile('food-prior.json')
  const buffer=await localFile('food-prior.bin',true,{length:spec.bytes,sha256:spec.sha256})
  const layers=[]
  let selection
  try {
    for (const layer of spec.layers) {
      const [out,inputs]=layer.shape
      const [qi,si,bi]=layer.offsets
      const quantized=new Int8Array(buffer,qi,out*inputs), scales=new Float32Array(buffer,si,out)
      const values=new Float32Array(out*inputs)
      // Store input-major so each infer can multiply without transposing on the GPU.
      for(let i=0;i<out;i++)for(let j=0;j<inputs;j++)values[j*out+i]=quantized[i*inputs+j]*scales[i]
      const w=tf.tensor2d(values,[inputs,out])
      layers.push({w,b:tf.tensor1d(new Float32Array(buffer,bi,out))})
    }
    selection=tf.tensor2d(Float32Array.from({length:1000},(_,i)=>spec.edible.includes(i)?1:0),[1000,1])
  } catch(error) {
    for(const {w,b} of layers){w.dispose();b.dispose()}
    selection?.dispose()
    throw error
  }
  return {
    // Caller owns a tf.tidy scope.
    predict(pooled,base) {
      const hidden=pooled.matMul(layers[0].w).add(layers[0].b).relu()
      const logits=hidden.matMul(layers[1].w).add(layers[1].b)
      const edible=tf.softmax(logits).matMul(selection).clipByValue(1e-6,1-1e-6)
      const p=base.slice([0,1],[-1,1])
      const boost=tf.sigmoid(tf.log(edible).sub(tf.log(tf.sub(1,edible))).add(spec.boostOffset))
      const next=tf.where(p.greaterEqual(spec.minBase),tf.maximum(p,boost),p)
      return tf.concat([tf.sub(1,next),next],1)
    },
    dispose(){for(const {w,b} of layers){w.dispose();b.dispose()}selection.dispose()}
  }
}
