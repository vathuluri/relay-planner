# Relay mobile

An Expo / React Native iPhone and Android app connected to the existing Relay account at https://relay-planner.netlify.app/. This first version is a native shell containing the hosted account UI, not a rewrite of the calendar in native controls. Calendar, Tasks and Needs review use the same live account and encrypted schedule. Changes to the hosted UI also reach the app.

## Run and build

```sh
cd mobile
npm ci --ignore-scripts
npm test
npm start
```

Use a compatible Expo Go installation on a test phone for an initial native preview. `npm run android` needs a local Android SDK/JDK and emulator or device; `npm run ios` needs a Mac with Xcode. `npm run export:check` validates both platform JavaScript/Hermes bundles; it does not produce an installable APK or IPA.

`npx expo prebuild --no-install` generates the ignored native projects from app.json. After reviewing identifiers, icons and release settings, `eas build --platform android --profile preview` produces an internal APK and `eas build --platform ios --profile preview` can produce an internally distributed iOS build. EAS project/account configuration and iOS signing/device registration are not installed or configured by this project. No cloud build or store submission is automatic. Apple and Google signing, distribution, privacy and encryption-export declarations require owner review before release. Bundle identifiers are provisional until that review.

## Existing data and device setup

Sign into the same Relay account. The app is a separate browser storage context: Safari/Chrome login cookies and remembered decryption keys are not imported. Unlock using the account's existing supported vault-password or device-approval flow. Do not create another account or rotate keys to connect the app. Embedded-browser passkey support and device approval must be verified on real iOS and Android devices; browser support alone does not establish app support.

Use Browser for initial account setup, recovery-file exports and reporting-connection downloads. Those flows are not validated inside the mobile app. Existing-account sign-in, decrypt/read, encrypted save, desktop/phone refresh and conflict handling are required device acceptance checks before claiming production readiness.

## Privacy and boundaries

- The native shell loads only the exact Relay HTTPS origin. External HTTPS navigation requires confirmation; non-HTTPS schemes, file access and mixed content are rejected.
- There is no onMessage bridge, injected JavaScript, native task database, native decryption API, analytics SDK or copied reporting credential. The existing web application performs authentication, encryption, decryption and conditional saves.
- Session cookies and explicitly remembered nonextractable device keys remain in the app's WebView storage, under the existing account UI's rules. The shell disables third-party/shared cookies and WebView debugging. Network cache is disabled; this is not an offline app.
- A native cover hides the workspace when the app leaves the foreground. This is a visual privacy measure, not a cryptographic lock or a guarantee against operating-system snapshots, screenshots or a compromised device. It does not erase an unlocked key from memory.
- Android backup is disabled. No camera, microphone, location or external-storage permission is requested by the app configuration. Inspect generated manifests on each dependency upgrade.
- Trust in the hosted JavaScript and existing bearer-token/reporting limitations remain. This shell does not strengthen or replace the encryption protocol or prove native WebView key-storage security.

Tests use synthetic URLs and accounts only. Never embed connection files, keys, owner data or transcripts in app assets, build configuration, screenshots or logs.
