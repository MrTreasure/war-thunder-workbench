import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
export async function protectionSourceVersion() {
  const files = [];
  async function walk(directory, accept) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await walk(path, accept);
      else if (entry.isFile() && accept(entry.name)) files.push(path);
    }
  }
  await walk(join(root, "previews/protection-result"), name => /\.(js|mjs|css|html|py)$/.test(name));
  await walk(join(root, "scripts/protection"), name => /\.mjs$/.test(name));
  for (const name of await readdir(join(root, "data")))
    if (/^protection-.*\.json$/.test(name)) files.push(join(root, "data", name));
  const hash = createHash("sha256");
  for (const file of files.sort()) {
    hash.update(relative(root, file)); hash.update("\0");
    hash.update(await readFile(file)); hash.update("\0");
  }
  return { git: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
    sourceSha256: hash.digest("hex"), files: files.length };
}
