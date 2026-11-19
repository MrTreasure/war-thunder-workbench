import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(import.meta.url);
const esbuild = resolve(dirname(require.resolve("esbuild/package.json")), "bin/esbuild");
const source = process.argv[2] ?? resolve(root, "artifacts/private-leopard-exterior");
const output = process.argv[3] ?? resolve(root, "artifacts/protection-analysis-candidate");
const result = spawnSync(
  "python3",
  [
    resolve(root, "previews/protection-result/build.py"),
    source,
    output,
    resolve(root, "data/protection-analysis.json"),
  ],
  { cwd: root, stdio: "inherit", env: { ...process.env, ESBUILD: esbuild } },
);
if (result.status !== 0) throw Error("Protection preview build failed");
