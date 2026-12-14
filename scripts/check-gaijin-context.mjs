import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { parseHTML } from "linkedom";

process.env.NODE_ENV = "development";
const { createElement, act, StrictMode } = await import("react");
const { createRoot } = await import("react-dom/client");
const { outputFiles } = await build({
  entryPoints: ["src/GaijinContext.tsx"],
  bundle: true,
  write: false,
  format: "cjs",
  platform: "node",
  jsx: "automatic",
  external: ["react", "react/jsx-runtime"],
  plugins: [
    {
      name: "fixture-account",
      setup(builder) {
        const sources = {
          WorkbenchAccount:
            "export const useWorkbenchAccount=()=>globalThis.gaijinContextFixture.account",
          GaijinFeatureSwitches: "export const useGaijinFeatures=()=>({'gaijin-personal':true})",
          "gaijin-request":
            "export const gaijinRequest=(...args)=>globalThis.gaijinContextFixture.read(...args)",
          "gaijin-profile-cache":
            "export const readGaijinProfile=(...args)=>globalThis.gaijinContextFixture.restore(...args); export const saveGaijinProfile=(...args)=>globalThis.gaijinContextFixture.save(...args)",
        };
        builder.onResolve(
          {
            filter:
              /^\.\/(WorkbenchAccount|GaijinFeatureSwitches|gaijin-request|gaijin-profile-cache)$/,
          },
          ({ path }) => ({ path: path.slice(2), namespace: "fixture" }),
        );
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
          contents: sources[path],
        }));
      },
    },
  ],
});
const module = { exports: {} };
new Function("require", "module", "exports", outputFiles[0].text)(
  createRequire(import.meta.url),
  module,
  module.exports,
);
const { GaijinProvider, useGaijin } = module.exports;
const profile = (uid) => ({
  uid,
  fetchedAt: new Date().toISOString(),
  cacheExpiresAt: new Date(Date.now() + 3600000).toISOString(),
  owned: [uid + "-owned"],
  units: [{ id: uid + "-unit", progress: 45, status: 1 }],
  current: [],
});
async function scenario(exercise) {
  const { window, document } = parseHTML("<html><body><main></main></body></html>");
  Object.defineProperty(document, "hidden", { value: false });
  const previous = new Map();
  for (const [key, value] of Object.entries({ window, document, IS_REACT_ACT_ENVIRONMENT: true })) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  let current;
  function Probe() {
    current = useGaijin();
    return null;
  }
  const fixture = {
    account: { user: { id: "A" }, identityVersion: 1, initializing: false },
    read: async () => {},
    restore: () => null,
    save: () => {},
  };
  globalThis.gaijinContextFixture = fixture;
  const root = createRoot(document.querySelector("main"));
  const render = () =>
    act(async () =>
      root.render(
        createElement(StrictMode, null, createElement(GaijinProvider, null, createElement(Probe))),
      ),
    );
  try {
    await exercise({ fixture, current: () => current, render });
  } finally {
    await act(async () => root.unmount());
    delete globalThis.gaijinContextFixture;
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

test("strict lifecycle restores cached research without a new official read, and a failed force refresh retains it", async () => {
  await scenario(async ({ fixture, current, render }) => {
    const calls = [];
    fixture.read = async (path) => {
      calls.push(path);
      if (path.endsWith("status")) return { status: "connected", uid: "11" };
      if (path.endsWith("?cached=1")) return { uid: "11", profile: profile("11") };
      throw Error("official unavailable");
    };
    await render();
    assert.equal(current().profile.uid, "11");
    assert.equal(current().progressById.get("11-unit"), 45);
    assert(calls.every((path) => path.endsWith("status") || path.endsWith("?cached=1")));
    await act(async () => {
      await assert.rejects(current().ensureProfile(true), /official unavailable/);
    });
    assert.equal(current().profile.uid, "11");
    assert.match(current().error, /official unavailable/);
    assert.equal(calls.filter((path) => path === "account/gaijin/profile?refresh=1").length, 1);
  });
});

test("account switch ignores delayed former UID and disconnect fences pending profile writes", async () => {
  await scenario(async ({ fixture, current, render }) => {
    const writes = [];
    let delayed, finishOld;
    fixture.save = (...args) => writes.push(args);
    fixture.read = async (path) => {
      if (path.endsWith("status"))
        return { status: "connected", uid: fixture.account.user.id === "A" ? "11" : "22" };
      if (path.endsWith("?cached=1")) {
        if (fixture.account.user.id === "A")
          return new Promise((resolve) => {
            finishOld = resolve;
          });
        return { uid: "22", profile: profile("22") };
      }
      return new Promise((resolve) => {
        delayed = resolve;
      });
    };
    await render();
    fixture.account = { ...fixture.account, user: { id: "B" }, identityVersion: 2 };
    await render();
    assert.equal(current().profile.uid, "22");
    await act(async () => {
      finishOld({ uid: "11", profile: profile("11") });
    });
    assert.equal(current().profile.uid, "22");
    let flight;
    await act(async () => {
      flight = current().ensureProfile(true);
    });
    await act(async () => current().acceptStatus({ status: "disconnected" }));
    await act(async () => {
      delayed(profile("22"));
      await flight;
    });
    assert.equal(current().status.status, "disconnected");
    assert.equal(current().profile, null);
    assert.equal(writes.length, 2);
    assert.equal(writes[0][0], "B");
    assert.equal(writes[0][1].uid, "22");
    assert.deepEqual(writes[1], ["B", null]);
  });
});
