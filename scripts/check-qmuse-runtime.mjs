/** Local source-graph regression model, not the unavailable QMuse server importer. */
import { readFile, writeFile, mkdir, cp, rm, symlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, relative, dirname, extname } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { preflightImport } from "@qmuse/qmuse-cli/dist/import/preflight.js";
const require = createRequire(import.meta.resolve("@qmuse/qmuse-cli/package.json"));
const ts = require("typescript");
const toolRoot = fileURLToPath(new URL("../", import.meta.url));
const root = resolve(process.env.WT_QMUSE_AUDIT_ROOT || toolRoot);
const relativeName = (p) => relative(root, p).replaceAll("\\", "/");
const isDeclaration = (p) => /\.d\.[cm]?ts$/.test(p);
const isScript = (p) => /\.[cm]?[jt]sx?$/.test(p) && !isDeclaration(p);
const testFile = (p) => /(?:\.test\.|\.spec\.)/.test(p);
const config = ts.readConfigFile(resolve(root, "tsconfig.json"), ts.sys.readFile).config;
const options = ts.convertCompilerOptionsFromJson(config.compilerOptions, root).options;
options.baseUrl = root;

function references(path, text, inventory) {
  const result = [];
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const typeOnly =
        node.isTypeOnly ||
        node.importClause?.isTypeOnly ||
        (node.importClause &&
          !node.importClause.name &&
          ts.isNamedImports(node.importClause.namedBindings) &&
          node.importClause.namedBindings.elements.every((e) => e.isTypeOnly));
      result.push({ spec: node.moduleSpecifier.text, typeOnly: Boolean(typeOnly) });
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      result.push({ spec: node.argument.literal.text, typeOnly: true });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      result.push({ spec: node.arguments[0].text, typeOnly: false });
    } else if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "URL" &&
      node.arguments?.[0] &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text.startsWith(".") &&
      extname(node.arguments[0].text.split(/[?#]/)[0])
    ) {
      result.push({ spec: node.arguments[0].text, typeOnly: false });
    }
    if (ts.isStringLiteral(node) && /^(?:src|data|scripts|public)\/.+\.[a-z]+$/.test(node.text)) {
      // Concrete filesystem inputs used by build helpers (not module resolution).
      const target = resolve(root, node.text);
      if (existsSync(target) && inventory.has(node.text))
        result.push({ spec: node.text, fileInput: target, typeOnly: false });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return result;
}
function resolveReference(from, spec, runtime) {
  if (!spec.startsWith(".") && !spec.startsWith("@/")) return null;
  const clean = spec.split(/[?#]/)[0];
  const direct = clean.startsWith("@/")
    ? resolve(root, "src", clean.slice(2))
    : resolve(dirname(from), clean);
  const result = ts.resolveModuleName(clean, from, options, ts.sys).resolvedModule
    ?.resolvedFileName;
  if (result && (!runtime || !isDeclaration(result))) return result;
  if (runtime || !result) {
    const candidates = [direct];
    if (/\.mjs$/.test(direct)) candidates.unshift(direct.replace(/\.mjs$/, ".mts"));
    if (/\.cjs$/.test(direct)) candidates.unshift(direct.replace(/\.cjs$/, ".cts"));
    if (/\.js$/.test(direct))
      candidates.unshift(direct.replace(/\.js$/, ".ts"), direct.replace(/\.js$/, ".tsx"));
    if (!extname(direct))
      candidates.push(
        ...[".ts", ".tsx", ".mjs", ".js", ".json", "/index.ts", "/index.tsx"].map(
          (e) => direct + e,
        ),
      );
    const found = candidates.find((p) => existsSync(p) && !isDeclaration(p));
    if (found) return found;
  }
  if (result) return result;
  throw Error(`Missing local dependency: ${relativeName(from)} -> ${spec}`);
}
async function graph(roots, inventory, runtime) {
  const seen = new Set(),
    edges = [],
    pending = [...roots];
  while (pending.length) {
    const path = pending.pop();
    if (seen.has(path)) continue;
    const name = relativeName(path);
    if (!name.startsWith("../") && !inventory.has(name)) {
      const members = [...inventory].filter((n) => n.startsWith(name.replace(/\/$/, "") + "/"));
      if (members.length) {
        pending.push(...members.map((n) => resolve(root, n)));
        continue;
      }
    }
    if (name.startsWith("../") || !inventory.has(name))
      throw Error("Dependency outside uploaded source: " + name);
    seen.add(path);
    if (!/\.[cm]?[jt]sx?$/.test(path)) continue;
    for (const ref of references(path, await readFile(path, "utf8"), inventory)) {
      const target = ref.fileInput || resolveReference(path, ref.spec, runtime && !ref.typeOnly);
      if (!target) continue;
      edges.push({
        from: name,
        spec: ref.spec,
        typeOnly: ref.typeOnly,
        fileInput: Boolean(ref.fileInput),
        to: relativeName(target),
      });
      pending.push(target);
    }
  }
  return { files: seen, edges };
}
const args = process.argv.slice(2),
  label = args.find((a) => !a.startsWith("--")) || "current";
if (!/^[a-z0-9-]+$/.test(label)) throw Error("Invalid regression label");
const preflight = await preflightImport(root),
  inventory = new Set(preflight.files.map((f) => f.relativePath));
const base = preflight.files.filter(
  (f) =>
    f.relativePath.startsWith("src/") ||
    f.relativePath.startsWith("public/") ||
    [
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "tsconfig.json",
      "vite.config.ts",
      "index.html",
    ].includes(f.relativePath),
);
const roots = base
  .filter(
    (f) => (isScript(f.absolutePath) || isDeclaration(f.absolutePath)) && !testFile(f.absolutePath),
  )
  .map((f) => f.absolutePath);
const packageJson = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
for (const match of (packageJson.scripts?.build || "").matchAll(
  /(?:^|\s)(scripts\/[a-z0-9./-]+\.[cm]?[jt]s)(?=\s|$)/g,
))
  roots.push(resolve(root, match[1]));
const legacy = await graph(roots, inventory, false),
  actual = await graph(roots, inventory, true);
const copied = new Set([...base.map((f) => f.absolutePath), ...legacy.files]);
const missing = [...actual.files]
  .filter((p) => !isDeclaration(p) && !copied.has(p))
  .map(relativeName)
  .sort();
const report = {
  label,
  model:
    "src/public inventory plus TypeScript-resolved external graph; NOT actual server migration",
  sourceHash: preflight.sourceHash,
  sourceFiles: preflight.files.length,
  copiedFiles: copied.size,
  missingRuntimeFiles: missing,
  ambiguousRuntimeEdges: actual.edges
    .filter((e) => !e.typeOnly && !e.fileInput)
    .flatMap((e) => {
      const typeTarget = resolveReference(resolve(root, e.from), e.spec, false);
      return typeTarget && isDeclaration(typeTarget)
        ? [
            {
              ...e,
              typeResolution: relativeName(typeTarget),
              implementationAlreadyCopied: copied.has(resolve(root, e.to)),
            },
          ]
        : [];
    }),
};
const reportDir = resolve(
  process.env.WT_QMUSE_AUDIT_REPORT || resolve(root, "artifacts/qmuse-runtime-dependencies"),
);
await mkdir(reportDir, { recursive: true });
if (args.includes("--build")) {
  const destination = resolve(reportDir, label + "-migration-model");
  await rm(destination, { recursive: true, force: true });
  for (const path of copied) {
    const to = resolve(destination, relativeName(path));
    await mkdir(dirname(to), { recursive: true });
    await cp(path, to);
  }
  await symlink(resolve(toolRoot, "node_modules"), resolve(destination, "node_modules"), "dir");
  // The platform uses a template build; these commands use the existing NAS
  // TypeScript/Vite without reinstalling or replacing its dependency versions.
  for (const [stage, command] of [
    ["typecheck", ["run", "typecheck"]],
    ["vite", ["exec", "vite", "build", "--base=./"]],
  ]) {
    const result = spawnSync("pnpm", command, {
      cwd: destination,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    const output = (result.stdout || "") + (result.stderr || "");
    await writeFile(resolve(reportDir, `${label}-${stage}.log`), output);
    report[stage] = {
      exitCode: result.status ?? 1,
      firstError:
        output.match(
          /(?:Could not resolve|Could not load|Module not found|error TS\d+)[^\n]*/,
        )?.[0] ||
        output.match(/Error:[^\n]*/)?.[0] ||
        null,
    };
    if (result.status !== 0) break;
  }
}
await writeFile(resolve(reportDir, label + ".json"), JSON.stringify(report, null, 2) + "\n");
console.log(
  JSON.stringify({ ...report, ambiguousRuntimeEdges: report.ambiguousRuntimeEdges.length }),
);
if (
  args.includes("--assert") &&
  (missing.length || report.typecheck?.exitCode || report.vite?.exitCode)
)
  process.exitCode = 1;
