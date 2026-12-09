import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, rm, readdir, stat } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { git, gitText, readGitSource } from "./datamine-git-source.mjs";

export const repository = "gszabi99/War-Thunder-Datamine";
const api = `https://api.github.com/repos/${repository}/`;
export const defaultRoot = resolve("artifacts/datamine-history-1x");
export async function collect(url, label, { root = defaultRoot, metadataProxy, mirror } = {}) {
  assert(/^[a-zA-Z0-9_.-]+$/.test(label), "Unsafe evidence label");
  assert.equal(new URL(url).href, url, "URL must be canonical");
  const official = url.startsWith(api);
  assert(
    official ||
      new RegExp(`^https://raw\\.githubusercontent\\.com/${repository}/[a-f0-9]{40}/`).test(url),
    "Only official repo API or pinned raw sources allowed",
  );
  let transportUrl = url;
  if (!official && mirror) {
    const parsed = new URL(mirror);
    assert(
      parsed.protocol === "https:" &&
        parsed.pathname === "/" &&
        !parsed.username &&
        !parsed.password &&
        !parsed.search &&
        !parsed.hash,
      "Invalid public HTTPS mirror origin",
    );
    transportUrl = parsed.origin + "/" + url;
  }
  await mkdir(root, { recursive: true });
  const host = new URL(transportUrl).hostname;
  const stopFile = resolve(root, `stop-${host}.json`);
  try {
    await readFile(stopFile);
    throw new Error(`Host stopped by prior access refusal: ${host}`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const bodyPath = resolve(root, `${label}.body`),
    proofPath = resolve(root, `${label}.source.json`);
  try {
    const proof = JSON.parse(await readFile(proofPath, "utf8"));
    const body = await readFile(bodyPath);
    assert.equal(proof.url, url);
    assert.equal(body.length, proof.bytes);
    assert.equal(createHash("sha256").update(body).digest("hex"), proof.sha256);
    return { body, proof, reused: true };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const temp = resolve(root, `.${label}-${randomUUID()}`);
  const headers = `${temp}.headers`;
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/proxy/i.test(key)),
  );
  const proxy = official ? metadataProxy : undefined;
  if (proxy) {
    const parsed = new URL(proxy);
    assert(
      ["http:", "https:"].includes(parsed.protocol) &&
        !parsed.username &&
        !parsed.password &&
        !parsed.search &&
        !parsed.hash,
      "Invalid metadata proxy",
    );
  }
  const args = [
    "-q",
    "--silent",
    "--show-error",
    "--proto",
    "=https",
    "--connect-timeout",
    "15",
    "--max-time",
    "50",
    "--max-filesize",
    "40000000",
    ...(proxy ? ["--proxy", proxy, "--noproxy", ""] : ["--proxy", "", "--noproxy", "*"]),
    "--user-agent",
    "war-thunder-history-media-research",
    "--dump-header",
    headers,
    "--output",
    temp,
    "--write-out",
    "%{http_code}",
    transportUrl,
  ];
  try {
    const result = await new Promise((done, reject) => {
      const child = spawn("curl", args, { env, stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "",
        stderr = "";
      child.stdout.on("data", (value) => {
        stdout += value;
      });
      child.stderr.on("data", (value) => {
        stderr = (stderr + value).slice(-2000);
      });
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0 ? done(Number(stdout)) : reject(new Error(`curl ${code}: ${stderr}`)),
      );
    });
    const headerText = await readFile(headers, "utf8");
    if (result !== 200) {
      if ([403, 429].includes(result))
        await writeFile(
          stopFile,
          JSON.stringify(
            {
              url,
              status: result,
              checkedAt: new Date().toISOString(),
              reason: "Stopped host; no bypass or retry",
            },
            null,
            2,
          ) + "\n",
        );
      throw Object.assign(new Error(`HTTP ${result}; no retry: ${url}`), { status: result });
    }
    const body = await readFile(temp);
    const contentType = headerText.match(/^content-type:\s*(.+)$/im)?.[1].trim() || null;
    if (
      contentType?.includes("text/html") &&
      /captcha|verify you are human|cf-chl-|challenge-platform/i.test(body.toString("utf8"))
    ) {
      await writeFile(
        stopFile,
        JSON.stringify({
          url,
          status: 200,
          checkedAt: new Date().toISOString(),
          reason: "Verification challenge; stopped host",
        }) + "\n",
      );
      throw new Error("Verification challenge; host stopped");
    }
    const proof = {
      repository,
      url,
      transportUrl,
      checkedAt: new Date().toISOString(),
      bytes: body.length,
      sha256: createHash("sha256").update(body).digest("hex"),
      contentType,
      link: headerText.match(/^link:\s*(.+)$/im)?.[1].trim() || null,
    };
    await rename(temp, bodyPath);
    await writeFile(proofPath, JSON.stringify(proof, null, 2) + "\n");
    return { body, proof, reused: false };
  } catch (error) {
    await writeFile(
      resolve(root, `${label}.failure.json`),
      JSON.stringify(
        {
          url,
          transportUrl,
          checkedAt: new Date().toISOString(),
          status: error.status ?? null,
          error: error.message,
          retried: false,
        },
        null,
        2,
      ) + "\n",
    );
    throw error;
  } finally {
    await rm(temp, { force: true });
    await rm(headers, { force: true });
  }
}
/** Collect a few exact historical samples through official blob API; bulk extraction belongs to local Git. */
export async function collectPinnedSource({ commit, path, treeLabel, label, ...options }) {
  assert(/^[a-f0-9]{40}$/.test(commit), "Full commit required");
  for (const value of [treeLabel, label])
    assert(typeof value === "string" && /^[a-zA-Z0-9_.-]+$/.test(value), "Unsafe evidence label");
  assert(
    typeof path === "string" &&
      !path.startsWith("/") &&
      !path.includes("\\") &&
      path.split("/").every((part) => part && part !== "." && part !== ".."),
    "Unsafe source path",
  );
  const root = options.root || defaultRoot;
  const treeProof = JSON.parse(await readFile(resolve(root, `${treeLabel}.source.json`), "utf8"));
  const treeBody = await readFile(resolve(root, `${treeLabel}.body`));
  assert.equal(createHash("sha256").update(treeBody).digest("hex"), treeProof.sha256);
  assert.equal(treeProof.url, `${api}git/trees/${commit}?recursive=1`);
  const tree = JSON.parse(treeBody);
  assert.equal(tree.truncated, false, "Complete official tree required");
  assert.equal(treeBody.length, treeProof.bytes);
  const entry = tree.tree.find((item) => item.path === path);
  assert(
    entry && entry.type === "blob" && ["100644", "100755"].includes(entry.mode),
    "Exact regular blob required",
  );
  const result = await collect(`${api}git/blobs/${entry.sha}`, `${label}-api`, {
    ...options,
    root,
  });
  const blob = JSON.parse(result.body);
  assert.equal(blob.sha, entry.sha);
  assert.equal(blob.encoding, "base64");
  const body = Buffer.from(blob.content, "base64");
  assert.equal(body.length, entry.size);
  assert.equal(body.length, blob.size);
  const gitBlobSha1 = createHash("sha1").update(`blob ${body.length}\0`).update(body).digest("hex");
  assert.equal(gitBlobSha1, entry.sha, "Git blob mismatch");
  const outputFile = `${label}${/\.(png|jpg|jpeg|webp|tga|dds)$/i.test(path) ? extname(path) : ".body"}`;
  const proof = {
    repository,
    commit,
    path,
    localFile: outputFile,
    url: `https://raw.githubusercontent.com/${repository}/${commit}/${path}`,
    checkedAt: result.proof.checkedAt,
    bytes: body.length,
    sha256: createHash("sha256").update(body).digest("hex"),
    gitBlobSha1,
    sourceKind: "datamine-history",
    verification: "official-tree-blob",
    apiEvidence: `${label}-api.source.json`,
    treeEvidence: `${treeLabel}.source.json`,
  };
  await writeFile(resolve(root, outputFile), body);
  await writeFile(resolve(root, `${label}.source.json`), JSON.stringify(proof, null, 2) + "\n");
  return { body, proof };
}

function parseCsv(text) {
  const rows = [];
  let row = [],
    field = "",
    quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === ";" && !quoted) {
      row.push(field);
      field = "";
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  assert(!quoted, "Unclosed CSV quote");
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
function parseBatch(buffer, expressions) {
  const objects = [];
  let offset = 0;
  for (const expression of expressions) {
    const end = buffer.indexOf(10, offset);
    assert(end >= 0, "Incomplete Git batch header");
    const header = buffer.subarray(offset, end).toString();
    offset = end + 1;
    if (header === `${expression} missing`) {
      objects.push(null);
      continue;
    }
    const [oid, type, size] = header.split(" ");
    assert(
      type === "blob" && /^[a-f0-9]{40}$/.test(oid) && /^\d+$/.test(size),
      "Invalid Git batch blob",
    );
    const body = buffer.subarray(offset, offset + Number(size));
    offset += Number(size);
    assert.equal(body.length, Number(size));
    assert.equal(buffer[offset++], 10);
    assert.equal(
      createHash("sha1").update(`blob ${body.length}\0`).update(body).digest("hex"),
      oid,
    );
    objects.push({ oid, body });
  }
  assert.equal(offset, buffer.length, "Unexpected Git batch suffix");
  return objects;
}
export async function scanLocalHistory({ repositoryPath, root = defaultRoot }) {
  await mkdir(root, { recursive: true });
  const opts = { cwd: resolve(repositoryPath), timeout: 300000 };
  assert.equal(await gitText(["rev-parse", "--is-shallow-repository"], opts), "false");
  const head = await gitText(["rev-parse", "HEAD"], opts);
  const beforeStatus = await gitText(["status", "--porcelain=v1"], opts);
  assert.equal(beforeStatus, "", "Historical source checkout must be clean");
  const commits = (
    await gitText(["log", "--reverse", "--topo-order", "--format=%H%x09%cI%x09%s", head], opts)
  )
    .split("\n")
    .map((line) => {
      const [commit, date, ...subject] = line.split("\t");
      return { commit, date, subject: subject.join("\t") };
    });
  const versionPaths = ["version", "aces.vromfs.bin_u/version"];
  const requests = commits.flatMap((c) => versionPaths.map((path) => `${c.commit}:${path}`));
  const objects = parseBatch(
    await git(["cat-file", "--batch"], { ...opts, input: requests.join("\n") + "\n" }),
    requests,
  );
  commits.forEach((c, i) => {
    c.versions = versionPaths
      .map((path, j) =>
        objects[i * 2 + j]
          ? {
              path,
              gitBlobSha1: objects[i * 2 + j].oid,
              version: objects[i * 2 + j].body.toString().trim(),
            }
          : null,
      )
      .filter(Boolean);
    c.version = c.versions[0]?.version || null;
  });
  const oneX = commits.filter((c) => /^1\./.test(c.version));
  assert(oneX.length > 0);
  const census = {
    head,
    total: commits.length,
    oneX,
    missing: commits.filter((c) => !c.version),
    conflicts: commits.filter((c) => new Set(c.versions.map((v) => v.version)).size > 1),
  };
  await writeFile(
    resolve(root, "local-version-census.json"),
    JSON.stringify(census, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      phase: "version-census",
      total: commits.length,
      oneX: oneX.length,
      first: oneX[0].version,
      last: oneX.at(-1).version,
    }),
  );
  const paths = new Map(),
    textObjects = new Map(),
    directoryChanges = [],
    treeProofs = [];
  let previous = new Set();
  const imagePattern = /\.(png|jpe?g|tga|dds|webp|bmp|tiff?|avif)$/i;
  const interesting =
    /old.?lang|encyclop|histor|biograph|photo|description|(?:^|\/)(?:units|shop)\.csv$/i;
  const guiCandidate =
    /^(?:gui|aces)\..*\/(?:scripts|config|gui)\/.*(?:encyclop|aircraft|unit|airinfo|showinfo|infownd|info\.nut)/i;
  for (let i = 0; i < oneX.length; i++) {
    const pin = oneX[i];
    const treeBody = await git(["ls-tree", "-r", "-z", "--full-tree", pin.commit], opts);
    const names = new Set(),
      roots = new Set();
    let files = 0;
    for (const line of treeBody.toString().split("\0").filter(Boolean)) {
      const match = /^(\d+) (\w+) ([a-f0-9]{40})\t(.+)$/.exec(line);
      assert(match, "Invalid tree entry");
      const [, mode, type, oid, path] = match;
      names.add(path);
      roots.add(path.split("/")[0]);
      files++;
      const language = /\.csv$/i.test(path);
      const image = imagePattern.test(path),
        gui = guiCandidate.test(path) && /\.(nut|blkx|tpl|css)$/i.test(path);
      if (!(image || language || interesting.test(path) || gui)) continue;
      let entry = paths.get(path);
      if (!entry) {
        entry = { path, image, gui, mode, type, first: pin.commit, last: pin.commit, objects: {} };
        paths.set(path, entry);
      }
      entry.last = pin.commit;
      if (!entry.objects[oid])
        entry.objects[oid] = { commit: pin.commit, gameVersion: pin.version };
      if (
        type === "blob" &&
        !image &&
        (language || interesting.test(path) || gui) &&
        !textObjects.has(oid)
      )
        textObjects.set(oid, { commit: pin.commit, gameVersion: pin.version, path, oid, gui });
    }
    const added = [...names].filter((path) => !previous.has(path)),
      deleted = [...previous].filter((path) => !names.has(path));
    if (added.length || deleted.length)
      directoryChanges.push({
        commit: pin.commit,
        gameVersion: pin.version,
        roots: [...roots],
        added,
        deleted,
      });
    treeProofs.push({
      commit: pin.commit,
      gameVersion: pin.version,
      files,
      bytes: treeBody.length,
      sha256: createHash("sha256").update(treeBody).digest("hex"),
    });
    previous = names;
    if ((i + 1) % 60 === 0)
      console.log(
        JSON.stringify({
          phase: "trees",
          scanned: i + 1,
          total: oneX.length,
          candidateTextObjects: textObjects.size,
        }),
      );
  }
  const inventory = {
    head,
    checkedAt: new Date().toISOString(),
    commitsScanned: oneX.length,
    treeProofs,
    directoryChanges,
    paths: [...paths.values()],
  };
  await writeFile(resolve(root, "local-inventory.json"), JSON.stringify(inventory, null, 2) + "\n");
  const references = [],
    textCandidates = [],
    textStats = [],
    samples = new Map();
  const knownUnitIds = new Set(),
    descriptionKeyEvidence = [];
  for (const item of textObjects.values()) {
    const source = await readGitSource({
      repositoryPath: opts.cwd,
      commit: item.commit,
      path: item.path,
    });
    assert.equal(source.provenance.gitBlobSha1, item.oid);
    const text = source.body.toString("utf8");
    if (item.gui || /encyclopedia\.blkx$/.test(item.path)) {
      const hits = text
        .split("\n")
        .map((line, i) => ({ line: i + 1, text: line.trim().slice(0, 350) }))
        .filter((x) =>
          /old.?lang|ui\/slides|encyclopedia|(?:histor|descrip|biograph|photo)/i.test(x.text),
        );
      if (hits.length) references.push({ source: source.provenance, hits });
    }
    if (/\.csv$/i.test(item.path)) {
      const rows = parseCsv(text),
        headers = rows.shift();
      const en = headers.indexOf("<English>");
      if (en < 0) continue;
      let long = 0,
        candidates = 0;
      for (const row of rows) {
        const english = row[en] || "";
        if (english.length > 500) long++;
        if (/\/units\.csv$/.test(item.path) && row[0].endsWith("_0"))
          knownUnitIds.add(row[0].replace(/^units\//, "").slice(0, -2));
        const description = /^encyclopedia\/(.+)\/desc$/.exec(row[0]);
        if (description)
          descriptionKeyEvidence.push({
            id: description[1],
            key: row[0],
            source: source.provenance,
          });
        if (
          !(
            english.length >= 90 &&
            (/(?:18|19|20)\d{2}/.test(english) ||
              /(?:developed|designed|manufactur|prototype|production|served|historical|history|pilot|squadron)/i.test(
                english,
              ))
          )
        )
          continue;
        if (!/desc|histor|biograph/i.test(row[0]) && !/units\.csv$/.test(item.path)) continue;
        candidates++;
        const fields = headers
          .map((column, i) => ({ column, text: row[i] || "" }))
          .filter((x) => /^<(?:English|Russian|Chinese)>$/.test(x.column) && x.text);
        const identity = createHash("sha256")
          .update(JSON.stringify([row[0], fields]))
          .digest("hex");
        let candidate = samples.get(identity);
        if (!candidate) {
          candidate = {
            id: identity,
            fieldKey: row[0],
            source: source.provenance,
            fields,
            appearances: [],
          };
          samples.set(identity, candidate);
          textCandidates.push(candidate);
        }
        candidate.appearances.push({
          commit: item.commit,
          gameVersion: item.gameVersion,
          gitBlobSha1: item.oid,
        });
      }
      textStats.push({
        source: source.provenance,
        rows: rows.length,
        longEnglishValues: long,
        candidateRows: candidates,
      });
    }
  }
  const directDescriptions = descriptionKeyEvidence.filter((x) =>
    knownUnitIds.has(x.id.replace(/^units\//, "")),
  );
  await writeFile(
    resolve(root, "local-language-key-audit.json"),
    JSON.stringify(
      {
        knownUnitIds: [...knownUnitIds],
        descriptionKeyOccurrences: descriptionKeyEvidence,
        exactVehicleDescriptionMatches: directDescriptions,
      },
      null,
      2,
    ) + "\n",
  );
  await writeFile(
    resolve(root, "local-gui-references.json"),
    JSON.stringify(references, null, 2) + "\n",
  );
  await writeFile(
    resolve(root, "local-text-candidates.json"),
    JSON.stringify({ textStats, candidates: textCandidates }, null, 2) + "\n",
  );
  const summary = {
    head,
    checkedAt: new Date().toISOString(),
    totalCommits: commits.length,
    oneXCommits: oneX.length,
    first: oneX[0],
    last: oneX.at(-1),
    uniqueVersions: new Set(oneX.map((x) => x.version)).size,
    imagePaths: [...paths.values()].filter((x) => x.image).length,
    candidateTextPaths: [...paths.values()].filter((x) => !x.image).length,
    candidateTextObjects: textObjects.size,
    guiReferenceObjects: references.length,
    historicalTextCandidates: textCandidates.length,
    earlyLanguagePaths: [...new Set(directoryChanges.flatMap((c) => c.added))].filter((path) =>
      /^aces\.vromfs\.bin_u\/(?:old)?lang\//i.test(path),
    ),
    uniqueImageObjects: new Set(
      [...paths.values()].filter((x) => x.image).flatMap((x) => Object.keys(x.objects)),
    ).size,
    oldlangPaths: [...paths.keys()].filter((x) => /old.?lang/i.test(x)),
    namedHistoryMediaPaths: [...paths.keys()].filter((x) =>
      /histor|biograph|photo|ui\/slides/i.test(x),
    ),
    scannedCsvObjects: textStats.length,
    exactVehicleDescriptionMatches: directDescriptions.length,
    knownUnitIds: knownUnitIds.size,
    checkoutUnchanged:
      (await gitText(["rev-parse", "HEAD"], opts)) === head &&
      (await gitText(["status", "--porcelain=v1"], opts)) === beforeStatus,
    networkRequests: 0,
    binaryContentsRead: 0,
  };
  assert(summary.checkoutUnchanged);
  await writeFile(
    resolve(root, "local-scan-summary.json"),
    JSON.stringify(summary, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      phase: "local-scan-complete",
      ...summary,
      namedHistoryMediaPaths: summary.namedHistoryMediaPaths.length,
    }),
  );
  return summary;
}

export async function finalizeLocalHistory({ repositoryPath, root = defaultRoot }) {
  const readJson = async (name) => JSON.parse(await readFile(resolve(root, name), "utf8"));
  const summary = await readJson("local-scan-summary.json");
  assert.equal(summary.head, await gitText(["rev-parse", "HEAD"], { cwd: repositoryPath }));
  const inventory = await readJson("local-inventory.json");
  const census = await readJson("local-version-census.json");
  const audit = await readJson("local-language-key-audit.json");
  const candidateData = await readJson("local-text-candidates.json");
  const registerPath = resolve("data/datamine-history-media.json");
  const register = JSON.parse(await readFile(registerPath, "utf8"));
  const liveryCandidates = candidateData.candidates.filter((c) =>
    /(?:unlocks_skins|regional_skins)\.csv$/.test(c.source.path),
  );
  const note = register.historicalTextSamples[0];
  const p36 = candidateData.candidates.find((c) => c.fieldKey === note.fieldKey);
  assert(p36 && p36.fields.some((x) => x.text.includes("Philip Rasmussen")));
  const earliestNote = await readGitSource({
    repositoryPath,
    commit: p36.source.commit,
    path: p36.source.path,
  });
  assert.equal(earliestNote.provenance.gitBlobSha1, p36.source.gitBlobSha1);
  await writeFile(
    resolve(root, "p-36a_rasmussen-history-note.json"),
    JSON.stringify(
      {
        vehicleId: note.vehicleId,
        kind: note.kind,
        fieldKey: p36.fieldKey,
        source: earliestNote.provenance,
        fields: p36.fields,
        objectAppearances: p36.appearances,
      },
      null,
      2,
    ) + "\n",
  );
  note.localHistoryVerification = {
    source: earliestNote.provenance,
    earliestInspectedVersion: p36.appearances[0].gameVersion,
    textVariantsInSelectedLanguages: candidateData.candidates.filter(
      (c) => c.fieldKey === note.fieldKey,
    ).length,
  };
  register.historicalLiveryFinding = {
    kind: "livery-caption-candidates-not-full-vehicle-history",
    candidateTextVariants: liveryCandidates.length,
    uniqueFieldKeys: new Set(liveryCandidates.map((x) => x.fieldKey)).size,
    bulkCollected: false,
  };
  for (const [label, reasonZh] of [
    ["local-first-p36", "最早 tex 目录版本的 P-36 做旧渲染卡，不是真实历史照片。"],
    ["local-first-tiger", "最早 tex 目录版本的虎式做旧渲染卡，不是真实历史照片。"],
  ]) {
    const source = await readJson(`${label}.source.json`);
    delete source.localFile;
    if (!register.excludedImageSamples.some((x) => x.source.gitBlobSha1 === source.gitBlobSha1))
      register.excludedImageSamples.push({
        source,
        classification: "game-render-not-historical-photograph",
        vehicleId: null,
        reasonZh,
      });
  }
  const allPaths = [...new Set(inventory.directoryChanges.flatMap((x) => x.added))];
  const directoryAudit = {
    head: summary.head,
    commits: summary.oneXCommits,
    uniqueImageObjects: summary.uniqueImageObjects,
    earlyLanguagePaths: summary.earlyLanguagePaths,
    csvPaths: allPaths.filter((path) => /\.csv$/i.test(path)),
    rootIntroductions: {},
    historyLikeNonMissionPaths: allPaths.filter(
      (path) =>
        /old.?lang|photo|biograph|\/history|ui\/slides/i.test(path) &&
        !/missions|chathistory/.test(path),
    ),
    changes: inventory.directoryChanges.map((c) => ({
      commit: c.commit,
      version: c.gameVersion,
      added: c.added.length,
      deleted: c.deleted.length,
    })),
    treeProofs: inventory.treeProofs,
  };
  for (const c of inventory.directoryChanges)
    for (const name of c.roots)
      directoryAudit.rootIntroductions[name] ||= { commit: c.commit, version: c.gameVersion };
  await writeFile(
    resolve(root, "local-directory-audit.json"),
    JSON.stringify(directoryAudit, null, 2) + "\n",
  );
  const csvSources = candidateData.textStats.map((x) => ({
    source: x.source,
    rows: x.rows,
    candidateRows: x.candidateRows,
  }));
  await writeFile(
    resolve(root, "local-language-summary.json"),
    JSON.stringify(
      {
        csvObjects: csvSources,
        normalizedKnownUnitIds: audit.knownUnitIds.length,
        exactVehicleDescriptionMatches: audit.exactVehicleDescriptionMatches,
        normalization: "strip optional units/ prefix; strip _0 name suffix",
        scannedDescriptionKeys: [...new Set(audit.descriptionKeyOccurrences.map((x) => x.key))],
      },
      null,
      2,
    ) + "\n",
  );
  const refs = await readJson("local-gui-references.json");
  await writeFile(
    resolve(root, "local-gui-reference-summary.json"),
    JSON.stringify(
      refs
        .map((x) => ({
          source: x.source,
          hits: x.hits.filter((h) =>
            /isUnitDescriptionValid|WikiUnitInfo|encyclopedia\/|ui\/slides|old.?lang/.test(h.text),
          ),
        }))
        .filter((x) => x.hits.length),
      null,
      2,
    ) + "\n",
  );
  const proofFiles = (await readdir(root)).filter((x) => x.endsWith(".source.json"));
  const remoteSummary = [];
  for (const name of proofFiles) {
    const proof = await readJson(name);
    if (!proof.commit) remoteSummary.push({ evidence: name, ...proof });
  }
  await writeFile(
    resolve(root, "remote-metadata-summary.json"),
    JSON.stringify(remoteSummary, null, 2) + "\n",
  );
  const compactCensus = {
    ...census,
    oneX: census.oneX.map(({ commit, date, version, versions }) => ({
      commit,
      date,
      version,
      versions,
    })),
    missing: census.missing.map((x) => ({ commit: x.commit, date: x.date, subject: x.subject })),
  };
  await writeFile(
    resolve(root, "local-version-census.json"),
    JSON.stringify(compactCensus, null, 2) + "\n",
  );
  register.checkedAt = new Date().toISOString();
  register.status = "bounded-local-1x-scan-complete";
  register.history.whole1xHistoryScanned = true;
  register.history.localScan = {
    head: summary.head,
    totalCommitsEnumerated: summary.totalCommits,
    oneXCommits: summary.oneXCommits,
    uniqueGameVersions: summary.uniqueVersions,
    imagePaths: summary.imagePaths,
    uniqueImageObjects: summary.uniqueImageObjects,
    candidateTextObjects: summary.candidateTextObjects,
    languageCsvObjects: summary.scannedCsvObjects,
    guiReferenceObjects: summary.guiReferenceObjects,
    exactVehicleDescriptionMatches: summary.exactVehicleDescriptionMatches,
    normalizedKnownUnitIds: summary.knownUnitIds,
    earlyAcesLanguagePaths: summary.earlyLanguagePaths,
    oldlangPaths: summary.oldlangPaths,
    networkRequests: 0,
    additionalBinarySamplesRead: 2,
    totalBinarySamplesReviewed: 4,
    allBinaryContentsInspected: false,
  };
  register.pending = [];
  register.limitations = [
    "仅覆盖固定 master 历史中实际版本文件识别出的 360 个 1.x 提交，最早 1.95.1.7；不含 1.41 等未保存在本仓历史中的更早客户端。",
    "已枚举全部 1.x 图片路径与对象，按目录变化、GUI 引用和文件类型筛选；共检查 4 张有线索的图片，未无界解码所有二进制。因此 0 张确证照片不等于证明所有图片 blob 都不含照片。",
    "本仓未保存的本地化、图片或更早客户端内容仍未知；不能从入库目录缺失推断游戏从未有历史介绍。",
    "涂装历史注记仅关联同版 CSV 精确载具命名空间，不代表完整载具沿革或现实涂装史已独立核实；未加入现行发布资料。",
  ];
  await writeFile(registerPath, JSON.stringify(register, null, 2) + "\n");
  const keep = new Set([
    "p-36a_rasmussen-history-note.json",
    "historical-livery-notes.json",
    "local-version-census.json",
    "local-scan-summary.json",
    "local-directory-audit.json",
    "local-language-summary.json",
    "local-gui-reference-summary.json",
    "remote-metadata-summary.json",
    "local-fixture-result.json",
  ]);
  const removed = [];
  let bytes = 0;
  for (const name of await readdir(root)) {
    if (keep.has(name) || name === "cleanup-summary.json") continue;
    const path = resolve(root, name),
      info = await stat(path);
    if (!info.isFile()) continue;
    removed.push(name);
    bytes += info.size;
    await rm(path);
  }
  await writeFile(
    resolve(root, "cleanup-summary.json"),
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        removedFiles: removed,
        removedBytes: bytes,
        originalGitBlobsPreserved: true,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    JSON.stringify({
      phase: "registered-and-cleaned",
      liveryCandidates: liveryCandidates.length,

      confirmedPhotographs: register.confirmedHistoricalPhotographs.length,
      removedFiles: removed.length,
      removedBytes: bytes,
    }),
  );
  return register;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2),
    opts = {};
  for (let i = 0; i < args.length; i += 2) {
    assert(
      [
        "--api",
        "--raw",
        "--label",
        "--metadata-proxy",
        "--mirror",
        "--root",
        "--local",
        "--repository",
        "--finalize",
      ].includes(args[i]) && args[i + 1],
      "Invalid/missing argument",
    );
    assert(!Object.hasOwn(opts, args[i]), "Duplicate argument");
    opts[args[i]] = args[i + 1];
  }
  if (opts["--finalize"] === "true") {
    assert(opts["--repository"], "--repository required");
    await finalizeLocalHistory({
      repositoryPath: opts["--repository"],
      root: opts["--root"] && resolve(opts["--root"]),
    });
  } else if (opts["--local"] === "true") {
    assert(opts["--repository"], "--repository required for local scan");
    await scanLocalHistory({
      repositoryPath: opts["--repository"],
      root: opts["--root"] && resolve(opts["--root"]),
    });
  } else {
    assert(Boolean(opts["--api"]) !== Boolean(opts["--raw"]), "Use exactly one --api or --raw");
    const url = opts["--raw"] || api + opts["--api"];
    const result = await collect(url, opts["--label"], {
      root: opts["--root"] && resolve(opts["--root"]),
      metadataProxy: opts["--metadata-proxy"],
      mirror: opts["--mirror"],
    });
    console.log(JSON.stringify({ ...result.proof, reused: result.reused }));
  }
}
