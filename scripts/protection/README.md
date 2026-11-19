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
