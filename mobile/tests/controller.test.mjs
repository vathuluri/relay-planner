import { test } from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { createController } from "../controller.mjs";
import { createCryptoAdapter } from "../crypto-adapter.mjs";
import fixture from "../crypto-selftest-fixture.mjs";
const adapter = createCryptoAdapter(crypto, Buffer),
  manual = {
    id: "synthetic",
    title: "Synthetic task",
    date: "",
    time: "",
    notes: "",
    result: "",
    link: "",
    project: "content",
    owner: "human",
    status: "planned",
    history: [],
  };
function create({ prepareSecurity = async () => {}, read } = {}) {
  const data = {
    accountId: fixture.accountId,
    version: "v1",
    vault: {
      keys: fixture.keys,
      envelope: adapter.seal(
        { tasks: [manual], reviews: {} },
        fixture.keys,
        fixture.accountId,
        "schedule",
      ),
    },
    feed: [],
  };
  let logged = 0;
  const client = {
    login: async () => {
      logged++;
    },
    read: read ?? (async () => data),
    credentials: () => ({
      accountId: fixture.accountId,
      refreshToken: "synthetic-refresh",
    }),
    save: async () => ({ version: "v2" }),
    lock() {},
    revoke: async () => {},
  };
  const store = {
    cancelPending() {},
    forget: async () => {},
    remember: async () => {},
    restore: async () => null,
  };
  return {
    controller: createController({
      client,
      crypto: adapter,
      store,
      prepareSecurity,
    }),
    data,
    client,
    logged: () => logged,
  };
}
test("security preflight fails closed before any account request", async () => {
  const f = create({
    prepareSecurity: async () => {
      throw Error("unsupported native crypto");
    },
  });
  await f.controller.initialize();
  await f.controller.login("synthetic@example.test", "synthetic");
  assert.equal(f.logged(), 0);
  assert.equal(f.controller.state().ready, false);
});
test("native controller unlocks, mutates encrypted tasks and clears all task state on lock", async () => {
  const f = create(),
    c = f.controller;
  await c.initialize();
  await c.login("a@example.test", "synthetic");
  assert.equal(c.state().stage, "unlock");
  await c.unlock(fixture.password);
  assert.equal(c.state().stage, "open");
  assert.equal(c.state().snapshot.tasks.length, 1);
  assert.equal(
    await c.mutate("saveTask", {
      ...manual,
      id: undefined,
      title: "Synthetic new task",
    }),
    true,
  );
  assert.equal(c.state().snapshot.tasks.length, 2);
  c.lock();
  assert.equal(c.state().stage, "login");
  assert.deepEqual(c.state().snapshot.tasks, []);
  assert.equal(await c.mutate("complete", "synthetic"), false);
});
test("background lock wins over an in-flight unlock", async () => {
  let release;
  const f = create({
      read: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    }),
    c = f.controller;
  await c.initialize();
  await c.login("a@example.test", "synthetic");
  const pending = c.unlock(fixture.password);
  c.lock();
  release(f.data);
  await pending;
  assert.equal(c.state().stage, "login");
  assert.deepEqual(c.state().snapshot.tasks, []);
  assert.equal(c.state().busy, false);
});
test("revoked authorization locks an open vault and removes displayed tasks", async () => {
  const f = create(),
    c = f.controller;
  await c.initialize();
  await c.login("a@example.test", "synthetic");
  await c.unlock(fixture.password);
  f.client.read = async () => {
    throw Object.assign(Error("expired"), { status: 401 });
  };
  await c.refresh();
  assert.equal(c.state().stage, "login");
  assert.deepEqual(c.state().snapshot.tasks, []);
  assert.match(c.state().error, /Sign in again/);
});
test("forgetting a device also clears the open native session", async () => {
  const f = create(),
    c = f.controller;
  await c.initialize();
  await c.login("a@example.test", "synthetic");
  await c.unlock(fixture.password);
  assert.equal(await c.forget(), true);
  assert.equal(c.state().stage, "login");
  assert.deepEqual(c.state().snapshot.tasks, []);
});
