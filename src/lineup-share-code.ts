import type { LineupRules } from "./models";

const gapCounts = "0123456789A";

function readShareCode(raw: string, rules: LineupRules) {
  const code = raw.trim();
  const maxLength = 2 + rules.maxSlots * 2;
  const invalidFormat = `分享码格式不正确，请完整粘贴紧凑码或 ${maxLength} 位旧码，并保留原始大小写。`;
  const prefix = code.slice(0, 2);
  const isPair = (pair: string) =>
    pair.length === 2 && [...pair].every((character) => rules.alphabet.includes(character));
  if (code.length > maxLength || !isPair(prefix)) throw Error(invalidFormat);
  const country = Object.entries(rules.countryCodes).find(([, value]) => value === prefix)?.[0];
  if (!country) throw Error("国家码不存在，请保留分享码的原始大小写。");

  const body = code.slice(2);
  const legacy =
    code.length === maxLength && [...body].every((character) => rules.alphabet.includes(character));
  const pairs: string[] = [];
  for (let offset = 0; offset < body.length;) {
    const marker = body[offset];
    if (!legacy && (marker === "." || marker === "-")) {
      const count = marker === "." ? 1 : gapCounts.indexOf(body[offset + 1] ?? "");
      offset += marker === "." ? 1 : 2;
      if (
        (marker === "-" && count < 2) ||
        offset >= body.length ||
        pairs.length + count >= rules.maxSlots
      )
        throw Error(invalidFormat);
      for (let gap = 0; gap < count; gap++) pairs.push(rules.emptyCode);
    } else {
      const pair = body.slice(offset, offset + 2);
      if (!isPair(pair) || (!legacy && pair === rules.emptyCode) || pairs.length >= rules.maxSlots)
        throw Error(invalidFormat);
      pairs.push(pair);
      offset += 2;
    }
  }
  while (pairs.length < rules.maxSlots) pairs.push(rules.emptyCode);
  return { country, prefix, pairs };
}

function compactPairs(pairs: string[], emptyCode: string) {
  let code = "";
  let gap = 0;
  for (const pair of pairs) {
    if (pair === emptyCode) {
      gap++;
    } else {
      if (gap) code += gap === 1 ? "." : `-${gapCounts[gap]}`;
      code += pair;
      gap = 0;
    }
  }
  return code;
}

export function shareCountry(raw: string, rules: LineupRules) {
  return readShareCode(raw, rules).country;
}

export function encodeLineup(
  country: string,
  slots: (string | null)[],
  codes: Record<string, string>,
  rules: LineupRules,
) {
  if (slots.length > rules.maxSlots) throw Error("载具数量超过队列槽位上限。");
  const reverse = new Map(Object.entries(codes).map(([code, id]) => [id, code]));
  const prefix = rules.countryCodes[country];
  if (!prefix) throw Error("国家不存在。");
  const occupied = slots.filter(Boolean);
  if (new Set(occupied).size !== occupied.length) throw Error("同一载具不能占用多个槽位。");
  const pairs = Array.from(slots, (id) => {
    if (!id) return rules.emptyCode;
    const code = reverse.get(id);
    if (!code) throw Error(`载具 ${id} 尚无稳定编码，暂不能导出。`);
    return code;
  });
  return prefix + compactPairs(pairs, rules.emptyCode);
}

export function decodeLineup(
  raw: string,
  country: string,
  codes: Record<string, string>,
  rules: LineupRules,
) {
  const parsed = readShareCode(raw, rules);
  if (parsed.country !== country) throw Error("请先读取分享码对应国家的资料。");
  const slots = parsed.pairs.map((pair, index) => {
    if (pair === rules.emptyCode) return null;
    if (!Object.hasOwn(codes, pair))
      throw Error(`槽位 ${index + 1} 的编码 ${pair} 不存在，请检查大小写或更新资料。`);
    return codes[pair];
  });
  const occupied = slots.filter(Boolean);
  if (new Set(occupied).size !== occupied.length) throw Error("分享码包含重复载具，请检查编码。");
  return slots;
}

export function compactLineupCode(raw: unknown, rules: LineupRules) {
  if (typeof raw !== "string") return "";
  try {
    const { prefix, pairs } = readShareCode(raw, rules);
    const body = compactPairs(pairs, rules.emptyCode);
    return body ? prefix + body : "";
  } catch {
    return "";
  }
}

export function legacyLineupCode(raw: string, rules: LineupRules) {
  const { prefix, pairs } = readShareCode(raw, rules);
  return prefix + pairs.join("");
}
