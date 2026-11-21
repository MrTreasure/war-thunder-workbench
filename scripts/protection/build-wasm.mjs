import { spawnSync } from "node:child_process";
import { readFile, mkdir, copyFile, writeFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const root = resolve(import.meta.dirname, "../..");
const target = process.env.CARGO_TARGET_DIR || resolve(root, "artifacts/private-native-browser/target");
const result = spawnSync("cargo", ["build", "--locked", "--release", "--target", "wasm32-unknown-unknown", "--manifest-path", resolve(root, "tools/protection-wasm/Cargo.toml")], {
  stdio: "inherit", env: { ...process.env, CARGO_TARGET_DIR: target, RUSTFLAGS: "-C link-arg=--max-memory=536870912" },
});
if (result.status !== 0) throw Error("Native browser decoder build failed");
const source = resolve(target, "wasm32-unknown-unknown/release/protection_browser_decoder.wasm");
const bytes = await readFile(source), module = await WebAssembly.compile(bytes);
if (WebAssembly.Module.imports(module).length) throw Error("Decoder must not depend on host filesystem or network imports");
const output = resolve(root, "artifacts/private-native-browser");
const sourceFiles = ["Cargo.toml", "Cargo.lock", "src/lib.rs", ...(await readdir(resolve(root, "tools/protection-wasm/vendor"))).map(name => `vendor/${name}`)].sort();
const sourceHash = createHash("sha256");
for (const name of sourceFiles) sourceHash.update(name + "\0").update(await readFile(resolve(root, "tools/protection-wasm", name))).update("\0");
await mkdir(output, { recursive: true });
await copyFile(source, resolve(output, "decoder.wasm"));
await writeFile(resolve(output, "decoder-build.json"), JSON.stringify({
  schema: 1, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"),
  target: "wasm32-unknown-unknown", maxMemoryBytes: 536870912,
  sourceSha256: sourceHash.digest("hex"),
  rustc: spawnSync("rustc", ["--version"], { encoding: "utf8" }).stdout.trim(),
}, null, 2) + "\n");
console.log(`Browser decoder: ${bytes.length} bytes, no host imports`);
