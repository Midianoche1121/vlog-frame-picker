// Applied only to V4-positive actual crops. Unknown or missing features keep the original decision.
export function foodSubjectReviewer(spec) {
  if (!spec || spec.w?.length !== 768 || !Array.isArray(spec.text) || spec.text.length !== 11
      || spec.text.some(row => row.length !== 768)) throw new Error("餐食裁图复核参数不完整");
  const weights = Float32Array.from(spec.w);
  const text = spec.text.map(row => Float32Array.from(row));
  return function reviewFoodCrop(sig) {
    if (!sig || sig.length !== weights.length) return null;
    let norm = 0;
    for (const v of sig) norm += v * v;
    if (!Number.isFinite(norm) || norm < 1e-9) return null;
    const inv = 1 / Math.sqrt(norm);
    function cosine(row) {
      let z = 0;
      for (let i = 0; i < sig.length; i++) z += row[i] * sig[i];
      return z * inv;
    }
    const logit = spec.bias + cosine(weights);
    const sims = text.map(cosine);
    const edible = Math.max(...sims.slice(0, 4)), other = Math.max(...sims.slice(4));
    return {conflict: logit <= spec.maxFoodLogit && other - edible >= spec.minOtherLead,
            foodLogit: logit, otherLead: other - edible, rival: spec.groups[sims.indexOf(other, 4)]};
  };
}
