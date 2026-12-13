import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { resolve, relative, join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { isDeepStrictEqual } from "node:util";
import {
  fetchDatamineSource,
  fetchDatamineJSON,
  validateDatamineCommit,
  datamineRepository,
} from "./datamine-source.mjs";

const execute = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const parserVersion = "datamine-update-v1";
const hash = (body) => createHash("sha256").update(body).digest("hex");
const pointer = (key) => String(key).replaceAll("~", "~0").replaceAll("/", "~1");

export function semanticDiff(before, after, limit = 10000) {
  const changes = [];
  let truncated = false;
  function visit(left, right, path, leftPresent = true, rightPresent = true) {
    if (leftPresent && rightPresent && isDeepStrictEqual(left, right)) return;
    if (changes.length >= limit) {
      truncated = true;
      return;
    }
    const objects =
      leftPresent &&
      rightPresent &&
      left !== null &&
      right !== null &&
      typeof left === "object" &&
      typeof right === "object" &&
      !Array.isArray(left) &&
      !Array.isArray(right);
    if (objects) {
      for (const key of [...new Set([...Object.keys(left), ...Object.keys(right)])].sort()) {
        visit(
          left[key],
          right[key],
          `${path}/${pointer(key)}`,
          Object.hasOwn(left, key),
          Object.hasOwn(right, key),
        );
        if (truncated) break;
      }
    } else {
      changes.push({
        field: path || "/",
        label: !leftPresent ? "added" : !rightPresent ? "removed" : "changed",
        before: { present: leftPresent, value: leftPresent ? left : null },
        after: { present: rightPresent, value: rightPresent ? right : null },
      });
    }
  }
  visit(before, after, "");
  return { changes, truncated };
}

export function parseLocalizationCSV(text) {
  const rows = [];
  let row = [],
    field = "",
    quoted = false,
    closed = false;
  text = text.replace(/^\uFEFF/u, "");
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index++;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else field += char;
    } else if (char === '"' && !field && !closed) quoted = true;
    else if (char === ";") {
      row.push(field);
      field = "";
      closed = false;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      row.push(field);
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = "";
      closed = false;
    } else {
      if (closed || char === '"') throw new Error("Malformed localization CSV quoting");
      field += char;
    }
  }
  if (quoted) throw new Error("Unclosed localization CSV quote");
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const header = rows.shift();
  if (!header || new Set(header).size !== header.length)
    throw new Error("Missing or duplicate CSV headers");
  const table = Object.create(null);
  for (const cells of rows) {
    if (cells.length !== header.length || Object.hasOwn(table, cells[0]))
      throw new Error("Incomplete or duplicate localization row");
    table[cells[0]] = Object.fromEntries(
      header.slice(1).map((name, index) => [name, cells[index + 1]]),
    );
  }
  return { header, rows: table };
}

export async function readInput(spec, commit, options) {
  try {
    if (spec.format === "json") {
      const { data, source } = await fetchDatamineJSON(spec.path, {
        ...options,
        commit,
        parserVersion,
      });
      return { state: "available", data, source };
    }
    const { body, source } = await fetchDatamineSource(spec.path, {
      ...options,
      commit,
      parserVersion,
    });
    return {
      state: "available",
      source,
      data:
        spec.format === "csv" ? parseLocalizationCSV(body.toString("utf8")) : body.toString("utf8"),
    };
  } catch (error) {
    if ([403, 429].includes(error.status || error.statusCode)) throw error;
    return {
      state: (error.status || error.statusCode) === 404 ? "missing" : "unavailable",
      error: error.message,
      source: {
        repository: datamineRepository,
        commit,
        path: spec.path,
        url: `https://raw.githubusercontent.com/${datamineRepository}/${commit}/${spec.path}`,
        checkedAt: options.offline ? null : new Date().toISOString(),
        sha256: null,
        bytes: null,
        parserVersion,
      },
    };
  }
}

export async function compareInputs(specs, baseline, candidate, options, reader = readInput) {
  const records = [];
  for (const spec of specs) {
    const before = await reader(spec, baseline, options);
    const after = await reader(spec, candidate, options);
    const unavailable =
      before.state === "unavailable" ||
      after.state === "unavailable" ||
      (before.state === "missing" && after.state === "missing");
    const label = unavailable
      ? "unavailable"
      : before.state === "missing"
        ? "added"
        : after.state === "missing"
          ? "removed"
          : before.source.sha256 === after.source.sha256
            ? "unchanged"
            : "changed";
    const diff =
      before.state === "available" && after.state === "available"
        ? semanticDiff(before.data, after.data, options.maxChanges)
        : { changes: [], truncated: false };
    const strip = ({ data, ...side }) =>
      spec.id === "version" && side.state === "available"
        ? { ...side, versionMarker: data.trim() || null }
        : side;
    records.push({
      ...spec,
      label,
      baseline: strip(before),
      candidate: strip(after),
      semantic: diff,
    });
  }
  return records;
}

async function commitMetadata(commit, options) {
  const url = `https://api.github.com/repos/${datamineRepository}/commits/${commit}`;
  const directory = resolve(options.cacheDir, "_commit-metadata");
  const filename = join(directory, `${commit}.json`);
  function decode(body, source) {
    const data = JSON.parse(body.toString("utf8"));
    if (
      data.sha !== commit ||
      !data.commit?.tree?.sha ||
      !data.commit?.message ||
      source.sha256 !== hash(body) ||
      source.bytes !== body.length ||
      source.url !== url ||
      source.commit !== commit ||
      source.repository !== datamineRepository ||
      !Number.isFinite(Date.parse(source.checkedAt))
    )
      throw new Error("Invalid commit metadata evidence");
    return {
      state: "available",
      sha: data.sha,
      tree: data.commit.tree.sha,
      committedAt: data.commit.committer?.date ?? null,
      message: data.commit.message,
      versionInMessage: data.commit.message.match(/\b\d+\.\d+\.\d+\.\d+\b/u)?.[0] ?? null,
      source,
    };
  }
  try {
    return decode(
      await readFile(filename),
      JSON.parse(await readFile(`${filename}.source.json`, "utf8")),
    );
  } catch (error) {
    if (options.offline) return { state: "unavailable", error: error.message, url, commit };
  }
  const proxy = options.proxy || process.env.WT_DATAMINE_PROXY;
  if (proxy) {
    const parsed = new URL(proxy);
    if (
      parsed.protocol !== "http:" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash
    )
      throw new Error("Invalid local HTTP proxy");
  }
  const temporary = await mkdtemp(join(tmpdir(), "wt-datamine-metadata-"));
  try {
    const output = join(temporary, "body");
    const result = await execute(
      "curl",
      [
        "-q",
        "--silent",
        "--show-error",
        "--proto",
        "=https",
        "--max-time",
        "35",
        "--max-filesize",
        "4000000",
        ...(proxy ? ["--proxy", proxy, "--noproxy", ""] : ["--noproxy", "*"]),
        "--header",
        "Accept: application/vnd.github+json",
        "--user-agent",
        "WT-Workbench-datamine-update",
        "--output",
        output,
        "--write-out",
        "%{http_code}",
        url,
      ],
      { timeout: 40000 },
    );
    const status = Number(result.stdout.trim());
    if (status !== 200) {
      const error = new Error(`Commit metadata HTTP ${status}`);
      error.status = status;
      throw error;
    }
    const body = await readFile(output);
    const source = {
      repository: datamineRepository,
      commit,
      path: `commits/${commit}`,
      url,
      checkedAt: new Date().toISOString(),
      sha256: hash(body),
      bytes: body.length,
      parserVersion,
    };
    const metadata = decode(body, source);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(filename, body, { flag: "wx", mode: 0o600 });
    await writeFile(`${filename}.source.json`, JSON.stringify(source, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    return metadata;
  } catch (error) {
    if ([403, 429].includes(error.status)) throw error;
    return { state: "unavailable", error: error.message, url, commit };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

export function markdownReport(report) {
  const lines = [
    "# Datamine candidate comparison",
    "",
    `Baseline: ${report.baseline}`,
    `Candidate: ${report.candidate}`,
    `Generated: ${report.generatedAt}`,
    `Complete within selected paths: ${report.complete}`,
    "",
    "Explicit paths only. Repository-wide discovery: not performed. No live data changed or published.",
    "",
    "Client costs are not account outstanding RP. Keep mode/conditions on BR; no CNY, equivalent armor or range inference.",
    "",
  ];
  for (const side of ["baseline", "candidate"]) {
    const meta = report.metadata[side];
    lines.push(
      `## ${side} metadata`,
      "",
      `State: ${meta.state}; version from message: ${meta.versionInMessage ?? "unknown"}`,
      `Commit message: ${JSON.stringify(meta.message ?? null)}`,
      `Evidence: ${JSON.stringify(meta.source ?? { url: meta.url, error: meta.error })}`,
      "",
    );
  }
  for (const record of report.records) {
    lines.push(
      `## ${record.label}: ${record.path}`,
      "",
      `Purpose: ${record.purpose ?? "Explicit selected source"}`,
      "",
    );
    for (const side of ["baseline", "candidate"])
      lines.push(`${side}: ${JSON.stringify(record[side])}`, "");
    lines.push(
      `Semantic changes: ${record.semantic.changes.length}; truncated: ${record.semantic.truncated}`,
      "",
    );
    for (const change of record.semantic.changes)
      lines.push(
        `- ${change.label} ${JSON.stringify(change.field)}: ${JSON.stringify(change.before)} → ${JSON.stringify(change.after)}`,
      );
    lines.push("");
  }
  return lines.join("\n") + "\n";
}

export const help = `Usage: node scripts/datamine-update.mjs --baseline <40-char SHA> --candidate <40-char SHA> (--offline | --network) [options]
No arguments or --help: show help only, no reads or network.
--subset <id>        Repeatable registered source ID (version, costs-br, rank-gates, units, modifications, weaponry, menu)
--path <exact-path>  Repeatable additional/filter path; JSON .blkx/.json, localization .csv or text
--cache-dir <dir>    Verified retained source cache (default artifacts/private-datamine-cache)
--output <dir>       New private report directory inside artifacts; never overwrite
--proxy <url>        Local HTTP proxy, or WT_DATAMINE_PROXY
--max-changes <n>    Per-file semantic limit, default 10000 (truncation makes report incomplete)
Exit 0: complete for selected paths; 2: incomplete report; 1: invalid arguments/access failure.
No tree/compare API, recursive download, canonical writes, publication or scheduling.
`;

export async function main(args = process.argv.slice(2)) {
  if (!args.length || args.includes("--help")) {
    process.stdout.write(help);
    return;
  }
  const values = { subset: [], path: [] };
  for (let index = 0; index < args.length; index++) {
    if (!args[index].startsWith("--")) throw new Error(`Invalid option: ${args[index]}`);
    const key = args[index].replace(/^--/u, "");
    if (["offline", "network"].includes(key)) {
      values[key] = true;
      continue;
    }
    if (
      ![
        "baseline",
        "candidate",
        "subset",
        "path",
        "cache-dir",
        "output",
        "proxy",
        "max-changes",
      ].includes(key) ||
      !args[index + 1] ||
      args[index + 1].startsWith("--")
    )
      throw new Error(`Invalid option: ${args[index]}`);
    const value = args[++index];
    if (["subset", "path"].includes(key)) values[key].push(value);
    else {
      if (Object.hasOwn(values, key)) throw new Error(`Duplicate option: ${key}`);
      values[key] = value;
    }
  }
  const baseline = validateDatamineCommit(values.baseline),
    candidate = validateDatamineCommit(values.candidate);
  if (Boolean(values.offline) === Boolean(values.network))
    throw new Error("Select exactly one of --offline or --network");
  const maxChanges = Number(values["max-changes"] ?? 10000);
  if (!Number.isSafeInteger(maxChanges) || maxChanges < 1 || maxChanges > 100000)
    throw new Error("Invalid --max-changes (1..100000)");
  const scope = JSON.parse(await readFile(join(root, "data/datamine-update-sources.json"), "utf8"));
  for (const id of values.subset)
    if (!scope.sources.some((spec) => spec.id === id)) throw new Error(`Unknown subset: ${id}`);
  for (const path of values.path)
    if (
      !/^[A-Za-z0-9_./-]{1,240}$/u.test(path) ||
      path.split("/").some((part) => !part || part === "." || part === "..")
    )
      throw new Error("Invalid source path");
  const selected = values.subset.length
    ? scope.sources.filter((spec) => values.subset.includes(spec.id))
    : values.path.length
      ? []
      : scope.sources;
  for (const path of values.path)
    if (!selected.some((spec) => spec.path === path))
      selected.push(
        scope.sources.find((spec) => spec.path === path) ?? {
          id: path,
          path,
          format: /\.(blkx|json)$/u.test(path) ? "json" : path.endsWith(".csv") ? "csv" : "text",
        },
      );
  if (selected.length > 32) throw new Error("At most 32 explicit paths per comparison");
  const options = {
    cacheDir: resolve(values["cache-dir"] ?? "artifacts/private-datamine-cache"),
    proxy: values.proxy,
    offline: Boolean(values.offline),
    maxChanges,
  };
  const output = resolve(
    values.output ??
      join(
        root,
        "artifacts/private-datamine-updates",
        `${baseline.slice(0, 12)}-${candidate.slice(0, 12)}-${Date.now()}`,
      ),
  );
  const location = relative(join(root, "artifacts"), output);
  if (!location || location.startsWith("..") || location.startsWith("/"))
    throw new Error("Report output must be inside repository artifacts");
  const metadata = {
    baseline: await commitMetadata(baseline, options),
    candidate: await commitMetadata(candidate, options),
  };
  const records = await compareInputs(selected, baseline, candidate, options);
  const complete =
    Object.values(metadata).every((meta) => meta.state === "available") &&
    records.every((record) => record.label !== "unavailable" && !record.semantic.truncated);
  const report = {
    schemaVersion: 1,
    parserVersion,
    repository: datamineRepository,
    generatedAt: new Date().toISOString(),
    baseline,
    candidate,
    scope: {
      discovery: "explicit-paths-only",
      repositoryWide: false,
      selectedPaths: selected.map((spec) => spec.path),
    },
    complete,
    metadata,
    summary: Object.fromEntries(
      ["added", "changed", "removed", "unavailable", "unchanged"].map((label) => [
        label,
        records.filter((record) => record.label === label).length,
      ]),
    ),
    records,
  };
  await mkdir(resolve(output, ".."), { recursive: true, mode: 0o700 });
  await mkdir(output, { mode: 0o700 });
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  await writeFile(join(output, "report.md"), markdownReport(report), { flag: "wx", mode: 0o600 });
  process.stdout.write(JSON.stringify({ output, complete, summary: report.summary }) + "\n");
  if (!complete) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
