# Relay native mobile app

React Native / Expo app with native sign-in, vault unlock, Tasks, hourly Day/Week Calendar, review queue, task details and security controls. No WebView, injected JavaScript or web-to-native data bridge. It targets the same Relay account and existing encrypted record format.

## Status

Implementation and automated tests are prepared on `feat/mobile-app`. This is not yet a signed, real-device-verified release. The new `mobile-schedules` backend function must be deployed before a device can connect. No account migration, key rotation or owner data access was performed while developing it.

## Run and build

```sh
cd mobile
npm ci --ignore-scripts
npm test
EXPO_NO_TELEMETRY=1 npm run export:check
npm run android
```

Native cryptography requires a custom native build; Expo Go is not supported. Android needs a JDK, Android SDK and emulator/device. iOS needs Xcode on a Mac or a configured EAS build with Apple signing. `npx expo prebuild --no-install` generates ignored native projects. `eas build --platform android --profile preview` requests an internal APK; the equivalent iOS build needs Apple credentials/device registration. No cloud build, account connection, store publication or legal declaration is automatic. Bundle identifiers remain provisional until owner review.

Platform Hermes bundle exports are code-bundling checks, not native compilation or installable APK/IPA artifacts. Generated Android manifests have been inspected; a merged release manifest must be inspected after a real Gradle build. Debug Metro networking has its standard development-only cleartext configuration; release application configuration prohibits cleartext.

The lockfile narrowly overrides Expo fingerprinting's minimatch dependency to 11.0.13 for current moderate advisories. Fingerprint generation and platform bundling are checked with that override. Remove it when Expo adopts a patched dependency; do not use npm audit's suggested downgrade to an older Expo SDK.

## Data and authentication

- Native email/password login calls the existing HTTPS Identity endpoints. The login password is not persisted by app code.
- Access tokens stay in memory. A dedicated native schedule endpoint verifies bearer tokens with Identity and delegates to the existing account-isolated, ciphertext-only, conditional-write schedule handler. It never trusts decoded JWT claims, cookie headers, or a caller-supplied account ID as authentication.
- Accounts awaiting legacy web migration receive only setup-required metadata from the native endpoint, never the web migration's plaintext task payload.
- Existing accounts unlock with their existing 64-character vault password. There is no alternate web unlock or plaintext migration fallback. Initial account setup, account recovery and device-approval/passkey management are not reimplemented here; the explicit help link opens the system browser. Native device pairing is future work, not silently emulated.
- On-device OpenSSL primitives from react-native-quick-crypto implement the existing RSA-OAEP-3072/SHA-256 + AES-256-GCM envelope, including exact account/purpose AAD and OAEP labels. The adapter decrypts wrapped PKCS8 only locally and does not send the vault password/private key to the server.
- A public, synthetic browser-generated fixture checks the actual native provider at startup. Account access stays disabled if required crypto or screen-privacy support fails. There is no software-JS crypto fallback. Reference-provider compatibility tests run under Node/OpenSSL; they do not establish physical-device correctness of the native library.
- Encrypted saves preserve keys and version conflicts. Agent receipts stay immutable; review/title overrides remain private. Invalid receipts are hidden with a warning while retained reviews survive. Invalid primary ciphertext fails closed. Legacy receipts in encrypted schedules are preserved. Record count has no new 500-item ceiling; existing envelope-size limits still apply.

## Protected device storage and locking

Remembering a device is explicit and requires configured biometrics. Only a biometric-gated vault secret bound to account/key ID is stored in device-only Keychain/Keystore-backed SecureStore. The refresh token is stored separately in device-only protected storage so it can rotate without repeated biometric prompts. No task text or account password is saved to AsyncStorage, SQLite, files or logs. Storage failures do not fall back to plaintext or weaker authentication. Forget serializes against pending writes and removes both protected records.

On iOS, Keychain entries can survive uninstall/reinstall. Use Forget remembered device before uninstalling; uninstall alone is not an erasure guarantee. Biometric-enrollment changes can invalidate the remembered vault. See [SecureStore platform persistence](https://docs.expo.dev/versions/latest/sdk/securestore/#data-persistence).

Backgrounding locks the controller, releases its key/session references, clears displayed tasks, passwords and drafts, and invalidates pending reads/writes. Returning does not automatically restore access. Revoked authorization locks the vault. Native screen-capture prevention and iOS app-switcher protection are required at startup; inactive modals are hidden as well. These protections need physical-device verification. JS strings and native allocator memory cannot be promised to be immediately zeroed; OS compromise/rooted devices are outside this protection boundary.

Android app backups and release cleartext traffic are disabled. Camera, microphone, location, gallery, external storage and overlay permissions are blocked. No reporting token, transcript collection, analytics SDK, automatic agent dispatch, arbitrary network origin or remote web code is introduced.

## Release gates

See [device acceptance](DEVICE-ACCEPTANCE.md). Synthetic account tests must verify the real native provider, Keychain/Keystore and biometrics before entering owner data. End-to-end tests use the real handler and browser/native format adapters, with synthetic identity/storage, not a live account. This work has not had an independent security audit.
