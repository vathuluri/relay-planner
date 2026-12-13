# Native release acceptance — pending

No item below is completed by a JavaScript/Hermes export or Node test. Use a synthetic account first; do not export owner keys into logs or fixtures.

| Gate | Status |
| --- | --- |
| Android release compile, merged permissions/backup/cleartext inspection | Not run: JDK/Android SDK absent |
| iOS native compile, entitlements and signing inspection | Not run: Mac/Xcode/signing unavailable |
| Browser-created account unlocks with actual native OpenSSL provider | Not run on device |
| Native create/edit/complete saved, then decrypted correctly on desktop and second phone | Not run on device |
| Primary/receipt tampering, wrong password and account mismatch rejected on device | Not run on device |
| Biometrics required to restore remembered vault; cancellation and changed enrollment fail closed | Not run on device |
| Keychain/Keystore remember/forget and refresh-token rotation across process restarts | Not run on device |
| Uninstall/reinstall, changed device passcode and backup/restore behavior | Not run on device |
| Background lock during unlock/save; no stale UI or draft reappearance | Not run on device |
| Screenshots, screen recording, app-switcher snapshots and open modals protected | Not run on device |
| Network loss, 401 and 409 preserve data and never silently retry mutations | Not run on device |
| Accessibility, keyboard, font scaling, timezones, DST and large-history responsiveness | Not run on device |
| Privacy disclosures, encryption-export answers, store-review synthetic account, identifiers/icons | Owner review pending |

A write interrupted by locking may already have reached the server. Reload and reconcile the next authenticated schedule before retrying; no automatic mutation retry or claimed exactly-once delivery.

No native device trust, Apple/Google developer-account connection, signing credential installation or paid cloud build has been performed. Web device keys, account passwords and encrypted production records were not changed.

Use a unique owner-controlled signing key for a distributed Android release. Generated development debug keystores are not production signing identities and must not be used to distribute a real-data release.
