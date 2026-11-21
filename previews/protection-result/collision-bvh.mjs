// Bounds are conservative; leaf tests still use the original Float64 triangles
// and original triangle IDs. This changes candidate selection, not collision math.
export function intersectsBounds(bounds, origin, ray) {
  let near = 0, far = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const [lo, hi] = bounds[axis];
    if (Math.abs(ray[axis]) < 1e-15) {
      if (origin[axis] < lo - 1e-8 || origin[axis] > hi + 1e-8) return false;
    } else {
      const a = (lo - 1e-8 - origin[axis]) / ray[axis];
      const b = (hi + 1e-8 - origin[axis]) / ray[axis];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
      if (near > far) return false;
    }
  }
  return true;
}
export function buildTriangleBvh(triangles) {
  const count = triangles.length / 12;
  if (count < 64) return null;
  const boxes = Array.from({ length: count }, (_, index) => {
    const i = index * 12;
    return [0,1,2].map((a) => {
      const x = triangles[i+a], y = x+triangles[i+3+a], z = x+triangles[i+6+a];
      // Edge reconstruction can round differently from the original vertex.
      // Expand by a relative tolerance, in addition to the query slab tolerance.
      const epsilon = Math.max(1, Math.abs(x), Math.abs(y), Math.abs(z)) * 1e-12
        + (Math.abs(triangles[i+3+a]) + Math.abs(triangles[i+6+a])) * 2e-9;
      return [Math.min(x,y,z)-epsilon, Math.max(x,y,z)+epsilon];
    });
  });
  const build = (ids) => {
    const bounds = [0,1,2].map((a) => [Math.min(...ids.map(i=>boxes[i][a][0])), Math.max(...ids.map(i=>boxes[i][a][1]))]);
    if (ids.length <= 16) return { bounds, ids };
    const spans = bounds.map(([lo,hi])=>hi-lo), axis = spans.indexOf(Math.max(...spans));
    ids.sort((a,b)=>(boxes[a][axis][0]+boxes[a][axis][1])-(boxes[b][axis][0]+boxes[b][axis][1])||a-b);
    const middle = Math.floor(ids.length/2);
    return { bounds, left:build(ids.slice(0,middle)), right:build(ids.slice(middle)) };
  };
  return build(Array.from({length:count},(_,i)=>i));
}
export function triangleCandidates(tree, origin, ray, result = []) {
  if (!intersectsBounds(tree.bounds, origin, ray)) return result;
  if (tree.ids) result.push(...tree.ids);
  else {
    triangleCandidates(tree.left, origin, ray, result);
    triangleCandidates(tree.right, origin, ray, result);
  }
  return result;
}
