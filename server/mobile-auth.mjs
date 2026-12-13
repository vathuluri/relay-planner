// Native bearer tokens are verified by Identity, never decoded or trusted locally.
import { createScheduleHandler } from "./schedules.mjs";
export function createMobileUserVerifier({ identityOrigin, fetcher = fetch }) {
  const origin = new URL(identityOrigin);
  if (origin.protocol !== "https:")
    throw Error("HTTPS Identity origin required.");
  return async (request) => {
    const authorization = request.headers.get("authorization");
    if (
      !authorization ||
      !/^Bearer [A-Za-z0-9._~-]{20,8000}$/.test(authorization)
    )
      return null;
    try {
      const response = await fetcher(
        origin.origin + "/.netlify/identity/user",
        {
          headers: { Authorization: authorization },
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        },
      );
      if (!response.ok) return null;
      const user = await response.json();
      return typeof user?.id === "string" && user.id && user.id.length <= 200
        ? { id: user.id }
        : null;
    } catch {
      return null;
    }
  };
}
export function createMobileScheduleHandler({
  identityOrigin,
  fetcher = fetch,
  getStore,
}) {
  const verify = createMobileUserVerifier({ identityOrigin, fetcher });
  return async (request) => {
    const response = await createScheduleHandler({
      getUser: () => verify(request),
      getStore,
    })(request);
    if (request.method === "GET" && response.ok) {
      const data = await response.clone().json();
      // Native clients never receive the web client's legacy plaintext migration payload.
      if (!data.vault)
        return Response.json(
          { accountId: data.accountId, migrationRequired: true },
          { headers: response.headers },
        );
    }
    return response;
  };
}
