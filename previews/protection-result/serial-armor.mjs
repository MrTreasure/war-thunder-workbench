// The isolated contact grouper can connect nearby contacts through offset rays.
// At the vehicle adapter boundary, contacts met successively by the SAME ray
// are serial armor, even if their cross-section distance chain forms a seam.
// Overlapping mesh volumes do not make their separated entry planes a seam.
// Ten micrometres only covers float32 contact co-location error, not air gaps.
const contactEpsilon = 1e-5;
function serial(a, b, source) {
  for (const ai of a.memberIndices) for (const bi of b.memberIndices) {
    const x = source[ai], y = source[bi];
    if (x.ray !== y.ray) continue;
    if (Math.abs(x.distance - y.distance) > contactEpsilon) return true;
  }
  return false;
}

export function separateSerialArmor(grouped, source) {
  const groups = new Map();
  for (const row of grouped) {
    const key = row.group > 0 ? row.group : row;
    const entries = groups.get(key) ?? [];
    entries.push(row); groups.set(key, entries);
  }
  let nextGroup = Math.max(0, ...grouped.map(row => row.group));
  const result = [];
  for (const entries of groups.values()) {
    const clusters = [];
    for (const row of entries) {
      let cluster = clusters.find(list => list.every(other => !serial(row, other, source)));
      if (!cluster) { cluster = []; clusters.push(cluster); }
      cluster.push(row);
    }
    if (clusters.length === 1) { result.push(...entries); continue; }
    for (const cluster of clusters) {
      const group = cluster.length > 1 ? ++nextGroup : -1;
      const distance = Math.min(...cluster.map(row => source[row.index].distance));
      for (const row of cluster) {
        result.push({ ...row, group, distance,
          exit: source[row.index].exit + distance - source[row.index].distance });
      }
    }
  }
  return result.sort((a, b) => a.distance - b.distance);
}
