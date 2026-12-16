import { createHash } from "node:crypto";
import { countryBody, encodeCsv } from "../src/country-csv.mjs";

const hash = (text) => createHash("sha256").update(text).digest("hex");
export function fieldEvidence(normalization, row) {
  if (row.sourceEvidence && row.sourceEvidenceRef !== undefined)
    throw Error("Ambiguous source evidence");
  if (row.sourceEvidenceRef === undefined) return row.sourceEvidence;
  const proof = normalization.evidenceByHash?.[row.sourceEvidenceRef];
  if (!proof || hash(JSON.stringify(proof)) !== row.sourceEvidenceRef)
    throw Error("Source evidence reference mismatch");
  return proof;
}
export function compactEvidence(value) {
  const n = value.datamineNormalization;
  if (!n?.fields) return value;
  const proofs = {};
  for (const row of Object.values(n.fields)) {
    const proof = fieldEvidence(n, row);
    if (!proof) continue;
    const id = hash(JSON.stringify(proof));
    proofs[id] = proof;
    delete row.sourceEvidence;
    row.sourceEvidenceRef = id;
  }
  if (Object.keys(proofs).length) n.evidenceByHash = proofs;
  else delete n.evidenceByHash;
  return value;
}

// Only the transport projection drops duplicate facts. Never mutate the canonical records.
export function projectUnit(unit, hasParts) {
  const reward = unit.datamineRewards;
  if (reward) {
    delete reward.sources;
    if (
      reward.status === "available" &&
      reward.rp &&
      ["ab", "rb", "sb"].every((mode) => reward.sl?.[mode]) &&
      unit.wikiDetails?.rewards
    )
      delete unit.wikiDetails.rewards;
  }
  const fields = unit.datamineConfig?.fields;
  if (fields) {
    delete fields.gameModel;
    delete fields.weapons;
    if (hasParts) delete fields.modifications;
  }
  return unit;
}
// The CSV dictionary reuses equal subtrees by JSON signature. Normalize key
// order once so decoded snapshots and independently generated inputs agree.
function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, ordered(value[key])]),
  );
}
export function projectCountry(payload, rewardSources) {
  const body = structuredClone(payload);
  body.rewardSources = rewardSources;
  const project = (unit) => projectUnit(unit, !!body.modifications[unit.id]?.items.length);
  for (const tree of Object.values(body.trees))
    for (const rank of tree?.ranks ?? [])
      for (const node of [...rank.research, ...rank.special])
        for (const unit of node.members) project(unit);
  for (const { unit } of body.previewVehicles) project(unit);
  return ordered(body);
}

// Prefer the actual previous snapshot label only when the entire previous CSV
// is reproduced byte for byte. This also works across independent build hosts.
export function countrySnapshot(body, prior) {
  const global = body.datamine;
  if (prior?.datamine && prior.datamine.commit !== global.commit) {
    const previous = { ...body, datamine: prior.datamine };
    const csv = encodeCsv(countryBody(previous));
    if (hash(csv) === prior.sha256) return { body: previous, csv };
  }
  return { body, csv: encodeCsv(countryBody(body)) };
}
