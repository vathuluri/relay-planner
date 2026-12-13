export const ORIGIN = "https://relay-planner.netlify.app";
export function createAccountClient({
  fetcher = fetch,
  now = Date.now,
  onSession = async () => {},
} = {}) {
  let session = null,
    epoch = 0,
    refreshing = null;
  const sessionError = (message) =>
    Object.assign(Error(message), { lockSession: true });
  const assertCurrent = (ticket) => {
    if (ticket !== epoch) throw Error("Session locked.");
  };
  async function request(path, options = {}) {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetcher(ORIGIN + path, {
        ...options,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) {
        const error = Error(
          response.status === 409
            ? "Schedule changed on another device. Refresh before saving."
            : response.status === 401
              ? "Sign in again."
              : "Relay request failed. Please try again.",
        );
        error.status = response.status;
        throw error;
      }
      if (response.status === 204) return null;
      try {
        return await response.json();
      } catch {
        if (path === "/.netlify/identity/logout") return null;
        throw Error("Relay returned an unreadable response.");
      }
    } finally {
      clearTimeout(timer);
    }
  }
  async function grant(values, ticket) {
    const data = await request("/.netlify/identity/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: Object.entries(values)
        .map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v))
        .join("&"),
    });
    assertCurrent(ticket);
    if (
      typeof data?.access_token !== "string" ||
      typeof data?.refresh_token !== "string" ||
      !Number.isFinite(data?.expires_in) ||
      data.expires_in <= 0
    )
      throw sessionError("Invalid account session.");
    const user = await request("/.netlify/identity/user", {
      headers: { Authorization: "Bearer " + data.access_token },
    });
    assertCurrent(ticket);
    if (typeof user?.id !== "string" || !user.id)
      throw sessionError("Invalid account identity.");
    return {
      accountId: user.id,
      access: data.access_token,
      refresh: data.refresh_token,
      expiresAt: now() + data.expires_in * 1000,
    };
  }
  async function token() {
    if (!session) throw Error("Sign in again.");
    const ticket = epoch;
    if (session.expiresAt - now() > 60000) return session.access;
    if (!refreshing) {
      const old = session;
      const promise = grant(
        { grant_type: "refresh_token", refresh_token: old.refresh },
        ticket,
      ).then(async (next) => {
        assertCurrent(ticket);
        if (next.accountId !== old.accountId) {
          session = null;
          throw sessionError("Account changed. Sign in again.");
        }
        await onSession({
          accountId: next.accountId,
          refreshToken: next.refresh,
        });
        assertCurrent(ticket);
        session = next;
        return next.access;
      });
      refreshing = promise;
      promise
        .finally(() => {
          if (refreshing === promise) refreshing = null;
        })
        .catch(() => {});
    }
    return refreshing;
  }
  async function schedule(method, body) {
    const ticket = epoch,
      access = await token();
    assertCurrent(ticket);
    const result = await request("/.netlify/functions/mobile-schedules", {
      method,
      headers: {
        Authorization: "Bearer " + access,
        Origin: ORIGIN,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    assertCurrent(ticket);
    if (method === "GET" && result.accountId !== session?.accountId)
      throw sessionError("Account changed. Sign in again.");
    return result;
  }
  return {
    async login(email, password) {
      const ticket = ++epoch;
      session = null;
      const next = await grant(
        { grant_type: "password", username: email.trim(), password },
        ticket,
      );
      assertCurrent(ticket);
      session = next;
      return next.accountId;
    },
    async resume(refreshToken, expectedAccount) {
      const ticket = ++epoch;
      session = null;
      const next = await grant(
        { grant_type: "refresh_token", refresh_token: refreshToken },
        ticket,
      );
      assertCurrent(ticket);
      if (next.accountId !== expectedAccount)
        throw sessionError("Remembered account changed.");
      session = next;
      return next.accountId;
    },
    read: () => schedule("GET"),
    save: (body) => schedule("PUT", body),
    credentials() {
      if (!session) throw Error("Sign in again.");
      return { accountId: session.accountId, refreshToken: session.refresh };
    },
    lock() {
      epoch++;
      session = null;
      refreshing = null;
    },
    async revoke() {
      const access = session?.access;
      this.lock();
      if (access)
        await request("/.netlify/identity/logout", {
          method: "POST",
          headers: { Authorization: "Bearer " + access },
        });
    },
  };
}
