import { test } from "node:test";
import assert from "node:assert/strict";
import * as nodeCrypto from "node:crypto";
import { createVaultKeys, seal, open } from "../../public/crypto.js";
import { createCryptoAdapter } from "../crypto-adapter.mjs";
import { createVaultSession } from "../vault-session.mjs";

const accountId = "synthetic-native-account",
  keys = await createVaultKeys(accountId),
  adapter = createCryptoAdapter(nodeCrypto, Buffer);
const screenshots = [
  {
    id: "0b7c1f8e-4d2a-4c1b-9e7f-3a5d6c8b9e01",
    name: "Synthetic screenshot",
    type: "image/webp",
    width: 1280,
    height: 720,
    bytes: 1200,
    addedAt: "2026-12-26T12:00:00.000Z",
  },
];
const task = {
  id: "manual",
  title: "Synthetic task with a screenshot",
  project: "content",
  owner: "human",
  status: "planned",
  date: "2026-12-26",
  time: "",
  notes: "",
  result: "",
  link: "",
  history: [],
  screenshots,
};

// The phone app doesn't show screenshots yet. Its saves must still keep them.
test("a phone edit and completion keep the task's screenshot references", async () => {
  let saved = null;
  const data = {
    accountId,
    version: "v1",
    vault: {
      keys: keys.record,
      envelope: await seal(
        { tasks: [task], reviews: {} },
        keys.record.publicKey,
        accountId,
        "schedule",
      ),
    },
    feed: [],
  };
  const model = createVaultSession({
    client: {
      read: async () => structuredClone(data),
      save: async (body) => {
        saved = body;
        return { version: "v2" };
      },
    },
    crypto: adapter,
  });
  await model.unlock(keys.recovery);
  // The same fields the phone's task editor sends.
  await model.saveTask({
    id: task.id,
    title: "Edited on the phone",
    notes: "",
    date: task.date,
    time: "",
    owner: task.owner,
    project: task.project,
    link: "",
  });
  let stored = await open(saved.envelope, keys.privateKey, accountId, "schedule");
  assert.equal(stored.tasks[0].title, "Edited on the phone");
  assert.deepEqual(stored.tasks[0].screenshots, screenshots);
  await model.complete(task.id);
  stored = await open(saved.envelope, keys.privateKey, accountId, "schedule");
  assert.equal(stored.tasks[0].status, "done");
  assert.deepEqual(stored.tasks[0].screenshots, screenshots);
});
