const f = Math.fround;
const epsilon = f(1e-6);
function span(cosine, caliber) {
  let tangent = 10;
  if (Math.abs(cosine) >= epsilon)
    tangent = Math.min(10, Math.max(f(0.1), f(f(Math.sqrt(f(1 - f(cosine * cosine)))) / cosine)));
  return f(f(caliber * f(0.0006)) * tangent);
}

// Fresh-target multiray contact grouping. Caller supplies original-space hits
// from one actor; this does not discover collision geometry or armor classes.
export function groupRayContacts(contacts, rayCount, caliberMm) {
  if (
    !Number.isInteger(rayCount) ||
    rayCount < 1 ||
    rayCount > 513 ||
    !Number.isFinite(caliberMm) ||
    caliberMm <= 0
  )
    throw Error("Invalid ray strategy");
  const source = contacts
    .map((c, index) => {
      if (
        !Number.isInteger(c.ray) ||
        c.ray < 0 ||
        c.ray >= rayCount ||
        c.part === undefined ||
        ![c.distance, c.exit, c.traversal, c.cosine].every(Number.isFinite) ||
        c.distance < 0 ||
        f(c.exit) < f(c.distance) ||
        c.traversal < 0 ||
        c.cosine < 0 ||
        c.cosine > 1
      )
        throw Error("Invalid ray contact");
      return {
        ...c,
        distance: f(c.distance),
        exit: f(c.exit),
        traversal: f(c.traversal),
        cosine: f(c.cosine),
        index,
        group: -1,
        used: false,
      };
    })
    .sort((a, b) => a.distance - b.distance);
  const owners = Array(rayCount).fill(-1),
    output = [],
    inverse = f(1 / rayCount);
  for (let i = 0; i < source.length; i++) {
    const base = source[i];
    if (base.used) continue;
    base.used = true;
    const out = { ...base, memberIndices: [base.index], normalIndex: base.index },
      groupId = output.length + 1;
    let owned = 0;
    if (base.group < 0 || owners[base.ray] < 0 || owners[base.ray] === i) {
      owners[base.ray] = i;
      owned = 1;
    }
    const seen = new Set([base.ray]);
    let count = 1,
      squares = f(base.traversal * base.traversal),
      last = base.distance;
    let threshold = Math.max(epsilon, span(base.cosine, f(caliberMm)));
    let bestCosine = 0,
      bestNormalIndex = base.index,
      replaceNormal = false;
    for (let j = i + 1; j < source.length; j++) {
      const next = source[j];
      threshold = Math.max(threshold, span(next.cosine, f(caliberMm)));
      const gap = f(next.distance - last);
      last = next.distance;
      if (gap > threshold) break;
      if (next.used) continue;
      if (next.part !== out.part) {
        if (out.group < 0) out.group = groupId;
        next.group = out.group;
        continue;
      }
      if (next.group < 0) next.group = groupId;
      if (!seen.has(next.ray) && owners[next.ray] < 0) {
        owners[next.ray] = i;
        owned++;
      }
      if (next.ray === 0 && (out.ray !== 0 || next.distance < out.distance)) {
        out.distance = next.distance;
        out.exit = next.exit;
        out.ray = 0;
        out.index = next.index;
        out.normalIndex = next.index;
      }
      if (!seen.has(next.ray)) {
        seen.add(next.ray);
        if (owners[next.ray] === i && (!replaceNormal || next.cosine > bestCosine)) {
          bestCosine = next.cosine;
          bestNormalIndex = next.index;
          replaceNormal = true;
        }
      }
      squares = f(squares + f(next.traversal * next.traversal));
      count++;
      out.memberIndices.push(next.index);
      next.used = true;
    }
    if (base.group < 0) base.group = groupId;
    if (owned === 0 || owned === rayCount) out.group = -1;
    if (owned === rayCount) for (let r = 0; r < rayCount; r++) if (owners[r] === i) owners[r] = -1;
    out.coverage = count > rayCount ? 1 : f(count * inverse);
    out.traversal = f(Math.sqrt(f(squares * inverse)));
    if (replaceNormal) {
      out.cosine = bestCosine;
      out.normalIndex = bestNormalIndex;
    }
    output.push(out);
  }
  // Native ordering aligns grouped contacts and separates coincident layers.
  const groups = [];
  const visited = new Set();
  output.forEach((row, index) => {
    if (visited.has(index)) return;
    const members = [index];
    if (row.group > 0)
      for (let j = index + 1; j < output.length; j++)
        if (output[j].group === row.group) members.push(j);
    members.forEach((j) => visited.add(j));
    groups.push({
      members,
      distance: Math.min(...members.map((j) => output[j].distance)),
      center: members.some((j) => output[j].ray === 0),
      changed: false,
    });
  });
  for (let i = 1; i < groups.length; i++) {
    const previous = groups[i - 1],
      current = groups[i];
    if (current.distance > previous.distance) continue;
    if (previous.changed || previous.center || !current.center) {
      current.distance = f(previous.distance + f(0.0001));
      if (previous.changed || previous.center) current.changed = true;
    } else {
      for (let j = i - 1; j >= 0 && !groups[j].changed; j--) {
        if (groups[j].distance > groups[j + 1].distance)
          groups[j].distance = f(groups[j + 1].distance + f(-0.0001));
      }
    }
  }
  for (const group of groups)
    for (const index of group.members) {
      const row = output[index];
      if (row.group > 0) row.exit = f(f(group.distance - row.distance) + row.exit);
      row.distance = group.distance;
    }
  return output.map(({ used: _used, ...row }) => row);
}
