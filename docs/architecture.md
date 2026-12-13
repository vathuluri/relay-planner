# Architecture outline

## Current account and mobile implementation

The implemented web account app is a static client plus authenticated Netlify Functions and encrypted Netlify Blobs records, described in `privacy-requirements.md`. The PostgreSQL/worker design below remains future work. `mobile/` provides native React Native screens, an OpenSSL-based compatible vault adapter, native Identity login and explicit Keychain/Keystore-backed device remembering. The native bearer endpoint verifies Identity before delegating to the same schedule handler; conditional versions, account isolation and encrypted-only writes are preserved. It does not add WebView, remote web code, a plaintext task cache or agent dispatch. See mobile/README.md and DEVICE-ACCEPTANCE.md for hardware verification and release gates. No signed/device-verified release has been produced.

## Components

React/Next.js serves the calendar, task editor and review queue. PostgreSQL stores workspace-owned plans, occurrences, execution attempts and events. A worker materializes recurring occurrences and detects expired leases. External runners execute work; an MCP adapter calls the same application service as the UI and API.

Authentication and tenant authorization must be implemented before private customer data or external agent access is enabled. The prototype is an interactive synthetic workspace whose edits are local to each browser; it has no shared backend or execution permissions.

## Records

- Workspace: timezone, members and workspace policy.
- Project: grouping and calendar color.
- Actor: human member or workspace-scoped agent connection.
- Plan: reusable instructions, acceptance criteria, owner, schedule and review policy.
- Occurrence: one scheduled instance, including the local recurrence identity.
- Execution attempt: claim token, lease expiry, actual timestamps, result and recovery status.
- Activity event: append-only actor, action, timestamp and relevant record IDs.

An occurrence may have several execution attempts, but at most one current unexpired claim. Enforce this with a transaction and conditional update. Validate the claim token on heartbeat and agent-owned state changes.

## Initial API operations

Suggested paths, subject to implementation:

| Operation | Route |
| --- | --- |
| List calendar occurrences | GET /api/v1/occurrences |
| Create a plan | POST /api/v1/plans |
| Reschedule an occurrence | PATCH /api/v1/occurrences/:id |
| Claim assigned work | POST /api/v1/occurrences/:id/claims |
| Renew an execution lease | POST /api/v1/attempts/:id/heartbeat |
| Report progress or results | POST /api/v1/attempts/:id/events |
| Request human review | POST /api/v1/attempts/:id/review-request |
| Record a review decision | POST /api/v1/occurrences/:id/reviews |

Mutations accept an idempotency key scoped to actor and workspace. Reusing a key with a different payload returns a conflict. Workspace access is derived from authenticated membership, not trusted from request fields. Agent tokens are revocable, narrowly scoped and stored as hashes.

## Recovery and side effects

A heartbeat expiry marks an attempt uncertain. Pause dispatch for that occurrence until the prior result is reconciled or an authorized owner chooses recovery. A claim lock alone cannot guarantee exactly-once behavior in GitHub or another external service. Record external operation identifiers and require idempotent handlers or human confirmation before repeating those operations.

## Scheduling

Materialize occurrences with a unique plan-and-recurrence identity to prevent duplicate scheduling after worker restarts. Specify daylight-saving handling before enabling recurring schedules. Changing future occurrences must preserve completed work and recorded review decisions.

## Validation milestones

Test tenant isolation, concurrent claims, lease-token fencing, idempotency conflicts, recurrence across daylight-saving changes, review authorization and interrupted side-effect recovery. Use fake runners and synthetic artifacts without paid APIs.

## Employee time tracking (planned)

Add TimeEntry (workspace, employee, local work date, project, optional task, integer duration minutes, summary and revision), TimerSession (employee, server start/stop instants and recovery state), Timesheet (employee, workspace timezone, week identity and status), TimesheetVersion (immutable submitted entry snapshot and totals), and ReviewDecision (reviewer, version, decision, reason and timestamp).

Time entries are distinct from execution attempts. Agent runtime cannot populate employee labor. Each employee has at most one running timer, enforced transactionally. An interrupted timer requires explicit reconciliation before its duration enters a timesheet. Use server instants for shared timers and preserve the employee-selected work date.

Submit and review operations run in transactions with expected revisions and idempotency keys. Submission snapshots entries; server-side permissions prevent changes to submitted/approved versions and prohibit self-approval. Reopening creates an audited revision without overwriting previously approved records. Managers require explicit workspace/team scope. Exports use approved snapshots and protect CSV cells against spreadsheet formula injection.

These records and controls are design requirements, not functionality present in the current browser-local prototype.
