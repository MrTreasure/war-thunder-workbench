export const armorThicknessTicks = [0, 10, 25, 50, 100, 200, 500];

export function armorThicknessStyle(thickness) {
  if (!Number.isFinite(thickness) || thickness < 0) return { hue: 0, saturation: 0, lightness: 0.55 };
  const fraction = Math.min(1, Math.log1p(thickness) / Math.log(501));
  return { hue: 0.62 * (1 - fraction), saturation: 0.7, lightness: 0.48 };
}

export function armorThicknessCss(thickness) {
  const { hue, saturation, lightness } = armorThicknessStyle(thickness);
  return `hsl(${hue * 360} ${saturation * 100}% ${lightness * 100}%)`;
}
