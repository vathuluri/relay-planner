import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createMobileUserVerifier,
  createMobileScheduleHandler,
} from "../server/mobile-auth.mjs";
import { createScheduleHandler } from "../server/schedules.mjs";
const origin = "https://relay-planner.netlify.app",
  token = "synthetic_token_1234567890";
const req = (authorization, body) =>
  new Request(origin + "/.netlify/functions/mobile-schedules", {
    method: body ? "PUT" : "GET",
    headers: {
      ...(authorization ? { authorization } : {}),
      Origin: origin,
      "Content-Type": "application/json",
      Cookie: "nf_jwt=untrusted-cookie",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
test("mobile identity is remotely verified; cookies and claims alone cannot authorize", async () => {
  let calls = 0;
  const verify = createMobileUserVerifier({
    identityOrigin: origin,
    fetcher: async (url, options) => {
      calls++;
      assert.equal(url, origin + "/.netlify/identity/user");
      assert.equal(options.headers.Authorization, "Bearer " + token);
      assert.equal(options.redirect, "error");
      return Response.json({ id: "alice", app_metadata: { role: "admin" } });
    },
  });
  assert.equal(await verify(req()), null);
  assert.equal(await verify(req("Bearer bad token")), null);
  assert.equal(calls, 0);
  assert.deepEqual(await verify(req("Bearer " + token)), { id: "alice" });
  assert.equal(calls, 1);
  for (const fetcher of [
    async () => new Response("", { status: 401 }),
    async () => Response.json({ email: "no-id" }),
    async () => {
      throw Error("Identity down");
    },
  ])
    assert.equal(
      await createMobileUserVerifier({ identityOrigin: origin, fetcher })(
        req("Bearer " + token),
      ),
      null,
    );
  assert.throws(() =>
    createMobileUserVerifier({ identityOrigin: "http://unsafe.test" }),
  );
});
test("native migration response never exposes legacy plaintext tasks", async () => {
  const store = {
    async getWithMetadata(key) {
      return key === "users/alice/schedule"
        ? {
            etag: "legacy",
            data: { tasks: [{ title: "Synthetic legacy plaintext" }] },
          }
        : null;
    },
  };
  const handler = createMobileScheduleHandler({
    identityOrigin: origin,
    fetcher: async () => Response.json({ id: "alice" }),
    getStore: () => store,
  });
  const response = await handler(req("Bearer " + token)),
    data = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(data, { accountId: "alice", migrationRequired: true });
  assert.ok(!JSON.stringify(data).includes("Synthetic legacy plaintext"));
});
test("native bearer wrapper retains shared account isolation and ciphertext-only writes", async () => {
  let accesses = 0;
  const data = new Map(),
    store = {
      async getWithMetadata(key) {
        accesses++;
        return data.get(key) ?? null;
      },
    };
  const verify = createMobileUserVerifier({
    identityOrigin: origin,
    fetcher: async () => Response.json({ id: "alice" }),
  });
  const handler = (request) =>
    createScheduleHandler({
      getUser: () => verify(request),
      getStore: () => store,
    })(request);
  assert.equal((await handler(req())).status, 401);
  assert.equal(accesses, 0);
  assert.equal(
    (
      await handler(
        req("Bearer " + token, { accountId: "bob", version: null, tasks: [] }),
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await handler(
        req("Bearer " + token, {
          accountId: "alice",
          version: null,
          tasks: [],
        }),
      )
    ).status,
    400,
  );
  data.set("users/bob/schedule", {
    etag: "private",
    data: { tasks: [{ title: "other account" }] },
  });
  const result = await (await handler(req("Bearer " + token))).json();
  assert.equal(result.accountId, "alice");
  assert.deepEqual(result.tasks, []);
  assert.ok(!JSON.stringify(result).includes("other account"));
});
