import { createVaultSession } from "./vault-session.mjs";
export function createController({ client, crypto, store, prepareSecurity }) {
  let epoch = 0,
    model = null,
    running = false,
    state = {
      ready: false,
      stage: "login",
      busy: false,
      error: "",
      lockVersion: 0,
      snapshot: { tasks: [], issues: 0 },
    };
  const listeners = new Set(),
    emit = (patch) => {
      state = { ...state, ...patch };
      for (const fn of listeners) fn(state);
    };
  async function run(action, failure) {
    if (running || !state.ready) return;
    running = true;
    const ticket = epoch;
    emit({ busy: true, error: "" });
    try {
      await action(() => ticket === epoch);
      return ticket === epoch;
    } catch (e) {
      if (ticket === epoch && (e.status === 401 || e.lockSession)) {
        const message =
          state.stage === "login" && !e.lockSession && failure
            ? failure
            : "Session expired or account changed. Sign in again.";
        controller.lock();
        emit({ error: message });
        return false;
      }
      const validation = [
        "Use a valid date: YYYY-MM-DD.",
        "Use a valid time: HH:MM.",
        "A task needs a title.",
        "Use an HTTPS link.",
        "Invalid task field.",
        "Set up your encrypted Relay account on the website first.",
      ];
      if (ticket === epoch)
        emit({
          error:
            e.status === 409
              ? "Schedule changed on another device. Refresh before saving."
              : e.uncertainWrite
                ? "Save could not be confirmed. Close the editor and refresh before trying again."
                : validation.includes(e.message)
                  ? e.message
                  : (failure ??
                    "Request failed. Your last confirmed data is unchanged."),
        });
      return false;
    } finally {
      if (ticket === epoch) {
        running = false;
        emit({ busy: false });
      }
    }
  }
  const controller = {
    state: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async initialize() {
      try {
        await prepareSecurity();
        emit({ ready: true, error: "" });
      } catch {
        emit({
          error:
            "Native security checks failed. Account access is disabled in this build.",
        });
      }
    },
    login(email, password) {
      return run(async (current) => {
        store.cancelPending();
        await client.login(email, password);
        if (current()) emit({ stage: "unlock" });
      }, "Could not sign in. Check your email, password and connection.");
    },
    unlock(password, remember = false) {
      return run(async (current) => {
        const next = createVaultSession({ client, crypto });
        model = next;
        const snapshot = await next.unlock(password);
        if (!current()) {
          next.lock();
          return;
        }
        let error = "";
        if (remember) {
          try {
            await store.remember(
              client.credentials(),
              password,
              snapshot.keyId,
            );
          } catch {
            error =
              "Unlocked for this session. Remembering the device failed; no unprotected fallback was used.";
          }
        }
        if (current()) emit({ stage: "open", snapshot, error });
        else next.lock();
      }, "Could not unlock. Check your existing vault password and connection. No keys were changed.");
    },
    restore() {
      return run(async (current) => {
        const saved = await store.restore();
        if (!saved) throw Error("No remembered account.");
        if (!current()) return;
        await client.resume(saved.refreshToken, saved.accountId);
        if (!current()) return;
        await store.update(client.credentials());
        if (!current()) return;
        const next = createVaultSession({ client, crypto });
        model = next;
        const snapshot = await next.unlock(saved.password);
        if (!current()) {
          next.lock();
          return;
        }
        if (snapshot.keyId !== saved.keyId) {
          next.lock();
          throw Error("Vault changed.");
        }
        emit({ stage: "open", snapshot });
      }, "Could not restore this device. Sign in and unlock again, or forget the remembered account.");
    },
    refresh() {
      return run(async (current) => {
        if (!model) throw Error("Unlock first.");
        const snapshot = await model.refresh();
        if (current()) emit({ snapshot });
      });
    },
    mutate(method, ...args) {
      return run(async (current) => {
        if (!model) throw Error("Unlock first.");
        if (!["saveTask", "complete", "review"].includes(method))
          throw Error("Unknown action.");
        const snapshot = await model[method](...args);
        if (current()) emit({ snapshot });
      });
    },
    dismiss() {
      emit({ error: "" });
    },
    async forget() {
      controller.lock();
      try {
        await store.forget();
        return true;
      } catch {
        emit({
          error:
            "Locked locally. Device removal could not be confirmed. Try again.",
        });
        return false;
      }
    },
    lock() {
      epoch++;
      running = false;
      store.cancelPending();
      model?.lock();
      model = null;
      client.lock();
      emit({
        stage: "login",
        busy: false,
        error: "",
        lockVersion: state.lockVersion + 1,
        snapshot: { tasks: [], issues: 0 },
      });
    },
    async signOut() {
      const revoke = client.revoke();
      controller.lock();
      try {
        await Promise.all([revoke, store.forget()]);
      } catch {
        emit({
          error:
            "Locked locally. Remote sign-out or device removal could not be confirmed. Retry Forget device.",
        });
      }
    },
  };
  return controller;
}
