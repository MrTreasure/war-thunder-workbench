import { createHash } from "node:crypto";
const countries = [
  "usa",
  "germany",
  "ussr",
  "britain",
  "japan",
  "china",
  "italy",
  "france",
  "sweden",
  "israel",
];
export function validateBaseline(value) {
  if (
    value.schemaVersion !== 1 ||
    !/^[a-f0-9]{40}$/.test(value.commit) ||
    value.manifest?.schemaVersion !== 4 ||
    JSON.stringify(Object.keys(value.manifest.countries || {}).sort()) !==
      JSON.stringify([...countries].sort())
  )
    throw Error("Invalid catalog baseline");
  const text = `export default ${JSON.stringify(value.manifest)};\n`;
  if (
    Buffer.byteLength(text) !== value.manifestBytes ||
    createHash("sha256").update(text).digest("hex") !== value.manifestSha256
  )
    throw Error("Catalog baseline index hash mismatch");
  for (const [country, e] of Object.entries(value.manifest.countries))
    if (
      e.key !== "country-" + country ||
      e.format !== "csv-js-v1" ||
      !/^[a-f0-9]{64}$/.test(e.sha256) ||
      !/^[a-f0-9]{64}$/.test(e.transportSha256) ||
      e.file !== `country-${country}.${e.transportSha256.slice(0, 16)}.js` ||
      !Number.isSafeInteger(e.bytes) ||
      e.bytes < 1 ||
      e.bytes > 64 * 1024 * 1024 ||
      !Number.isSafeInteger(e.transportBytes) ||
      e.transportBytes < 1 ||
      e.transportBytes > 64 * 1024 * 1024 ||
      !Number.isFinite(Date.parse(e.checkedAt))
    )
      throw Error("Invalid baseline country: " + country);
  return value;
}
