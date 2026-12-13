import { test } from "node:test";
import assert from "node:assert/strict";
import { createAccountClient, ORIGIN } from "../account-client.mjs";
import { createDeviceStore } from "../device-store.mjs";
function authFixture() {
  let time = 0,
    account = "alice",
    refresh = 0;
  const calls = [],
    persisted = [];
  const client = createAccountClient({
    now: () => time,
    onSession: async (value) => persisted.push(value),
    fetcher: async (url, options) => {
      calls.push({ url, options });
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      if (url.endsWith("/token")) {
        if (options.body.includes("refresh_token")) refresh++;
        return Response.json({
          access_token: "synthetic-access-" + refresh,
          refresh_token: "synthetic-refresh-" + refresh,
          expires_in: 120,
        });
      }
      if (url.endsWith("/user")) return Response.json({ id: account });
      if (url.endsWith("/logout")) return new Response(null, { status: 204 });
      return Response.json({ accountId: account, vault: {}, version: "v1" });
    },
  });
  return {
    client,
    calls,
    persisted,
    setTime: (v) => {
      time = v;
    },
    setAccount: (v) => {
      account = v;
    },
    refreshes: () => refresh,
  };
}
test("native auth uses fixed HTTPS endpoints, verifies Identity and never sends login secrets to schedules", async () => {
  const f = authFixture();
  assert.equal(
    await f.client.login("alice@example.test", "synthetic-login-password"),
    "alice",
  );
  await f.client.read();
  assert.ok(f.calls.every((c) => c.url.startsWith(ORIGIN + "/")));
  const call = f.calls.at(-1);
  assert.equal(call.options.headers.Authorization, "Bearer synthetic-access-0");
  assert.equal(call.options.headers.Origin, ORIGIN);
  assert.ok(!JSON.stringify(call).includes("synthetic-login-password"));
  assert.deepEqual(f.client.credentials(), {
    accountId: "alice",
    refreshToken: "synthetic-refresh-0",
  });
  await f.client.revoke();
  await assert.rejects(() => f.client.read());
});
test("refresh is single-flight, rotates persisted token, and refuses an account switch", async () => {
  const f = authFixture();
  await f.client.login("a@example.test", "synthetic");
  f.setTime(70000);
  await Promise.all([f.client.read(), f.client.read()]);
  assert.equal(f.refreshes(), 1);
  assert.deepEqual(f.persisted, [
    { accountId: "alice", refreshToken: "synthetic-refresh-1" },
  ]);
  f.setTime(140000);
  f.setAccount("bob");
  await assert.rejects(() => f.client.read(), /Account changed/);
  assert.equal(f.persisted.length, 1);
  assert.throws(() => f.client.credentials());
});
test("lock prevents a delayed login or refresh from restoring credentials", async () => {
  let release;
  const client = createAccountClient({
    fetcher: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  });
  const pending = client.login("a@example.test", "synthetic");
  client.lock();
  release(
    Response.json({
      access_token: "synthetic",
      refresh_token: "synthetic",
      expires_in: 3600,
    }),
  );
  await assert.rejects(() => pending, /locked/);
  assert.throws(() => client.credentials());
});
test("native mutations are not retried after a stale-version response", async () => {
  const f = authFixture();
  await f.client.login("a@example.test", "synthetic");
  let writes = 0;
  const client = createAccountClient({
    fetcher: async (url) =>
      url.endsWith("/token")
        ? Response.json({
            access_token: "synthetic",
            refresh_token: "synthetic",
            expires_in: 3600,
          })
        : url.endsWith("/user")
          ? Response.json({ id: "alice" })
          : (writes++, new Response("{}", { status: 409 })),
  });
  await client.login("a@example.test", "synthetic");
  await assert.rejects(
    () => client.save({ envelope: { ciphertext: "synthetic" } }),
    (e) => e.status === 409,
  );
  assert.equal(writes, 1);
});
test("an HTML unauthorized response remains an authentication failure", async () => {
  const client = createAccountClient({
    fetcher: async () =>
      new Response("<html>Unauthorized</html>", { status: 401 }),
  });
  await assert.rejects(
    () => client.login("synthetic@example.test", "synthetic"),
    (e) => e.status === 401,
  );
});
function secureFixture() {
  const values = new Map(),
    calls = [];
  let biometrics = true,
    fail = false;
  const store = {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: "device-only",
    canUseBiometricAuthentication: () => biometrics,
    async getItemAsync(k, options) {
      calls.push({ method: "get", key: k, options });
      return values.get(k) ?? null;
    },
    async setItemAsync(k, value, options) {
      calls.push({ method: "set", key: k, options });
      if (fail && k.includes("session")) throw Error("Secure storage failure");
      values.set(k, value);
    },
    async deleteItemAsync(k) {
      values.delete(k);
    },
  };
  return {
    values,
    calls,
    store,
    adapter: createDeviceStore(store),
    noBiometrics: () => {
      biometrics = false;
    },
    fail: () => {
      fail = true;
    },
  };
}
test("remembered vault is biometric gated and device-only; password is separate from refresh token", async () => {
  const f = secureFixture(),
    password = "a".repeat(64);
  await f.adapter.remember(
    { accountId: "alice", refreshToken: "synthetic-refresh" },
    password,
    "synthetic-key",
  );
  const vault = f.calls.find(
      (c) => c.method === "set" && c.key.includes("vault"),
    ),
    token = f.calls.find(
      (c) => c.method === "set" && c.key.includes("session"),
    );
  assert.equal(vault.options.requireAuthentication, true);
  assert.equal(vault.options.keychainAccessible, "device-only");
  assert.equal(token.options.keychainAccessible, "device-only");
  assert.ok(!f.values.get(token.key).includes(password));
  const restored = await f.adapter.restore();
  assert.equal(restored.accountId, "alice");
  assert.equal(restored.password, password);
  await f.adapter.update({
    accountId: "alice",
    refreshToken: "rotated-synthetic",
  });
  assert.ok(
    [...f.values.values()].some((s) => s.includes("rotated-synthetic")),
  );
  await f.adapter.forget();
  assert.equal(f.values.size, 0);
  await f.adapter.update({
    accountId: "alice",
    refreshToken: "must-not-return",
  });
  assert.equal(f.values.size, 0);
});
test("unavailable biometrics and partial storage failures have no plaintext fallback", async () => {
  const f = secureFixture();
  f.noBiometrics();
  await assert.rejects(() =>
    f.adapter.remember(
      { accountId: "alice", refreshToken: "synthetic" },
      "a".repeat(64),
      "key",
    ),
  );
  assert.equal(f.values.size, 0);
  const g = secureFixture();
  g.fail();
  await assert.rejects(() =>
    g.adapter.remember(
      { accountId: "alice", refreshToken: "synthetic" },
      "a".repeat(64),
      "key",
    ),
  );
  assert.equal(g.values.size, 0);
});
test("forget waits for an in-flight protected write, then removes both records", async () => {
  const f = secureFixture();
  let release;
  const original = f.store.setItemAsync;
  f.store.setItemAsync = async (k, v, o) => {
    if (k.includes("vault"))
      await new Promise((resolve) => {
        release = resolve;
      });
    return original(k, v, o);
  };
  const remember = f.adapter.remember(
    { accountId: "alice", refreshToken: "synthetic" },
    "a".repeat(64),
    "key",
  );
  const rejected = assert.rejects(() => remember);
  await new Promise((r) => setImmediate(r));
  const forgotten = f.adapter.forget();
  release();
  await rejected;
  await forgotten;
  assert.equal(f.values.size, 0);
});
