import { test } from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { createVaultKeys, seal, open } from "../../public/crypto.js";

import { createMobileScheduleHandler } from "../../server/mobile-auth.mjs";
import { createAccountClient, ORIGIN } from "../account-client.mjs";
import { createCryptoAdapter } from "../crypto-adapter.mjs";
import { createVaultSession } from "../vault-session.mjs";
test("native login, bearer verification, encrypted read/save and browser readback use the shared backend", async () => {
  const accountId = "synthetic-e2e-account",
    keys = await createVaultKeys(accountId),
    token = "synthetic_verified_access_token_123456";
  const task = {
    id: "synthetic-task",
    title: "Synthetic original",
    project: "content",
    owner: "human",
    date: "",
    time: "",
    notes: "",
    result: "",
    link: "",
    status: "planned",
    history: [],
  };
  const map = new Map([
    [
      "users/" + accountId + "/schedule",
      {
        etag: "v1",
        data: {
          format: "relay-e2ee-v1",
          keys: keys.record,
          envelope: await seal(
            { tasks: [task], reviews: {} },
            keys.record.publicKey,
            accountId,
            "schedule",
          ),
        },
      },
    ],
  ]);
  let version = 1;
  const store = {
    async getWithMetadata(k) {
      return map.get(k) ?? null;
    },
    async setJSON(k, data, options) {
      if (map.get(k)?.etag !== options.onlyIfMatch) return { modified: false };
      const etag = "v" + ++version;
      map.set(k, { data, etag });
      return { modified: true, etag };
    },
  };
  const identity = async (url, options) =>
    options.headers.Authorization === "Bearer " + token
      ? Response.json({ id: accountId })
      : new Response("{}", { status: 401 });
  const handler = createMobileScheduleHandler({
    identityOrigin: ORIGIN,
    fetcher: identity,
    getStore: () => store,
  });
  const client = createAccountClient({
    fetcher: async (url, options) => {
      if (url.endsWith("/token"))
        return Response.json({
          access_token: token,
          refresh_token: "synthetic-refresh-token",
          expires_in: 3600,
        });
      if (url.endsWith("/user")) return identity(url, options);
      const req = new Request(url, options);
      return handler(req);
    },
  });
  await client.login("synthetic@example.test", "synthetic-login");
  const model = createVaultSession({
    client,
    crypto: createCryptoAdapter(crypto, Buffer),
  });
  await model.unlock(keys.recovery);
  await model.saveTask({ ...task, title: "Synthetic native edit" });
  const saved = map.get("users/" + accountId + "/schedule");
  assert.equal(saved.etag, "v2");
  assert.ok(!JSON.stringify(saved).includes("Synthetic native edit"));
  assert.ok(!JSON.stringify(saved).includes(keys.recovery));
  assert.equal(
    (await open(saved.data.envelope, keys.privateKey, accountId, "schedule"))
      .tasks[0].title,
    "Synthetic native edit",
  );
  await assert.rejects(
    () =>
      client.save({
        accountId: "other-account",
        version: "v2",
        keys: keys.record,
        envelope: saved.data.envelope,
      }),
    (e) => e.status === 409,
  );
  assert.equal(map.get("users/" + accountId + "/schedule").etag, "v2");
});
