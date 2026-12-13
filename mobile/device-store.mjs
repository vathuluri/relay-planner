const TOKEN = "relay-native-session-v1",
  VAULT = "relay-native-vault-v1";
export function createDeviceStore(store) {
  let enabled = false,
    epoch = 0,
    queue = Promise.resolve();
  const options = {
    keychainService: "relay.native.v1",
    keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  };
  const vaultOptions = {
    ...options,
    keychainService: "relay.native.vault.v1",
    requireAuthentication: true,
    authenticationPrompt: "Unlock your Relay vault",
  };
  const serial = (work) => {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  };
  return {
    async remember(session, password, keyId) {
      if (!store.canUseBiometricAuthentication())
        throw Error("Set up device biometrics before remembering this vault.");
      password = password.trim().replaceAll("-", "");
      if (!/^[a-f0-9]{64}$/i.test(password))
        throw Error("Invalid vault password.");
      const ticket = ++epoch;
      enabled = false;
      await serial(async () => {
        if (ticket !== epoch) throw Error("Remember request cancelled.");
        try {
          await store.setItemAsync(
            VAULT,
            JSON.stringify({ accountId: session.accountId, keyId, password }),
            vaultOptions,
          );
          if (ticket !== epoch) throw Error("Remember request cancelled.");
          await store.setItemAsync(TOKEN, JSON.stringify(session), options);
          if (ticket !== epoch) throw Error("Remember request cancelled.");
          enabled = true;
        } catch (error) {
          await store.deleteItemAsync(TOKEN, options);
          await store.deleteItemAsync(VAULT, vaultOptions);
          throw error;
        }
      });
    },
    async restore() {
      const ticket = epoch,
        raw = await store.getItemAsync(TOKEN, options);
      if (!raw) return null;
      const secret = await store.getItemAsync(VAULT, vaultOptions);
      if (ticket !== epoch) throw Error("Restore cancelled.");
      if (!secret)
        throw Error("Remembered vault unavailable. Sign in and unlock again.");
      const session = JSON.parse(raw),
        vault = JSON.parse(secret);
      if (
        !session.accountId ||
        typeof session.refreshToken !== "string" ||
        vault.accountId !== session.accountId ||
        typeof vault.keyId !== "string" ||
        !/^[a-f0-9]{64}$/i.test(vault.password)
      )
        throw Error(
          "Remembered account is invalid. Forget it and sign in again.",
        );
      enabled = true;
      return { ...session, ...vault };
    },
    update(session) {
      const ticket = epoch;
      return serial(async () => {
        if (enabled && ticket === epoch)
          await store.setItemAsync(TOKEN, JSON.stringify(session), options);
      });
    },
    forget() {
      enabled = false;
      epoch++;
      return serial(async () => {
        await store.deleteItemAsync(TOKEN, options);
        await store.deleteItemAsync(VAULT, vaultOptions);
      });
    },
    cancelPending() {
      enabled = false;
      epoch++;
    },
  };
}
