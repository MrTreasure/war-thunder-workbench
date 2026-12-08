/** Adapt the canonical map geometry to replay layouts without treating a full map as missing. */
export function replayMapLayouts(maps) {
  const layouts = Object.create(null);
  for (const map of maps)
    for (const layout of map.layouts) {
      if (
        !map.bounds ||
        !map.base?.url ||
        !map.base.fallbackUrl ||
        !map.level_source ||
        (layout.crop !== null && !Array.isArray(layout.crop))
      )
        continue;
      if (Object.hasOwn(layouts, layout.source))
        throw Error(`Duplicate replay mission: ${layout.source}`);
      const marks = [
        ...new Map(
          layout.marks
            .filter(
              (mark) =>
                (mark.kind === "spawn" && [1, 2].includes(mark.team)) ||
                (mark.kind === "capture" && /^[ABC]$/u.test(mark.label)),
            )
            .map((mark) => [
              `${mark.kind}/${mark.team}/${mark.x}/${mark.y}`,
              {
                kind: mark.kind,
                icon:
                  mark.kind === "spawn"
                    ? mark.team === 1
                      ? "spawn_ally"
                      : "spawn_enemy"
                    : mark.label,
                x: mark.x,
                y: mark.y,
                team: mark.team,
              },
            ]),
        ).values(),
      ];
      const [[minX, minZ], [maxX, maxZ]] = map.bounds;
      layouts[layout.source] = {
        id: layout.id,
        level: map.level_source.replace(/\.blk$/u, ".bin"),
        bounds: map.bounds,
        fallbackImage: map.base.fallbackUrl,
        map: {
          name: map.name,
          mode: layout.name,
          crop: layout.crop ?? [0, 0, 1, 1],
          image: map.base.url,
          marks,
          spanMeters: [maxX - minX, maxZ - minZ],
        },
      };
    }
  return layouts;
}
