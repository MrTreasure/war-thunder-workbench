// Display fitting only: none of these values alter sampled verdicts or rays.
// Cap the residual fitting error, not the legitimate depth span along a
// sloping surface. First-surface sample depth and facing remain mandatory.
export const protectionDepthFit = Object.freeze({ baseMetres: 0.035, maxMetres: 0.12 });

// Convert screen derivatives into metres per protection-map texel. The pixel
// derivatives already include projection, viewport and map texture resolution.
export function protectionDepthGradient(pixelDx, pixelDy, depthDx, depthDy) {
  const determinant = pixelDx[0] * pixelDy[1] - pixelDx[1] * pixelDy[0];
  if (Math.abs(determinant) < 1e-8) return [0, 0];
  return [(depthDx * pixelDy[1] - depthDy * pixelDx[1]) / determinant,
    (pixelDx[0] * depthDy - pixelDy[0] * depthDx) / determinant];
}
export function protectionDepthMatch({ surfaceDepth, sampleDepth, offset, gradient, depthRange }) {
  const base = Math.min(protectionDepthFit.maxMetres, protectionDepthFit.baseMetres + depthRange / 131070);
  const footprint = Math.abs(gradient[0] * offset[0]) + Math.abs(gradient[1] * offset[1]);
  // A projected plane has reciprocal depth affine in screen position. Bound
  // the first-order depth extrapolation remainder by L² / (z - L), where L
  // bounds the local linear depth change over this sample offset.
  const fitUncertainty = footprint * footprint / Math.max(Math.abs(surfaceDepth) - footprint, 1e-6);
  const tolerance = Math.min(protectionDepthFit.maxMetres, base + fitUncertainty);
  const projectedDepth = surfaceDepth + gradient[0] * offset[0] + gradient[1] * offset[1];
  return { tolerance, projectedDepth, matches: Math.abs(projectedDepth - sampleDepth) < tolerance };
}

export const protectionDepthShader = `
vec2 protectionLocalDepthGradient(vec2 pixelDx, vec2 pixelDy, float depthDx, float depthDy) {
  float determinant = pixelDx.x * pixelDy.y - pixelDx.y * pixelDy.x;
  if (abs(determinant) < 1e-8) return vec2(0.0);
  return vec2(depthDx * pixelDy.y - depthDy * pixelDx.y, pixelDx.x * depthDy - pixelDy.x * depthDx) / determinant;
}
float protectionViewDepthCoverage(float surfaceDepth, float sampleDepth, vec2 offset, vec2 gradient) {
  float base = min(protectionDepthFit.y, protectionDepthFit.x + frontalMapDepth.y / 131070.0);
  float footprint = dot(abs(gradient), abs(offset));
  float fitUncertainty = footprint * footprint / max(abs(surfaceDepth) - footprint, 1e-6);
  float tolerance = min(protectionDepthFit.y, base + fitUncertainty);
  float projectedDepth = surfaceDepth + dot(gradient, offset);
  // Fit the fragment's geometric plane to the sampled FIRST surface. Never
  // reject a matching plane solely because it slopes by more than the cap.
  return 1.0 - smoothstep(tolerance * 0.72, tolerance, abs(projectedDepth - sampleDepth));
}
`;
