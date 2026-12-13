import { test } from "node:test";
import assert from "node:assert/strict";
import * as nodeCrypto from "node:crypto";
import { createVaultKeys, seal, open } from "../../public/crypto.js";
import { createCryptoAdapter } from "../crypto-adapter.mjs";
import { verifyCryptoProvider } from "../crypto-selftest.mjs";
import { createVaultSession } from "../vault-session.mjs";
const accountId = "synthetic-native-account",
  keys = await createVaultKeys(accountId),
  adapter = createCryptoAdapter(nodeCrypto, Buffer);
const task = {
  id: "manual",
  title: "Synthetic private task",
  project: "content",
  owner: "human",
  status: "planned",
  date: "2026-12-12",
  time: "09:30",
  notes: "Synthetic private notes",
  result: "",
  link: "",
  history: [],
};
test("native adapter and browser exchange existing RSA-OAEP/AES-GCM envelopes in both directions", async () => {
  const key = adapter.unlock(keys.record, keys.recovery, accountId),
    value = { tasks: [task] };
  const browserEnvelope = await seal(
    value,
    keys.record.publicKey,
    accountId,
    "schedule",
  );
  assert.deepEqual(
    adapter.open(browserEnvelope, key, accountId, "schedule"),
    value,
  );
  const nativeEnvelope = adapter.seal(
    value,
    keys.record,
    accountId,
    "schedule",
  );
  assert.deepEqual(
    await open(nativeEnvelope, keys.privateKey, accountId, "schedule"),
    value,
  );
  assert.ok(!JSON.stringify(nativeEnvelope).includes(task.title));
  assert.ok(!JSON.stringify(nativeEnvelope).includes(task.notes));
  const second = adapter.seal(value, keys.record, accountId, "schedule");
  assert.notEqual(second.iv, nativeEnvelope.iv);
  assert.notEqual(second.wrappedKey, nativeEnvelope.wrappedKey);
  assert.throws(() =>
    adapter.open(nativeEnvelope, key, "different-account", "schedule"),
  );
  assert.throws(() =>
    adapter.open(nativeEnvelope, key, accountId, "different-purpose"),
  );
  assert.throws(() => adapter.unlock(keys.record, "0".repeat(64), accountId));
  assert.throws(() =>
    adapter.unlock(keys.record, keys.recovery, "different-account"),
  );
  const bad = Buffer.from(nativeEnvelope.ciphertext, "base64");
  bad[0] ^= 1;
  assert.throws(() =>
    adapter.open(
      { ...nativeEnvelope, ciphertext: bad.toString("base64") },
      key,
      accountId,
      "schedule",
    ),
  );
  assert.throws(() =>
    adapter.unlock(
      { ...keys.record, keyId: "changed" },
      keys.recovery,
      accountId,
    ),
  );
  assert.equal(verifyCryptoProvider(adapter), true);
});
async function fixture({ corruptPrimary = false } = {}) {
  const receipt = {
    ...task,
    id: "activity-synthetic",
    title: "Synthetic reported work",
    status: "review",
    activity: { completedAt: "2026-12-12T10:00:00Z", timeZone: "UTC" },
    result: "Synthetic reported outcome",
  };
  const reviews = {
    "activity-corrupt": {
      status: "done",
      history: [],
      title: "Retained private title",
    },
  };
  const data = {
    accountId,
    version: "v1",
    vault: {
      keys: keys.record,
      envelope: await seal(
        { tasks: [task], reviews },
        keys.record.publicKey,
        accountId,
        "schedule",
      ),
    },
    feed: [
      {
        id: receipt.id,
        keyId: keys.record.keyId,
        envelope: await seal(
          receipt,
          keys.record.publicKey,
          accountId,
          receipt.id,
        ),
      },
      {
        id: "activity-corrupt",
        keyId: keys.record.keyId,
        envelope: { format: "bad" },
      },
    ],
  };
  if (corruptPrimary)
    data.vault.envelope.ciphertext = "A".repeat(
      data.vault.envelope.ciphertext.length,
    );
  let saved = null,
    fail = false;
  const client = {
    read: async () => structuredClone(data),
    save: async (body) => {
      if (fail) throw Object.assign(Error("conflict"), { status: 409 });
      saved = body;
      return { version: "v2" };
    },
  };
  return {
    data,
    receipt,
    client,
    model: createVaultSession({ client, crypto: adapter }),
    saved: () => saved,
    fail: () => {
      fail = true;
    },
  };
}
test("native saves encrypt tasks, preserve source receipts and retain hidden receipt reviews", async () => {
  const f = await fixture(),
    initial = await f.model.unlock(keys.recovery);
  assert.equal(initial.tasks.length, 2);
  assert.equal(initial.issues, 1);
  await f.model.saveTask({
    ...task,
    id: undefined,
    title: "Synthetic new task",
  });
  const request = f.saved();
  assert.equal(request.version, "v1");
  assert.deepEqual(request.keys, keys.record);
  assert.ok(!JSON.stringify(request).includes("Synthetic new task"));
  assert.ok(!JSON.stringify(request).includes(keys.recovery));
  const saved = await open(
    request.envelope,
    keys.privateKey,
    accountId,
    "schedule",
  );
  assert.equal(saved.tasks.length, 2);
  assert.ok(saved.reviews["activity-corrupt"]);
  assert.ok(saved.tasks.every((t) => !t.activity));
  await assert.rejects(() =>
    f.model.saveTask({ ...f.receipt, title: "Must not change receipt" }),
  );
  await assert.rejects(() => f.model.complete(f.receipt.id));
  const reviewed = await f.model.review(f.receipt.id, true);
  const receipt = reviewed.tasks.find((t) => t.id === f.receipt.id);
  assert.equal(receipt.status, "done");
  assert.equal(receipt.result, f.receipt.result);
  assert.equal(receipt.activity.completedAt, f.receipt.activity.completedAt);
});
test("conflicts retain confirmed data; malformed dates and primary ciphertext fail closed", async () => {
  const f = await fixture();
  await f.model.unlock(keys.recovery);
  const before = f.model.snapshot();
  f.fail();
  await assert.rejects(
    () => f.model.complete(task.id),
    (e) => e.status === 409,
  );
  assert.deepEqual(f.model.snapshot(), before);
  await assert.rejects(() => f.model.saveTask({ ...task, date: "2026-02-30" }));
  const bad = await fixture({ corruptPrimary: true });
  await assert.rejects(() => bad.model.unlock(keys.recovery));
  assert.equal(bad.saved(), null);
});
test("locking cancels an in-flight read without exposing a completed snapshot", async () => {
  const f = await fixture();
  let release;
  f.client.read = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const pending = f.model.unlock(keys.recovery);
  f.model.lock();
  release(f.data);
  await assert.rejects(() => pending, /locked/);
  assert.throws(() => f.model.snapshot(), /locked/);
});
test("legacy encrypted schedule reports and colliding corrupt feed IDs survive a native save", async () => {
  const f = await fixture();
  const legacy = {
    ...task,
    id: "activity-legacy",
    title: "Synthetic legacy report",
    status: "review",
    activity: { completedAt: "2026-11-12T10:00:00Z", timeZone: "UTC" },
    result: "Original legacy outcome",
  };
  f.data.vault.envelope = await seal(
    { tasks: [task, legacy], reviews: {} },
    keys.record.publicKey,
    accountId,
    "schedule",
  );
  f.data.feed.push({
    id: legacy.id,
    keyId: keys.record.keyId,
    envelope: { format: "bad" },
  });
  const initial = await f.model.unlock(keys.recovery);
  assert.ok(initial.tasks.some((t) => t.id === legacy.id));
  await f.model.review(legacy.id, true);
  const saved = await open(
    f.saved().envelope,
    keys.privateKey,
    accountId,
    "schedule",
  );
  const retained = saved.tasks.find((t) => t.id === legacy.id);
  assert.ok(retained);
  assert.equal(retained.result, legacy.result);
  assert.deepEqual(retained.activity, legacy.activity);
  assert.equal(retained.status, "done");
});
test("native reading and saving does not introduce a 500-record cap", async () => {
  const f = await fixture(),
    many = Array.from({ length: 501 }, (_, i) => ({
      ...task,
      id: "synthetic-" + i,
    }));
  f.data.vault.envelope = await seal(
    { tasks: many, reviews: {} },
    keys.record.publicKey,
    accountId,
    "schedule",
  );
  const loaded = await f.model.unlock(keys.recovery);
  assert.equal(loaded.tasks.filter((t) => !t.activity).length, 501);
  await f.model.complete("synthetic-0");
  const saved = await open(
    f.saved().envelope,
    keys.privateKey,
    accountId,
    "schedule",
  );
  assert.equal(saved.tasks.length, 501);
  assert.equal(saved.tasks[0].status, "done");
});
test("a late save response cannot unlock or repopulate a locked native session", async () => {
  const f = await fixture();
  await f.model.unlock(keys.recovery);
  let release;
  f.client.save = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const pending = f.model.complete(task.id);
  f.model.lock();
  release({ version: "v2" });
  await assert.rejects(() => pending, /locked/);
  assert.throws(() => f.model.snapshot(), /locked/);
});
test("unchanged versions refresh health without repeatedly decrypting history", async () => {
  const f = await fixture();
  let decryptions = 0;
  const crypto = {
      ...adapter,
      open(...args) {
        decryptions++;
        return adapter.open(...args);
      },
    },
    model = createVaultSession({ client: f.client, crypto });
  await model.unlock(keys.recovery);
  const before = decryptions;
  f.data.reporting = { retrying: true };
  const refreshed = await model.refresh();
  assert.equal(decryptions, before);
  assert.equal(refreshed.reporting.retrying, true);
  f.data.feedVersion = "changed";
  await model.refresh();
  assert.ok(decryptions > before);
});
test("an unconfirmed write blocks another mutation until an authenticated refresh", async () => {
  const f = await fixture();
  await f.model.unlock(keys.recovery);
  let calls = 0;
  f.client.save = async () => {
    calls++;
    throw Error("synthetic network failure");
  };
  await assert.rejects(
    () => f.model.complete(task.id),
    (e) => e.uncertainWrite,
  );
  await assert.rejects(
    () => f.model.complete(task.id),
    (e) => e.uncertainWrite,
  );
  assert.equal(calls, 1);
  await f.model.refresh();
  f.client.save = async () => {
    calls++;
    return { version: "v2" };
  };
  await f.model.complete(task.id);
  assert.equal(calls, 2);
});
test("legacy HTTP links remain readable and preserved without enabling new HTTP links", async () => {
  const f = await fixture(),
    legacy = { ...task, link: "http://localhost:3210/" };
  f.data.vault.envelope = await seal(
    { tasks: [legacy], reviews: {} },
    keys.record.publicKey,
    accountId,
    "schedule",
  );
  await f.model.unlock(keys.recovery);
  await f.model.complete(task.id);
  const saved = await open(
    f.saved().envelope,
    keys.privateKey,
    accountId,
    "schedule",
  );
  assert.equal(saved.tasks[0].link, legacy.link);
  await assert.rejects(
    () =>
      f.model.saveTask({
        ...task,
        id: undefined,
        link: "http://new.example.test",
      }),
    /HTTPS/,
  );
});
