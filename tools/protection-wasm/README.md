# Browser resource decoder

This crate builds an imports-free WASM decoder for the fixed, versioned vehicle
resource catalogue. It parses GRP geometry, skeletons, collision meshes, binary
material descriptors and DDSx textures. Camouflage/AO baking approximates the
original material shader; this is not the game's renderer or damage executable.

The browser runs it in `native-worker.js`. The existing protection engine runs
in a separate JavaScript Worker. Changing a target navigates to a new query URL,
discarding the previous renderer, Worker and accumulated damage state.

Build with Rust 1.92 and the `wasm32-unknown-unknown` target:

```sh
node scripts/protection/build-wasm.mjs
```

`CARGO_TARGET_DIR` can point to a local build filesystem. Cargo.lock pins the
dependencies. The build records the compiler, WASM hash and source fingerprint;
the preview build refuses a stale binary. Vendor provenance and licenses are
in `vendor/`.

Resource preparation uses a verified official YUP inventory, exact source
archives, independently checked DXP description ranges, and complete local pack
hashes matching that inventory. `prepare-native-data.mjs` normalizes each unit's
own parameters; `prepare-native-registry.mjs` validates all selected DDSx ranges
with WASM. It writes the canonical registry under `data/`, bundled into JavaScript
by the preview build. Raw game archives are not committed.

The preview build reads only registered byte ranges from verified source packs
and checks every range's size and SHA-256. Set `WT_NATIVE_CLIENT` to the source
client directory when building the preview. The slices are published under
`/war-thunder-trees/protection-resources/` as Cloudflare Static Assets. New clients
download these files directly without invoking Worker code or contacting the NAS.
The old `native-assets` route reads the same static binding for already-open pages;
it no longer makes external CDN subrequests. The client checks bytes again before
OPFS caching. Parsed model/material
caches are compressed and checksummed in the decoding Worker; their identity
includes the target configuration, decoding Worker build, WASM hash and quality.
Clearing resources invalidates pending writes and preserves other app storage.
The right-aligned vehicle/resource shelf lists verified download sizes, exclusive
cache sizes and shared cache sizes. Per-vehicle cleanup preserves shared files.

Functional checks (private inputs required):

```sh
node_modules/.bin/esbuild scripts/protection/check-native.mjs --bundle --platform=node --format=esm --packages=external --outfile=artifacts/private-native-browser/check-native-bundled.mjs
node artifacts/private-native-browser/check-native-bundled.mjs artifacts/private-native-browser /path/to/client
```

These checks cover three targets at both qualities, WASM decoding, cache round
trips, Three.js geometry batching, real collision rays, damage and deterministic
reset. They use Node Worker threads and are not browser, GPU or visual acceptance.
The ordinary protection checks also cover cache corruption and registry bounds.

Native client parity remains unverified. Damage uses the explicitly disclosed
local reconstruction. Fire propagation, consumed ERA state, repairs and full
ammo-explosion propagation are not implemented. These limitations must remain
visible alongside results.
