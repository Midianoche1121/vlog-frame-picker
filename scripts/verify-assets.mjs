import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { assetHashes, sourceRoot } from "./reframe-files.mjs";

const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== "--source-only")) {
  throw new Error("Usage: node scripts/verify-assets.mjs [--source-only]");
}
const expected = new Set(Object.keys(assetHashes));
if (args.includes("--source-only")) {
  const visionDir = "vendor/travel-vision";
  const topiqDir = "vendor/topiq-tf";
  const manifests = await Promise.all([visionDir, topiqDir].map(async dir =>
    JSON.parse(await readFile(path.join(sourceRoot, dir, "weights.json"), "utf8"))
  ));
  for (const shard of manifests[0].shards) expected.delete(`${visionDir}/${shard.name}`);
  for (const [name] of manifests[1].parts) expected.delete(`${topiqDir}/${name}`);
}

// Check both the file list and file contents before packaging the site.
const entries = await readdir(sourceRoot, { recursive: true, withFileTypes: true });
const found = new Set();
for (const entry of entries) {
  if (entry.isDirectory()) continue;
  const file = path.join(entry.parentPath, entry.name);
  const name = path.relative(sourceRoot, file).split(path.sep).join("/");
  if (!entry.isFile() || !expected.has(name)) {
    throw new Error(`Unexpected release asset: ${name}`);
  }
  const actual = createHash("sha256").update(await readFile(file)).digest("hex");
  if (actual !== assetHashes[name]) throw new Error(`SHA-256 mismatch: ${name}`);
  found.add(name);
}
for (const name of expected) {
  if (!found.has(name)) throw new Error(`Missing release asset: ${name}`);
}
console.log(`Verified ${found.size} release assets.`);
