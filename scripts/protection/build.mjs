import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(import.meta.url);
const esbuild = resolve(dirname(require.resolve("esbuild/package.json")), "bin/esbuild");
const args = process.argv.slice(2);
if (args[0] === "--") args.shift();
const source = args[0] ?? resolve(root, "artifacts/private-leopard-exterior-lod1");
const output = args[1] ?? resolve(root, "artifacts/protection-analysis-candidate");
const result = spawnSync(
  "python3",
  [
    resolve(root, "previews/protection-result/build.py"),
    source,
    output,
    resolve(root, "data/protection-analysis.json"),
    args[2] ?? resolve(root, "artifacts/private-leopard-xray"),
    args[3] ?? resolve(root, "artifacts/private-leopard-exterior"),
    args[4] ?? resolve(root, "artifacts/private-leopard-motion"),
    args[5] ?? resolve(dirname(source), "private-protection-garage/garage.glb"),
    resolve(dirname(source), "private-native-browser/decoder.wasm"),
    args[6] ?? resolve(dirname(source), "private-protection-garage/regular.glb"),
    args[7] ?? resolve(dirname(source), "private-protection-garage/environment.glb"),
  ],
  { cwd: root, stdio: "inherit", env: { ...process.env, ESBUILD: esbuild } },
);
if (result.status !== 0) throw Error("Protection preview build failed");
