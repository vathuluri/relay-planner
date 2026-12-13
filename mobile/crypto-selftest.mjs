import fixture from "./crypto-selftest-fixture.mjs";
export function verifyCryptoProvider(adapter) {
  const key = adapter.unlock(fixture.keys, fixture.password, fixture.accountId);
  if (
    JSON.stringify(
      adapter.open(fixture.envelope, key, fixture.accountId, "schedule"),
    ) !== JSON.stringify(fixture.value)
  )
    throw Error("Crypto compatibility check failed.");
  const envelope = adapter.seal(
    fixture.value,
    fixture.keys,
    fixture.accountId,
    "schedule",
  );
  if (
    JSON.stringify(
      adapter.open(envelope, key, fixture.accountId, "schedule"),
    ) !== JSON.stringify(fixture.value)
  )
    throw Error("Crypto compatibility check failed.");
  let rejected = false;
  try {
    adapter.open(envelope, key, "different-account", "schedule");
  } catch {
    rejected = true;
  }
  if (!rejected) throw Error("Account binding check failed.");
  const changed = {
    ...envelope,
    ciphertext:
      (envelope.ciphertext[0] === "A" ? "B" : "A") +
      envelope.ciphertext.slice(1),
  };
  rejected = false;
  try {
    adapter.open(changed, key, fixture.accountId, "schedule");
  } catch {
    rejected = true;
  }
  if (!rejected) throw Error("Ciphertext authentication check failed.");
  return true;
}
