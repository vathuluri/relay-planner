# Phone QR sign-in

Implemented alongside Netlify Identity password login. The QR browser uses a separate opaque session; it does not receive the phone's Identity access/refresh tokens. Existing accounts and vault formats are retained. QR account sign-in does not unlock the encrypted workspace: existing passkey/password/device approval still applies, and Remember this device remains opt-in.

## Flow and limits

The signed-out computer requests a five-minute QR code. The QR contains only the official Relay URL and a public request locator in its fragment. It contains no password, session secret or vault key. Locally bundled QRCode renders the image without an external image service. An already Identity-signed-in phone opens the request, compares the confirmation code, explicitly checks that it requested this login, then approves or rejects. The computer then names the approving account and requires Continue before a session is created; a copied QR cannot silently switch the computer into another account. Scanning alone does not approve. This version does not require or claim Face ID/Touch ID for account approval.

The initiating browser's proof is a Secure, HttpOnly, SameSite=Strict, __Host- cookie. Possession of the public QR locator/code alone cannot poll, redeem or cancel a request. Conditional blob writes make approval and redemption single-use. A consumed grant with an interrupted response is not replayed: start again. Cancellation also waits for a racing poll and revokes any session it issued.

An approved browser receives a separate Secure, HttpOnly, SameSite=Strict, __Host- session cookie, with a fixed one-hour lifetime and no refresh or persistent-login option. Only hashes of random browser/session secrets are stored. Neither secret is exposed to page JavaScript. QR session records contain the account identifier, version timestamp, expiry and revocation epoch; no task content or vault keys. They are authentication metadata, not an additional encrypted task store.

Every QR-authenticated account API request checks the session expiry, account revocation epoch and the current Identity account through the official server-side admin.getUser API. Account deletion, lost confirmation, an account updatedAt change or a provider lookup failure prevents access. Account updates may therefore require signing in again. Signing out on the approving Identity account revokes its QR sessions; signing out on a QR browser revokes that browser. Account > Sign out QR browsers explicitly revokes them without signing the phone out. Native Identity authorization takes precedence and does not depend on QR storage.

## Protections and operations

POST operations require same-origin JSON. Bodies are bounded while streaming. Public request details expose confirmation context only, never the approving account or bearer proof. Authentication responses are no-store. Start requests have an atomic per-platform-IP limit (the IP is hashed into a short-lived bucket); the function also declares platform rate limits. Request expiry is five minutes, browser session expiry one hour. A daily bounded cleanup removes expired authentication records; revocation epochs remain. Expired records cannot authorize access while awaiting cleanup. QR-session expiry reloads the account gate; a server 401 also closes a QR-authenticated workspace.

The service uses a separate relay-qr-auth blob store and existing platform Identity operator context; no new externally managed credential or provider account is configured. Missing operator access fails closed and leaves password login available. Vault cryptography, encrypted schedule/attachment formats and append-only reporting tokens are unchanged. The reporting connection is never used for interactive login.

## Validation

Server tests cover consent, missing/foreign browser proofs, duplicate cookies, expiry, cancellation, rejection, replay, concurrent approval/redemption, CSRF, request limits, account edits/deletion, logout, session expiry and fail-closed provider/storage errors. DOM tests cover explicit consent and cancel-versus-redemption ordering. A two-context HTTPS browser test renders a real QR and approves a synthetic Identity account, verifies the HttpOnly session and signs out. That test uses a synthetic Identity adapter, not a real account. Existing account/vault tests must also pass.

Actual Identity-backed phone approval and iPhone Safari remain manual acceptance checks. Automated tests do not establish absence of all security issues. Production verification must distinguish an anonymous HTTPS smoke test from real account/device acceptance.

References:
- https://docs.netlify.com/manage/security/secure-access-to-sites/identity/use-identity-in-functions/
- https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
- https://datatracker.ietf.org/doc/rfc10027/