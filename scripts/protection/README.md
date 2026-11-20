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

To include the supplement inside the existing weakness viewer, explicitly set
`WT_GREEN_RECONSTRUCTION` to the generated private gallery directory and
`WT_GREEN_RECONSTRUCTION_PUBLIC_BASE` to its HTTPS Render preview URL while
building the weakpoint shell. The builder verifies and copies hashed WebP files
under `green-reconstruction/assets/`; it embeds only presentation metadata in
the shell. Default builds contain no supplement. The private `manifest.json`
must not be included in a public upload. The standalone review gallery links a
fixed JavaScript literal index instead of publishing standalone JSON.

For larger batches set `WT_GREEN_SHARDS=4` and run independent jobs with
`WT_GREEN_SHARD=0` through `3`, each with its own output directory. After all
jobs finish, merge them with `merge-green-reconstruction.mjs <output> <shard...>`
and run the data checker. The merger rejects overlapping results and incomplete
shards. `WT_GREEN_WIDTH` / `WT_GREEN_HEIGHT` can explicitly change real sampling;
the viewer always reports the stored dimensions, rather than display dimensions.
