// Compiled-record helpers, verified against isolated original client instructions.
// Callers must supply runtime rules, probabilities and seed. These functions do
// not compile BLK configuration or turn effect selection into vehicle destruction.
const f = Math.fround;
function uint(value, max = 0xffffffff) {
  if (!Number.isInteger(value) || value < 0 || value > max) throw new RangeError("Invalid effect integer");
}
function finite(value) {
  if (!Number.isFinite(value) || !Number.isFinite(f(value))) throw new RangeError("Invalid effect scalar");
}
function draw(seed) {
  seed = (seed + 0x9e3779b9) >>> 0;
  // The native multiply is 64-bit; Number multiplication loses low bits here.
  const product = BigInt((seed ^ (seed >>> 16)) >>> 0) * 0x21f0aaadn;
  const mixed = Number((product ^ (product >> 32n)) & 0xffffffffn);
  return { seed, value: (mixed >>> 9) / 8388608 };
}
export function selectDamageEffectRule(rules, event) {
  uint(event.kind, 1); uint(event.state, 255); uint(event.type, 65535); finite(event.damage);
  if (!Array.isArray(rules)) throw new TypeError("Missing compiled effect rules");
  let last = Infinity;
  for (const rule of rules) {
    uint(rule.kind, 1); uint(rule.state, 255); uint(rule.bits); finite(rule.threshold);
    if (f(rule.threshold) > last) throw new RangeError("Effect rules must be sorted by descending threshold");
    last = f(rule.threshold);
    if (!Array.isArray(rule.words) || rule.words.length < Math.ceil(rule.bits / 32))
      throw new RangeError("Incomplete effect type bitset");
    rule.words.forEach(word => uint(word));
  }
  if (event.type === 65535) return null;
  let fallback = null;
  for (const [index, rule] of rules.entries()) {
    if (rule.kind !== event.kind || !(f(event.damage) > f(rule.threshold))) continue;
    if (rule.state && rule.state !== event.state) continue;
    if (rule.bits) {
      // Preserve the native out-of-bitset branch, including its unusual match.
      if (event.type >= rule.bits || (rule.words[event.type >>> 5] & (1 << (event.type & 31)))) return index;
    } else if (fallback === null) fallback = index;
  }
  return fallback;
}
function validateDraw({ seed, mask, flag, reportFlag, moduleChance }) {
  uint(seed); uint(mask); uint(flag, 255); uint(reportFlag, 255);
  if (moduleChance !== null) finite(moduleChance);
}
export function drawHitEffects({ effects, seed, multipliers = null, mask = 0, flag = 0, reportFlag, moduleChance = null }) {
  validateDraw({ seed, mask, flag, reportFlag, moduleChance });
  if (!Array.isArray(effects) || (multipliers !== null && (!Array.isArray(multipliers) || multipliers.length !== effects.length)))
    throw new TypeError("Incomplete hit-effect inputs");
  let success = false;
  for (const [index, effect] of effects.entries()) {
    uint(effect.id, 255); finite(effect.chance);
    if (multipliers !== null) finite(multipliers[index]);
    const chance = multipliers === null ? f(effect.chance) : f(f(effect.chance) * f(multipliers[index]));
    finite(chance);
    const next = draw(seed); seed = next.seed;
    if (next.value < chance) { mask = (mask | (1 << (effect.id & 31))) >>> 0; success = true; }
  }
  // onHit writes zero when no main-list effect succeeds, regardless of input flag.
  flag = success ? reportFlag : 0;
  if (moduleChance !== null) {
    const next = draw(seed); seed = next.seed;
    if (next.value < f(moduleChance)) mask = (mask | 0x1000) >>> 0;
  }
  return { mask, seed, flag };
}
export function drawKillEffect({ entries, seed, mask = 0, flag = 0, reportFlag, moduleChance = null }) {
  validateDraw({ seed, mask, flag, reportFlag, moduleChance });
  if (!Array.isArray(entries)) throw new TypeError("Missing compiled kill-effect intervals");
  let previous = 0;
  for (const [id, cumulative] of entries) {
    uint(id, 65535); finite(cumulative);
    if (f(cumulative) < previous) throw new RangeError("Unordered kill-effect intervals");
    previous = f(cumulative);
  }
  const next = draw(seed); seed = next.seed;
  previous = 0;
  let selected = null;
  for (const [id, cumulative] of entries) {
    if (previous <= next.value && next.value < f(cumulative)) { selected = id; break; }
    previous = f(cumulative);
  }
  if (moduleChance !== null) {
    const extra = draw(seed); seed = extra.seed;
    if (extra.value < f(moduleChance)) mask = (mask | 0x1000) >>> 0;
  }
  // onKill preserves both outputs for no selection and the explicit nothing ID.
  if (selected !== null && selected !== 4) {
    mask = (mask | (1 << (selected & 31))) >>> 0;
    flag = reportFlag;
  }
  return { seed, mask, flag };
}
