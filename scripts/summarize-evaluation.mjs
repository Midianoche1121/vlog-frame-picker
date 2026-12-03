import { readFile } from "node:fs/promises";

const record = JSON.parse(await readFile(new URL("../docs/evaluation-data.json", import.meta.url), "utf8"));

function printRate(label, rows, numerator, denominator) {
  let count = 0;
  let total = 0;
  for (const row of rows) {
    const matched = row[numerator];
    const samples = row[denominator];
    if (!Number.isSafeInteger(samples) || samples <= 0 ||
        !Number.isSafeInteger(matched) || matched < 0 || matched > samples) {
      throw new Error(`Invalid counts for ${row.source} in ${label}`);
    }
    count += matched;
    total += samples;
  }
  if (!total) throw new Error(`No observations for ${label}`);
  console.log(`${label}（${rows.length} 条）  ${count}/${total}  ${(100 * count / total).toFixed(1)}%`);
}

printRate("三类场景与标注一致", record.scene_leave_one_video_out.by_source, "matching", "samples");
printRate("历史基线首推明显不收", record.historical_first25.by_source, "baseline_reject", "baseline_photos");
printRate("历史阶段版首推明显不收", record.historical_first25.by_source, "stage_reject", "stage_photos");
printRate("当前方案首推明确不收", record.release_by_source, "reject", "photos");
