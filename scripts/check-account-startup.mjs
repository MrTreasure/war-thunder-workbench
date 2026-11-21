import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { build } from "esbuild";
import { parseHTML } from "linkedom";

process.env.NODE_ENV = "development";
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");

const { outputFiles } = await build({
  entryPoints: ["src/WorkbenchAccount.tsx"], bundle: true, write: false, format: "cjs", jsx: "automatic",
  external: ["react", "react/jsx-runtime"], define: { "import.meta.env.VITE_WT_GOLD_PREVIEW": '"1"' },
});
const bundle = { exports: {} };
new Function("require", "module", "exports", outputFiles[0].text)(createRequire(import.meta.url), bundle, bundle.exports);
const { WorkbenchAccountProvider, useWorkbenchAccount } = bundle.exports;
const user = { id: "test-user", displayName: "Account fixture" };
const base = "/wt-stats/v1/";

async function scenario({ known = false, responses = {}, exercise }) {
  const { window, document } = parseHTML("<html><body><main></main></body></html>");
  const ticket = new Map([["wt-stats-device-v1", "fixture-device"]]);
  if (known) ticket.set("wt-account-known-v1", "1");
  const storage = (items) => ({
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: (key) => items.delete(key),
  });
  const calls = [], popupNavigations = [];
  let popupState;
  const popup = { closed: false, location: { replace: (url) => popupNavigations.push(url) } };
  const location = new URL("https://render.mrtreasure.cc/war-thunder-trees/#/weakpoints");
  window.location = location;
  window.open = () => popup;
  Object.defineProperty(document, "visibilityState", { value: "visible" });
  const previous = new Map();
  for (const [name, value] of Object.entries({
    window, document, location, localStorage: storage(ticket), sessionStorage: storage(new Map()),
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url, options) => {
      const path = new URL(url).pathname.slice(base.length);
      calls.push([path, options.headers.Authorization, options.credentials]);
      if (!Object.hasOwn(responses, path)) throw Error(`Unexpected request: ${path}`);
      if (path === "auth/start") popupState = JSON.parse(options.body).state;
      const response = responses[path];
      return Response.json(response.body, { status: response.status ?? 200 });
    },
  })) {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  let current;
  function Probe() {
    current = useWorkbenchAccount();
    return null;
  }
  const root = createRoot(document.querySelector("main"));
  const render = (identityOnly) => act(async () => {
    root.render(createElement(WorkbenchAccountProvider, { identityOnly }, createElement(Probe)));
  });
  try {
    await render(true);
    const finishLogin = () => act(async () => {
      const event = new window.Event("message");
      Object.assign(event, { origin: "https://api.mrtreasure.cc", source: popup,
        data: { type: "wt-login-code", state: popupState, code: "fixture-code" } });
      window.dispatchEvent(event);
    });
    await exercise({ current: () => current, calls, popupNavigations, render, document, finishLogin });
  } finally {
    // Sign out through the fixture to reset the module's memory-only token for the next case.
    responses["auth/logout"] = { body: {} };
    await render(true);
    await act(async () => current.logout());
    await act(async () => root.unmount());
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}

test("anonymous weakpoint visit checks neither credits nor vehicle permission", async () => {
  await scenario({ exercise: ({ current, calls }) => {
    assert.equal(current().initializing, false);
    assert.equal(current().user, null);
    assert.deepEqual(calls, []);
  } });
});

test("returning user resumes once on weakpoints; the full session is loaded on other pages", async () => {
  await scenario({ known: true, responses: {
    "auth/resume": { body: { token: "test-bearer", user } },
    "gold-preview/session": { body: { user, credits: { remaining: 10 } } },
  }, exercise: async ({ current, calls, render, document }) => {
    assert.equal(current().initializing, false);
    assert.equal(current().user.id, user.id);
    assert.equal(current().session, null);
    await act(async () => document.dispatchEvent(new window.Event("visibilitychange")));
    assert.deepEqual(calls, [["auth/resume", undefined, "include"]]);
    await render(false);
    assert.equal(current().session.credits.remaining, 10);
    assert.deepEqual(calls[1], ["gold-preview/session", "Bearer test-bearer", "omit"]);
    assert.equal(calls.length, 2);
  } });
});

test("manual login opens the auth flow without waiting for a full session", async () => {
  const authorizeUrl = "https://api.mrtreasure.cc/wt-stats/v1/auth/authorize?ticket=fixture";
  await scenario({ responses: {
    "auth/start": { body: { authorizeUrl } },
    "auth/exchange": { body: { token: "test-bearer", user } },
  },
    exercise: async ({ current, calls, popupNavigations, finishLogin }) => {
      await act(async () => current().login());
      assert.deepEqual(calls, [["auth/start", undefined, "include"]]);
      assert.deepEqual(popupNavigations, [`${authorizeUrl}&lang=zh-CN`]);
      await finishLogin();
      assert.equal(current().user.id, user.id);
      assert.equal(current().session, null);
      assert.deepEqual(calls.map(call => call[0]), ["auth/start", "auth/exchange"]);
    },
  });
});
