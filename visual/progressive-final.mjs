import {expandFinalQueue, queuePolicyVersion} from "./final-queue.mjs?edition=102";

export const cropKey = (time, c) => [Math.round(time * 1e6), c.x, c.y, c.w, c.h].join("/");
export const pickKey = p => cropKey(p.time, p.crop);
export const queueVersion = model => model + "/" + queuePolicyVersion + "/progressive-1";
export function visibleKeys(assessment) {
  return new Set([...assessment.primaryKeys, ...assessment.extensionKeys.slice(0, assessment.extensionDone)]);
}

// Keep the queue fixed across commits, format switches and an interrupted import.
// A previous release may have reusable scores, but it does not supply this queue.
export async function runFinalQueue({asset, format, model, primaryOptions, allOptions, originals,
  primaryFrom, resolveKeys, scoreBatch, check, progress, commit, yieldTurn, now = () => performance.now()}) {
  check();
  const version = queueVersion(model);
  const cached = asset.finalAssessment?.version === version && asset.finalAssessment.scope === format.scope
    ? asset.finalAssessment : null;
  if (cached?.phase === "complete") return cached;
  const recovered = cached && resolveKeys([...cached.primaryKeys, ...cached.extensionKeys], allOptions);
  const primary = recovered ? cached.primaryKeys.map(id => recovered.get(id)) : primaryFrom(primaryOptions);
  const extras = recovered ? cached.extensionKeys.map(id => recovered.get(id)) : expandFinalQueue(allOptions, primary);
  const state = recovered ? {...cached} : {
    version, scope: format.scope, phase: "primary",
    primaryKeys: primary.map(pickKey), extensionKeys: extras.map(pickKey),
    primaryMs: 0, extensionMs: 0, primaryDone: 0, extensionDone: 0, count: 0
  };
  const report = (phase, offset, total) => n => progress(n + offset, total, phase);
  if (!recovered) {
    const start = now();
    await scoreBatch(primary, false, report("primary", 0, primary.length));
    check();
    state.primaryDone = primary.length;
    state.primaryMs = Math.round(now() - start);
  }
  async function publish() {
    check();
    state.count = state.primaryDone + state.extensionDone;
    state.phase = state.extensionDone === extras.length ? "complete" : "extension";
    const snapshot = {...state};
    asset.finalAssessment = snapshot;
    await commit(snapshot);
    check();
  }
  await publish();
  const step = 12;
  while (state.extensionDone < extras.length) {
    await yieldTurn();
    check();
    const start = now(), offset = state.extensionDone, batch = extras.slice(offset, offset + step);
    await scoreBatch(batch, true, report("extension", offset, extras.length));
    check();
    state.extensionDone += batch.length;
    state.extensionMs += Math.round(now() - start);
    await publish();
  }
  return asset.finalAssessment;
}
