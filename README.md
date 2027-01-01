# Relay Planner

An open-source, calendar-first time tracker for teams working with people and agents.

Employees plan work, record what they actually did, and submit weekly timesheets for review. Managers review project hours and outcomes. Agent execution is tracked separately from employee labor so automated work is never presented as hours a person worked.

## Current implementation

Habits provides a weekly check-in grid, historical date navigation, daily/weekly/monthly cadence, dated notes and archive/restore. Its separate account-owned record is encrypted in the browser with the existing vault key and `habits` purpose binding. Task saves and older clients cannot erase it. Historical JSON import previews counts, preserves recorded dates/notes and false or unknown check-ins, deduplicates by source habit/date and keeps existing values on conflicts. No legacy API connection, personal habit definitions or history is bundled into the app.

Navigation provides Tasks and Calendar. The former Needs review queue, counter and approval controls have been removed; existing activity remains in Calendar. Legacy review statuses display as Recorded without rewriting stored receipts or marking work completed.

Account and security controls open from the sidebar. Settings → Import data keeps the one-time Todoist migration out of the task toolbar; the toolbar retains a compact encrypted-sync indicator and refresh action. These are navigation changes only.

**Scan QR** opens an on-device camera scanner in the web app. A locally served decoder reads only this Relay site's sign-in codes, then opens the existing approval flow. Camera frames are not saved or uploaded, and capture stops on close/backgrounding or after 90 seconds. See [scanner behavior and device-test limits](docs/qr-scanner.md).

Phone sign-in adds a five-minute QR request approved explicitly from an existing signed-in, unlocked phone. One consent signs in and sends an end-to-end encrypted unlock response to that requesting computer using the existing device-approval mechanism. The computer confirms the account and receives an HttpOnly session for at most one hour. Password login remains available; phone login tokens are never copied and the server never receives plaintext vault secrets. Device approvals must already be enabled. See [phone sign-in security and acceptance limits](docs/phone-sign-in.md).

The iPhone/Android implementation in [mobile/](mobile/README.md) uses native screens, native account access and a wire-compatible encrypted vault adapter. It has no WebView. Native signing, hardware security verification and device acceptance remain release gates; this is not yet a device-verified mobile release.

The Tasks view provides Inbox, Today (including overdue tasks), Upcoming, Agent queue and Completed lists. Quick capture supports a project, optional due date and owner; existing task details provide notes and links. Owners can complete or reopen their own tasks. Imported agent receipts remain separate. Agent queue is planning and handoff only: assigning a task does not dispatch an agent or give a reporting connection permission to read the schedule.

Tasks from a screenshot: choose **Tasks from screenshot**, or paste or drop an image anywhere outside a text field. Relay reads the text on your device and uses the layout to tell lists from running text. In a list (bullets, checkboxes or short separate lines), each item becomes a draft task. Checked-off items and larger headings start unchecked. In running text, such as an email or chat, only sentences that ask for something become tasks: "Please send…", "Can you book…", "We need to…", or a sentence starting with an action verb. A post or article with nothing to do gives a single "Read …'s post: …" draft, with the text in its notes. Feed and mail labels (likes, follow buttons, connection degrees, timestamps, greetings and sign-offs) are ignored. Due dates come from phrases like "tomorrow", "by Fri", "Jan 5" or "12/30". You choose which to create, fix the wording or dates, pick a project and optionally attach the screenshot (encrypted as below). Nothing is created until you confirm. Recognition uses Tesseract.js 7 (Apache-2.0), pinned and served from Relay's own `/ocr/` path: about 4 MB of engine plus 3 MB of English data, loaded only when you use it. The image is never uploaded to read it. The recognition worker is the only part allowed to run WebAssembly: it has its own policy (`script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'`), and the page keeps `script-src 'self'`. The worker is ended after each read and stores nothing. It works best on typed text, such as lists, emails, chats and tickets; handwriting and stylized text read poorly. Only English is included.

Relay's task writer then rewrites the recognized text as clean tasks: a small language model fine-tuned for this (SmolLM2-135M-Instruct, Apache-2.0, trained only on synthetic examples; see `training/`), quantized to 4 bits and run on your device with Transformers.js 4.3.2 (Apache-2.0) and the WebAssembly build of ONNX Runtime Web (MIT). The first use downloads about 121 MB once, from Relay's own `/model/` path, in pieces under 10 MB. Every piece and every file is checked against a SHA-256 manifest bundled into the worker before use and kept in this site's Cache Storage. The worker runs under the same worker-only policy as recognition (`connect-src 'self'`), its fetch is replaced so the library can read only those checked files, and nothing is loaded from a CDN or another site. The model's answer is untrusted: it must follow an exact format, stay within the title and task limits, and use words that appear in the screenshot. Tasks the model made up are dropped, due phrases count only when they are in the text, and dates are worked out by Relay's own date reading, not the model. When the model says a screenshot has nothing to do (app labels such as Wi-Fi or Battery 82%), Relay shows no tasks instead of listing those labels. If the model isn't available, fails, takes too long, or gives an answer that doesn't pass these checks, the rule-based reading above is used. Licenses for the model and runtime are in `model/NOTICE`. The worker is ended after each use. To rebuild it, see `scripts/build-task-writer.mjs`; to retrain, see `training/README.md`.

Tasks can carry up to six screenshots. In the task editor, choose an image, paste one with Ctrl+V or drop it on the Screenshots area. Images are scaled to at most 1920 pixels on the longest edge and re-encoded (WebP, or JPEG where WebP isn't available) before storage. In the account app, each screenshot is encrypted in the browser with the vault key, bound to its own ID, and stored as a separate blob through `/.netlify/functions/attachments`, outside the schedule envelope, so images don't count against its size limit. The task keeps only small references in the encrypted schedule. The demo keeps screenshots in this browser's localStorage. Image headers are checked before decoding, and images over 50 megapixels are refused. Encrypted screenshots are padded to 256 KB steps so stored sizes reveal little about each image, upload bodies are cut off at the size limit while streaming, and uploads that race past the per-account cap are rolled back. A removed screenshot is deleted once no saved task and no pending undo refers to it. Images left behind by an editor that never saved, for example after a closed tab, are removed a day later: on load, the app re-reads the latest saved schedule and deletes only stored screenshots that it doesn't reference and that are more than 24 hours old. The phone app doesn't show screenshots yet, but its edits keep them. Each account can store up to 300 screenshots.

Account tasks use the existing encrypted schedule save path and conflict handling, with no additional plaintext task cache. The synthetic demo continues to save locally. The sidebar toggle makes the workspace full width and remembers only this display preference.

Encrypted agent history no longer stops at 500 reports. Exact ciphertext retries retain their original IDs and deduplicate on the server. The calendar warns when refreshing fails, the receiver reports a retry backlog, or no report has arrived for over 24 hours. A quiet agent can also trigger the last warning; it is not proof of lost work. History still loads as a single encrypted feed; paginated storage and loading remain future work.


Week and Day views group work into 24 hourly blocks. Each card shows its planned time or recorded finish time in the receipt's timezone. Tasks without a time appear separately. Blocks expand for simultaneous reports; card height represents neither duration nor employee hours. The plus button in an hour preselects that date and time. Month and Agenda views remain available.

Compact cards show time and a single-line title in smaller hourly rows. Expanded cards also show owner and status. Select either above the grid; the browser remembers this display preference. Open a card in either mode for its full details.

Imported activity cards support private display-title edits. The owner can rename a card for later review; its original result, agent and execution timestamps remain unchanged. The display title is stored inside the encrypted schedule, separately from the append-only encrypted receipt.

Interactive browser-local calendar prototype: week/month views, phone agenda, task editing and rescheduling, unscheduled queue, human/agent assignments, activity history, undo and local saving. All sample content is synthetic.

Time entry, timers, timesheet submission, approvals and exports are **planned, not implemented**. The Netlify build adds personal account sign-in and cloud schedule storage; deployment verification is still pending. The original demo remains browser-local. Activity history records reported outcomes; it is not a timesheet approval workflow.

## Product workflow

1. Plan tasks in the calendar and assign a person or agent.
2. Record actual employee time with a timer or manual duration, project and work summary.
3. Review the weekly timesheet, resolve missing descriptions and submit.
4. A manager approves or returns it with feedback.
5. Export approved project hours and work summaries.

Planned schedules do not automatically become time entries. Agent runtime and employee time are separate measures. The product reports declared work; it does not monitor screens, keystrokes or employee activity.

## Development

Use Node.js 24 LTS.

```sh
npm ci
npm run dev   # http://localhost:3210
npm test
npm run build
```

The prototype uses HTML, CSS and browser modules. The planned shared application uses TypeScript, React/Next.js, PostgreSQL and an independent worker. Brand: Poppins, primary #2563eb, neutral surfaces and compact responsive layouts.

## Documentation

- [Product scope](docs/product.md)
- [Architecture](docs/architecture.md)
- [Roadmap](ROADMAP.md)
- [Desktop screenshot](docs/screenshots/desktop.jpg)
- [Phone screenshot](docs/screenshots/mobile.jpg)

Private hosted prototype: https://relay-planner-demo.beefymerit10.chatgpt.site

Four automated tests cover calendar dates, rescheduling and DOM interactions. Layout checked at 1440 × 1000 and 390 × 844. Drag gestures and native date controls still need manual verification. The screenshots show the calendar prototype before time tracking is added.

Keep customer records, employee timesheets, credentials and employer material out of this repository.

## Hosted accounts (Netlify build)

The account build now includes email signup/login/recovery, private per-account schedule storage, and conflict checks for multiple devices. `npm run build:netlify` builds it; `netlify.toml` supplies deployment settings. The original `npm run build` remains a synthetic local-storage demo. Netlify Identity must be enabled on the deployed project. See [deployment and verification](docs/netlify-deployment.md).

This first hosted slice manages personal schedules, not shared team permissions. Production account-flow validation is pending. Time entries, timers, timesheets and external agent execution remain planned.

Live account app: https://relay-planner.netlify.app/ — Netlify Identity enabled with required email confirmation. Ten automated checks pass and anonymous schedule requests are rejected. Live signed-in saving followed by a full browser reload is verified. Owner confirmed the same task appears on the phone after signing into the same account and refreshing. This is the account app; the earlier private Sites address remains the synthetic demo.

## Encrypted account storage

The Netlify account build encrypts schedules and agent receipts on the originating device before upload. Existing accounts must complete a recovery-file backup and explicit browser migration. Another device requires the private recovery key; email password recovery cannot decrypt data. Agent reporting uses a public encryption key and a separate append-only token. See [privacy and migration boundaries](docs/privacy-requirements.md) and [reporting setup](docs/activity-reporting.md). The public synthetic demo remains browser-local. Live migration status must be verified per account.

## Passkey unlock

The hosted build supports passkey-based schedule unlock with WebAuthn PRF-compatible browsers/password managers. Email/password sign-in remains in place. Choose **Set up passkey** during encryption setup, or **Account → Passkey settings** to add one using an existing recovery file. Save an independent recovery backup when possible. See [setup, compatibility and validation limits](docs/passkeys.md). No real provider compatibility is claimed until tested by the owner.

## Phone-compatible unlock

The primary account unlock uses a random vault password saved in your password manager, with no mobile WebAuthn PRF requirement. Existing passkey accounts can retrieve that same secret from the working PC through Account → Set up phone access. Existing encrypted data stays intact. See [phone setup and validation boundaries](docs/phone-access.md).

## Approve another device

A locked device can request access from an unlocked device on the same account. Compare the full code and approve explicitly; the temporary exchange transfers only encrypted key material. An existing account may need one initial working-passkey verification to enable approvals. Recovery and vault-password unlock remain available. See [protocol, limitations and validation status](docs/device-approval.md). Real phone approval must be verified by the owner; no independent security audit is claimed.
## Historical Todoist import

The signed-in web workspace offers Import Todoist for a locally prepared `relay-todoist-export-v1` JSON file. Parsing and merging happen in browser memory. Only the normal client-encrypted schedule envelope is uploaded; no Todoist token, new connection, analytics or plaintext task cache is introduced. The owner must sign in and unlock the existing vault. The account profile, activity logs, filters, goals and karma are excluded during local preparation.

Completion-ledger occurrences use source task ID plus normalized timestamp; a completed item snapshot does not create a second occurrence when its completion ledger is present. Pending recurring items remain pending; importing does not schedule recurrence, reminders or agent execution. Re-import preserves existing edits and skips known IDs. Source project names, labels, priority, parent IDs, due metadata and recorded completion timestamps remain inside the encrypted tasks; original project names appear in notes under Personal. Historical completion dates use the source export timezone (UTC when absent), without inferring time worked. Comment attachments are not downloaded.

The schedule-only encrypted-envelope cap is 4.5 million base64 characters, below the request transport limit. Reporting/device-transfer defaults remain 2 million. Capacity is checked before import with headroom. Normal optimistic concurrency remains in force; a failed save must be refreshed before retry. A fresh authenticated readback decrypts the saved schedule and verifies imported IDs before showing success. This is a one-time historical import, not ongoing Todoist sync.
## Append-only task requests

The existing encrypted append connection also accepts an explicitly requested task payload (`kind: task`, source run ID, createdAt, title, summary and optional dueDate). The receiver still stores only account-scoped encrypted append records; its credential gains no schedule read/edit/decrypt rights. The unlocked client maps task requests to stable, human-owned Planned tasks in Inbox or their supplied due date. Requests never dispatch agents or claim work completion. Owner changes are saved in the ordinary encrypted schedule and take precedence over the append record. Imported request deletion is disabled until an explicit tombstone workflow is implemented; owners can complete/reopen or edit them. Existing report receipts remain separate from Tasks.

### Login-free historical imports

Historical Todoist import can now use the installed append-only encrypted connection, without browser login or decryption access. A bounded sender validates the entire local plan, compresses batches of at most100 tasks, verifies compression round trips, encrypts each batch to the account's public key, and appends through the existing receiver. No receiver size limit or credential scope is expanded. Decompression is bounded to256KB/batch and foreign source IDs, agent assignment, invalid dates and malformed counts fail closed.

The unlocked web client expands these into human historical task records. Completed records remain Done and pending ones Planned; actual source completion timestamps, timezone-local completion dates, due metadata, notes and provenance are retained. Account profile data is excluded except its source timezone. Existing saved tasks and edits take precedence over incoming source IDs. Original batch records remain immutable and encrypted; imported task deletion is unavailable until a tombstone workflow is implemented. No agent dispatch, recurrence execution or independent verification of historical completion is implied.

The sender uses a private manifest plus stable source/batch IDs and existing ciphertext-only outbox. An interrupted run resumes the same packets; identical server receipts are reported as duplicates. The original ZIP and local prepared export remain outside this repository. This is not an ongoing Todoist connection. Native mobile archive expansion is a future compatibility requirement; the currently deployed web/phone client is supported.
