import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { build } from "esbuild";
import { webcrypto, createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
const source = await build({ entryPoints: [new URL("../../previews/protection-result/protection-access.mjs", import.meta.url).pathname], bundle: true, write: false, format: "iife", globalName: "ProtectionAuth", define: { PROTECTION_API_PREFIX: '"gold-preview/protection"' } });
function environment(request) {
  const appended = [], values = new Map();
  const host = { append: value => appended.push(value) };
  const context = vm.createContext({ crypto: webcrypto, TextEncoder, TextDecoder, URL, URLSearchParams, Blob, DecompressionStream, AbortSignal, Uint8Array, Event, Response, fetch: request,
    navigator: { storage: { getDirectory() { throw Error("no storage"); } } },
    location: { hash: "#entry=" + "1".repeat(64), pathname: "/war-thunder-analysis/", search: "?vehicle=fixture", origin: "https://render.mrtreasure.cc" },
    history: { state: null, replaceState() {} }, sessionStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) },
    localStorage: { getItem: key => key === "wt-stats-device-v1" ? "fixture-device-ticket" : null },
    document: { hidden: false, querySelector: () => host, createElement: tag => ({ tag, remove() {} }), addEventListener() {} },
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {},
  });
  context.window = { addEventListener() {}, open() { throw Error("login must require a user click"); } };
  vm.runInContext(source.outputFiles[0].text, context);
  return { authorize: context.ProtectionAuth.authorizeProtection, appended, values };
}
test("anonymous analysis never downloads model parameters and requires login interaction", async () => {
  const calls = [];
  const env = environment(async url => { calls.push(String(url)); return new Response(JSON.stringify({ code: "LOGIN_REQUIRED" }), { status: 401 }); });
  void env.authorize("fixture", {}, {}, {});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert(calls[0].endsWith("/auth/resume"));
  assert(env.appended.some(node => node.tag === "button" && node.textContent === "登录并进入分析"));
});
test("parameter access requires current login and validates decrypted resource identity", async () => {
  const plain = new TextEncoder().encode(JSON.stringify({ schema: 1, vehicleId: "fixture" }));
  const sha = bytes => createHash("sha256").update(bytes).digest("hex");
  const key = new Uint8Array(32).fill(7), iv = new Uint8Array(12).fill(3), dataHash = sha(plain);
  const cryptoKey = await webcrypto.subtle.importKey("raw", key, { name: "AES-GCM" }, false, ["encrypt"]);
  const encrypted = new Uint8Array(await webcrypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(`wt-protection-v1:fixture:${dataHash}`) }, cryptoKey, gzipSync(plain)));
  const name = `native-params-fixture.${sha(encrypted).slice(0, 16)}.bin`;
  const resource = { name, sha256: sha(encrypted), size: encrypted.length, iv: Buffer.from(iv).toString("hex"), key: Buffer.from(key).toString("hex") };
  const calls = [];
  const env = environment(async (url, options) => {
    url = String(url); calls.push(url);
    if (url.endsWith("/auth/resume")) {
      assert.equal(options.credentials, "include");
      assert.equal(options.headers["X-WT-Device"], "fixture-device-ticket");
      return Response.json({ token: "fixture-account-token" });
    }
    if (url.endsWith("/gold-preview/session")) { assert.equal(options.headers.Authorization, "Bearer fixture-account-token"); return Response.json({ user: { id: "fixture-user" } }); }
    if (url.endsWith("/gold-preview/protection/access")) {
      assert.equal(options.headers.Authorization, "Bearer fixture-account-token");
      assert.equal(JSON.parse(options.body).entryKey, "1".repeat(64));
      return Response.json({ vehicleId: "fixture", geometrySha256: "geometry", plaintextSha256: dataHash, plaintextBytes: plain.length, compression: "gzip", resource, expiresAt: "2099-01-01T00:00:00Z" });
    }
    assert(url.endsWith("/" + name)); return new Response(encrypted);
  });
  const data = await env.authorize("fixture", {}, { pack: "pack", parameterResource: name, dataSha256: dataHash, dataBytes: plain.length }, { pack: { sha256: "geometry" }, [name]: resource });
  assert.equal(data.vehicleId, "fixture");
  assert.equal(calls.length, 4);
  assert.equal(env.values.get("wt-protection-access-v1:preview:fixture"), "1".repeat(64));
});
