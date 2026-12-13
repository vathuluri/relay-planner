import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import React from "react";
import { create, act } from "react-test-renderer";
import fixture from "../crypto-selftest-fixture.mjs";
const root = fileURLToPath(new URL("../", import.meta.url)),
  stub = fileURLToPath(new URL("./native-stubs.mjs", import.meta.url));
await mkdir(new URL("../artifacts/", import.meta.url), { recursive: true });
const bundle = fileURLToPath(
  new URL("../artifacts/native-ui-test.cjs", import.meta.url),
);
await build({
  stdin: {
    contents:
      "export {default as App} from './App.js';export {controls,fakeAccount} from './tests/native-stubs.mjs';",
    resolveDir: root,
  },
  outfile: bundle,
  bundle: true,
  platform: "node",
  format: "cjs",
  loader: { ".js": "jsx" },
  external: ["react"],
  plugins: [
    {
      name: "native-runtime-test-double",
      setup(build) {
        build.onResolve({ filter: /^\.\/native-runtime$/ }, () => ({
          path: stub,
        }));
      },
    },
  ],
  alias: {
    "react-native": stub,
    "react-native-safe-area-context": stub,
    "expo-status-bar": stub,
  },
});
const { App, controls, fakeAccount } = createRequire(import.meta.url)(bundle);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test("native forms read encrypted account, create encrypted tasks, render calendar/reviews, and clear on background", async () => {
  const originalFetch = globalThis.fetch,
    account = fakeAccount();
  globalThis.fetch = account.fetcher;
  let tree;
  try {
    await act(async () => {
      tree = create(React.createElement(App));
    });
    assert.equal(controls.securityPassed, true);
    const button = (label) =>
      tree.root
        .findAllByType("Pressable")
        .find(
          (p) =>
            p.props.accessibilityLabel === label ||
            p.findAllByType("Text").some((t) => t.props.children === label),
        );
    const field = (label) =>
      tree.root
        .findAllByType("TextInput")
        .find((t) => t.props.accessibilityLabel === label);
    const fill = async (label, value) =>
      act(() => field(label).props.onChangeText(value));
    const click = async (label) => {
      assert.ok(button(label), label);
      await act(async () => button(label).props.onPress());
    };
    assert.equal(field("Account password").props.secureTextEntry, true);
    await fill("Email", "synthetic@example.test");
    await fill("Account password", "synthetic-login");
    await click("Sign in");
    assert.equal(field("Vault password").props.secureTextEntry, true);
    await fill("Vault password", fixture.password);
    await click("Unlock");
    assert.ok(
      tree.root
        .findAllByType("Text")
        .some((t) => t.props.children === "Synthetic native task"),
    );
    assert.equal(tree.root.findAllByType("WebView").length, 0);
    await click("+ Add");
    await fill("Task title", "Synthetic new native task");
    await click("Save encrypted task");
    assert.equal(account.writes.length, 1);
    assert.ok(
      !JSON.stringify(account.writes).includes("Synthetic new native task"),
    );
    assert.ok(!JSON.stringify(account.writes).includes(fixture.password));
    await click("Calendar");
    assert.ok(
      tree.root
        .findAllByType("Text")
        .some((t) => [t.props.children].flat().join("") === "09:00"),
    );
    await click("Week");
    assert.ok(button("Day"));
    await click("Review 1");
    assert.ok(
      tree.root
        .findAllByType("Text")
        .some((t) => t.props.children === "Synthetic native report"),
    );
    await click("Approve");
    assert.equal(account.writes.length, 1);
    assert.equal(controls.alerts.at(-1)[0], "Approve this result?");
    await act(async () => controls.alerts.at(-1)[2][1].onPress());
    assert.equal(account.writes.length, 2);
    await act(() => controls.stateListener("background"));
    await act(() => controls.stateListener("active"));
    assert.ok(button("Sign in"));
    assert.ok(
      !tree.root
        .findAllByType("Text")
        .some((t) => t.props.children === "Synthetic native task"),
    );
    assert.equal(field("Account password").props.value, "");
    assert.equal(tree.root.findAllByType("Modal").length, 0);
  } finally {
    if (tree) await act(() => tree.unmount());
    globalThis.fetch = originalFetch;
  }
});
