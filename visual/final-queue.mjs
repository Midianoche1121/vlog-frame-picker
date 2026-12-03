import {editorialMerit} from "./photo-quality.mjs?edition=102";
import {firstUseQualified} from "./selection-policy.mjs?edition=102";

export const queuePolicyVersion = "all-qualified-moments-v1-scene-442e68e72b42";

function photoIdentity(p) {
  const {x, y, w, h} = p.crop;
  return [Math.round(p.time * 1e6), x, y, w, h].join("/");
}

// Stage one already covers the original shortlist. In stage two, score a
// different qualified moment from each stretch before revisiting that stretch.
// Publication diversity is applied after scoring, when selecting the album.
export function expandFinalQueue(options, primary) {
  const seen = new Set(primary.map(photoIdentity));
  const priority = new Map();
  const bucketOf = p => Math.floor(p.time / 60);
  for (const p of primary) {
    const bucket = bucketOf(p);
    priority.set(bucket, (priority.get(bucket) || 0) + 1);
  }
  const byMinute = new Map();
  for (const p of options) {
    if (!p.crop || !p.editorial || p.poseOption || p.sameMoment || !Number.isFinite(p.time)) continue;
    const key = photoIdentity(p);
    if (seen.has(key)) continue;
    const merit = editorialMerit(p);
    if (!Number.isFinite(merit) || !firstUseQualified(p, merit)) continue;
    seen.add(key);
    const minute = bucketOf(p);
    if (!byMinute.has(minute)) byMinute.set(minute, []);
    byMinute.get(minute).push({p, merit});
  }
  const rows = [];
  const order = (a, b) => b.merit - a.merit || a.p.time - b.p.time || photoIdentity(a.p).localeCompare(photoIdentity(b.p));
  for (const [minute, members] of byMinute) {
    members.sort(order).forEach((row, index) => rows.push({...row, turn: (priority.get(minute) || 0) + index}));
  }
  return rows.sort((a, b) => a.turn - b.turn || order(a, b)).map(row => row.p);
}
