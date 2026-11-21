# Protection analysis extraction

`export-collision.rs` is a CLI example for the locally installed `wt-unpack`
0.5.1 source tree. It reads one named collision resource from a GRP and emits
all mesh nodes, original transforms, behavior flags and material references.
It does not reinterpret collision nodes as armor or infer missing properties.

Run `node scripts/protection/audit.mjs <private-directory>` with extracted
`leopard-collision.json`, `leopard-unit.json`, `armor-classes.json`, and
`weapon.json`. The report hashes its exact inputs and checks triangle indices,
finite coordinates, unique node names, damage-part name matches and referenced
armor classes. Name matching alone does not verify native property inheritance.

`node --test scripts/protection/geometry.test.mjs` verifies the browser geometry
kernel. Contacts retain separate surfaces; only duplicate shared-edge hits on
the same node are merged. Contact angles are measured from the surface normal.
These contacts are not penetration, destruction, or crew damage results.

Extracted game data and local source paths remain in ignored `artifacts/`.
No game archives or private native-code research belong in a public build.

## Isolated green-region reconstruction gallery

`build-green-reconstruction.mjs` reads the existing 231-vehicle sample index,
original green-region audit, verified local collision packs and supported
ammunition. Set `WT_NATIVE_CLIENT` to the existing client directory; optionally
set `WT_GREEN_LIMIT` for a bounded first batch. Its default output is the ignored
`artifacts/private-native-browser/green-reconstruction/` directory.

This scientific visualization is a 256×192 orthographic frontal ray raster,
shown at 768×576 with nearest-neighbor scaling. Every ray uses the existing
engine's complete-path result, not entry-only penetration or simulated kills.
The image is explicitly labeled as local reconstruction. It never upgrades the
original screenshot audit or writes production data. The generated gallery and
manifest can be staged as an isolated preview supplement.

Attacker selection uses existing US/German/USSR weapon identity bindings and the
stored Ground RB rating snapshot. Only attackers within 1.0 BR are considered;
nearest BR is preferred, then highest supported penetration at 500 m. Missing
ratings, ammunition or models remain pending. Stored BR and original resource
versions are reported separately; they are not asserted to be current game
values. A zero vehicle yaw/pitch does not imply zero local armor incidence.

Run `node scripts/protection/check-green-reconstruction.mjs [output-directory]`
to verify image hashes, sizes, condition identity, sample totals and gap coverage.
This performs data checks only, without image viewing or visual acceptance.

The optional `data/protection-ammunition.json` library is merged by shell ID.
Only ammunition with an exact attacker catalog binding and a penetration table
can be selected; chemical and HE rounds without a supported engine binding stay
out of calculations. Existing images are reused only for matching target input,
collision pack, full ammunition parameter hash, selected attacker and power.

The weakness viewer uses textured portraits instead of showing the verdict
raster. Prepare them from local verified assets with:

```sh
node scripts/protection/build-distribution-portraits.mjs <sample-dir> <native-assets-dir> <portrait-dir>
```

The offline renderer uses one worker by default and matches the sampler’s
vehicle and orthographic camera.
Separated local regions of passing rays are tinted in the existing material.
The selection favors coverage across the visible silhouette and caps the marked
area; untinted surfaces carry no verdict. A verified game screenshot remains
available when one exists. Sampling is used only for display and does not
change the underlying protection analysis results.
ZTZ88A has a dedicated portrait path using its separate native HD material layers.
Its lower hull emphasis is limited to passing samples from the matching raster
hash. The offline render checks material resolution and verifies the tint
reaches that visible surface, rather than relying on sample counts alone.
The interactive ZTZ88A viewer also keeps the original paint and occlusion
layers separate. It samples the secondary UVs on each mesh and applies baked
occlusion to indirect lighting only, with neutral fill for the shaded side.
This change leaves other vehicles on their existing material path.

For the isolated Render preview, set `WT_DISTRIBUTION_PORTRAITS` to the portrait
directory, `WT_GREEN_RECONSTRUCTION` to the sample directory, and
`WT_GREEN_RECONSTRUCTION_PUBLIC_BASE` to the HTTPS Workbench preview base URL (with a trailing
slash) when building the weakpoint shell. Stage the checked, hashed WebPs under
`assets/` before the shell that references them. Do not
publish private manifests, model data or the verdict raster with this viewer.

For larger batches set `WT_GREEN_SHARDS=4` and run independent jobs with
`WT_GREEN_SHARD=0` through `3`, each with its own output directory. After all
jobs finish, merge them with `merge-green-reconstruction.mjs <output> <shard...>`
and run the data checker. The merger rejects overlapping results and incomplete
shards. `WT_GREEN_WIDTH` / `WT_GREEN_HEIGHT` can explicitly change real sampling;
the viewer always reports the stored dimensions, rather than display dimensions.

For a repeatable precision check, set `WT_GREEN_TARGETS` to a comma-separated
selection, `WT_GREEN_MATCH` to the earlier sample manifest, and use
`WT_NATIVE_RESOURCES` instead of `WT_NATIVE_CLIENT` when the verified native
packs already exist in a local hashed resource directory. The pinned case is
rejected if its vehicle data, collision resource, attacker, ammunition or
range changes. Set `WT_GREEN_NATIVE_GRID=1 WT_GREEN_WIDTH=768 WT_GREEN_HEIGHT=576`
for a 3× resample of the usual 256×192 viewport; each stored pixel is a ray
verdict rather than a scaled coarse cell. This is an offline job; keep it to
one worker when trying a more expensive grid.

Run `node scripts/protection/compare-distribution-rasters.mjs <baseline-dir>
<detailed-dir> <vehicle-id>` to compare the same physical viewport and ballistics.
The audit rejects changes at the shared ray centers and counts newly resolved
subpixel differences separately. A passing audit verifies sampling and
alignment only; it does not establish equivalence with the game. The optional
portrait renderer uses the detailed rays directly without a patch budget or a
vehicle-specific marking window. Native-grid diagnostic portraits are excluded
from the public shell. Keep diagnostic rasters and their manifest private.

A confirmed frontal game capture can fill a gap without going through the
sampled overlay. Record the exact target, shooter, round, range and both image
hashes in `data/weakpoint-game-captures.json`. Keep the original as
`source/<vehicleId>.png` and the content-addressed display WebP under `assets/`
in the ignored `artifacts/private-native-browser/reviewed-distribution-captures/`
directory. Set `WT_GAME_PROTECTION_CAPTURES` to this directory when staging the
Render preview. The builder verifies both files and exposes only the reviewed
shot conditions plus the display reference. Current captures take precedence
over calculated portraits; the original PNG is never published by this step.

To fill gaps where the original round has no validated ricochet curve, run
with `WT_GREEN_SUPPORTED_ONLY=1` and `WT_GREEN_TARGETS`. This targeted mode
selects the highest available penetration at the existing range within ±1.0
Ground RB from US, German and Soviet opponents with both angle and ricochet
curves in the current engine. Equal penetration favors the nearest rating.
It keeps the exact chosen case and unknown reasons in the private manifest.
Unresolved rays never participate in a green patch. Do not use this mode to
match a game capture; keep the capture's original conditions.

Set `WT_GREEN_DISTRIBUTION_SUPPLEMENT` to a private directory with `samples/`
and `portraits/` subdirectories to add the targeted batch after the existing
portraits. This path only fills empty overlays and rejects batches with no
blocked samples, no marked patch or more than 1% unknown among contacted
samples. Keep original screenshots and existing passing portraits unchanged.
