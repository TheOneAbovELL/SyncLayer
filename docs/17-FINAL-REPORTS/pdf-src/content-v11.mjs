// v1.1 chapters of the master guide. Facts follow the v1.1.0 source tree.
import { p, ul, ol, h2, h3, table, code, seq } from './content.mjs';

export const orientation = {
  title: 'Read this first: SyncLayer in ten minutes',
  html:
    p('You have never seen this project. Read these two pages and you will know what it is, how to run it and where everything lives.') +
    h2('What it is') +
    p('A collaborative workspace (like a small blend of a document editor and a project board) whose defining property is that **it keeps working when the network does not**, without silently losing anyone’s work.') +
    h2('Run it') +
    code('synclayer\n# or, from the project folder\n.\\START-SyncLayer.bat\n# app http://localhost:18080     captured email http://localhost:8025\npowershell -ExecutionPolicy Bypass -File scripts\\stack.ps1 stop') +
    p('Create an account, then press **Explore a sample workspace**.') +
    h2('The five ideas that explain the whole system') +
    ol([
      '**Documents are CRDTs.** Every edit has a unique identity, so copies merge in any order. No locking, no "your version or mine".',
      '**Tasks use versions and a three-way merge.** Online, a stale write is refused (409). Offline changes are queued and merged field by field on return.',
      '**The server decides everything about access.** Role table, project overlay, document rules; the same checks guard REST, sockets, search and files.',
      '**Slow or failing work happens later.** Email and reminders are database jobs run by a separate worker.',
      '**Nothing important is destroyed immediately.** Version history for documents, a 30-day trash, rotating sessions with reuse detection.',
    ]) +
    h2('Where things live') +
    table(['Folder', 'Contents'], [
      ['`apps/web`', 'React single-page app (what you see)'],
      ['`apps/api`', 'Node/Express server, WebSocket gateway, worker'],
      ['`packages/shared`', 'Roles, permissions and request schemas used by both'],
      ['`infrastructure/docker`', 'Dockerfiles, nginx and Caddy configuration'],
      ['`scripts`', 'Start, backup, restore, smoke test, benchmarks'],
      ['`docs`', 'Design records, security, testing, operations, this guide'],
    ]) +
    h2('Reading order') +
    p('New developer: this chapter, architecture, codebase tour, data model, then decisions. Interview preparation: case studies, then the interview chapter. Presenting: the live demonstration guide.'),
};

export const product = {
  title: 'Product thinking: why these features',
  html:
    p('**Positioning.** For small teams who plan and write together on unreliable connections, SyncLayer is a workspace that keeps working offline and never silently loses work. It does not try to out-feature larger products.') +
    table(['Who judges it', 'In', 'Needs to see'], [['A first-time user', '5 minutes', 'A populated workspace and no token copying'], ['A team lead', 'A trial week', 'Deletes can be undone; accounts can be secured'], ['A hiring engineer', 'A demo and questions', 'Hard problems solved properly, with trade-offs']]) +
    h2('Gaps found in 1.0 and what was done') +
    table(['Gap', 'Why it mattered', 'Delivered in 1.1'], [
      ['Tasks could not change offline', 'Broke the central claim', 'Offline queue with idempotent create and field merge'],
      ['Deletion was permanent', 'Fear of data loss', 'Trash, restore, undo, 30-day purge'],
      ['Tokens pasted from email', 'First-run friction', 'One-click links'],
      ['New accounts were empty', 'Value invisible', 'Sample workspace'],
      ['Docs and tasks unconnected', 'Two apps in one', 'Linking and "task from selection"'],
      ['Password only', 'Expected of team tools', 'Two-factor sign-in'],
      ['Worker reminders did not arrive live', 'Looked broken', 'Redis publish/subscribe bridge'],
      ['Labels, subtasks, bulk edit hidden', 'Half-finished impression', 'Full UI'],
      ['No planning view', 'Weak demos', 'Timeline'],
      ['Plain visuals', 'Judged in seconds', 'New design system, motion, command palette'],
      ['No HTTPS recipe', '"Only runs on my machine"', 'Production overlay with automatic TLS'],
    ]) +
    h2('Deliberately not built') +
    table(['Idea', 'Reason'], [['Team chat', 'Competes with tools teams already use; weak differentiation'], ['Billing, single sign-on', 'Need paid external accounts and real traffic'], ['GitHub, Slack, calendar integrations', 'Need third-party app registrations that could not be verified'], ['AI features', 'Need a paid key and would distract from the engineering'], ['Microservices', 'No evidence they are needed'], ['Anchored comments, suggestion mode', 'High risk of corrupting documents late in the project']]),
};

export const deepDive = {
  title: 'Version 1.1 engineering deep dive',
  html:
    h2('Offline tasks') +
    p('Documents already merged automatically. Tasks are ordinary records, so they need a different strategy: **queue the intent, then merge on replay**.') +
    `<figure>${seq(['Board', 'Local queue', 'API', 'Teammate'], [[0, 1, 'change + values seen'], [0, 0, 'optimistic update'], [3, 2, 'edits same task'], [0, 0, 'reload while offline'], [1, 0, 'cache restores board'], [1, 2, 'online: GET current'], [2, 1, 'their values'], [1, 1, 'three-way merge'], [1, 2, 'PATCH with version'], [1, 0, 'report conflicts']])}<figcaption>Offline task change and replay</figcaption></figure>` +
    p('For each changed field: base is what I saw, mine is what I set, theirs is the server now.') +
    table(['Situation', 'Result'], [['theirs equals mine', 'Skip (also makes a lost-response replay harmless)'], ['theirs equals base', 'Apply mine'], ['both changed differently', 'Keep theirs, tell the user'], ['card order (`position`)', 'Latest write wins: it is cosmetic']]) +
    code(`for (const [field, value] of Object.entries(mine)) {\n  if (sameValue(field, theirs[field], value)) continue;\n  if (field === 'position' || sameValue(field, theirs[field], base[field])) apply[field] = value;\n  else conflicts.push({ field, mine: value, theirs: theirs[field] });\n}`) +
    ul(['**Idempotent create:** the client generates `clientId`; a unique partial index makes a replay return the existing task, even when replays race.', '**Reading offline:** selected query results are saved to the device (throttled, and on page hide), tagged with the user id, and wiped at sign-out.', '**Failures:** unreachable or 5xx keeps the change; a 403 or 404 drops it and tells the user.', '**Alternatives rejected:** last-write-wins (silently overwrites), making tasks CRDTs (large change, and a status conflict needs a human anyway).']) +
    h2('Trash') +
    p('Deletion **moves** the record into a `trashes` collection inside a transaction, keeping the raw document. Comments, files and document history stay where they are, keyed by the same id.') +
    table(['Option', 'Verdict'], [['`deletedAt` flag on every record', 'Every existing and future query must remember to filter; one miss leaks deleted data'], ['**Move to a trash collection (chosen)**', 'No existing query changes; restore re-inserts the exact record'], ['Rely on backups', 'Not usable by a user']]) +
    ul(['Restore re-checks permission and project, drops references to things that vanished, and re-links dependents unless that would now form a cycle.', 'The worker purges after 30 days; each purge is claimed atomically so two workers cannot both do it.', 'Trade-off: attached files still count against the quota until purged.']) +
    h2('Two-factor sign-in') +
    ul(['TOTP (RFC 6238) implemented in about 80 lines and tested against the published vectors.', 'The code is requested only after the password is proven; wrong codes count toward the lockout.', 'A time step can be used once (conditional update), so an observed code cannot be replayed.', 'Secrets are encrypted at rest with AES-256-GCM; recovery codes are hashed and single use.', 'The QR code is drawn in the browser, so the secret is not sent to any third party.', 'Trade-off: rotating `JWT_REFRESH_SECRET` makes stored secrets unreadable; users would sign in with a recovery code.']) +
    h2('One-click email links') +
    p('Links look like `/invitations#token=…`. The part after `#` is never sent to a server, so tokens stay out of access logs and referrers. The pasted-token path still works.') +
    h2('Live events across processes') +
    p('Notifications are rows in MongoDB; sockets live in the API process; reminders are created by the worker. Events are now published to a Redis channel that the API subscribes to. If publishing fails they are delivered locally, and the notification is still stored either way.') +
    h2('Documents and tasks linked') +
    p('A task holds up to 20 document ids. Reading a task reveals only documents the caller may read; a document lists only tasks from visible projects. In the editor, select a sentence and create a linked task.') +
    h2('Design system and motion') +
    ul(['Colour, radius, shadow and easing are tokens, so light and dark are one switch.', 'One entrance curve everywhere; lists stagger by 40 ms with a cap; cards glide when reordered; dialogs and the task panel animate out as well as in.', 'The theme change grows as a circle from the button (View Transitions API), with a colour fade elsewhere.', 'All motion is disabled when the operating system asks for reduced motion.', 'The font is bundled with the app, so the strict content security policy needs no exception.']) +
    h2('HTTPS profile') +
    p('`docker-compose.prod.yml` puts Caddy in front: automatic certificates for a real domain, or a local certificate to rehearse. Only ports 80 and 443 are published; the proxy log redacts the socket token.'),
};

export const story = {
  title: 'How the project was built',
  html:
    table(['Stage', 'What was built', 'What it taught'], [
      ['0.1 Foundation', 'Auth, workspaces, projects, tasks, CRDT documents, offline editing, history', 'Real-time bugs appear only with two real clients'],
      ['0.2 Completion', 'Project permissions, milestones, reminders, outbox worker, SMTP, uploads, migrations, Docker stack, accessibility', 'Running in containers exposes problems unit tests never see'],
      ['0.3 Hardening', 'Dependency fixes, security headers, backups, S3 driver, cross-browser runs, UI motion', 'Headers and proxies must be checked from outside'],
      ['1.0 Freeze', 'Offline sign-out and revocation, documentation, demonstration guide', 'Failure paths deserve their own tests'],
      ['1.1 Product release', 'Offline tasks, trash, email links, two-factor, linking, timeline, command palette, new design, HTTPS', 'Features should follow a product argument, not a list'],
    ]) +
    h2('Working method') +
    ul(['Decide, record why (ADR), build, test through the real interface, and log every defect with its cause.', 'Prefer additive changes: new collections and fields, versioned migrations, existing tests kept.', 'Say what is not verified.']),
};

const study = (t, symptom, cause, fix, lesson) => h3(t) + table(['', ''], [['Symptom', symptom], ['Root cause', cause], ['Fix', fix], ['Lesson', lesson]], 'kv nohead');
export const cases = {
  title: 'Engineering case studies (the stories to tell)',
  html:
    p('Each of these happened in this project. They are the best material for interviews because they show diagnosis, not just construction.') +
    study('The first sync that never finished', 'A client stayed on "connecting" for a document nobody had open.', 'The server loaded the document before listening for messages, so the first handshake frame was dropped.', 'Queue frames until the room is ready.', 'Attach listeners before awaiting.') +
    study('Users signed out at random', 'Login bounced back to the login page.', 'Two refreshes with the same cookie looked like token theft and revoked the session family.', 'A 10-second leeway for a just-rotated token.', 'Security rules need a model of benign concurrency.') +
    study('Search returned 500', 'Searching tasks failed.', 'MongoDB cannot OR a text query with an unindexed regex.', 'Run both queries and merge by id.', 'Test against the real database, not assumptions.') +
    study('Quota overshoot', 'Parallel uploads exceeded the limit.', 'Read-then-write check.', 'One conditional update reserves space.', 'Make the database enforce invariants.') +
    study('No security headers at all', 'The app was served without any of the intended headers.', 'nginx discards server-level headers in any location that adds its own.', 'One header file included everywhere, plus a strict CSP and a smoke test.', 'Verify configuration from the outside.') +
    study('Offline sign-out did not sign out', 'A reload brought the session back.', 'The cookie is HttpOnly and the server could not be told.', 'Remember the pending sign-out, refuse to restore, revoke when reachable.', 'Offline paths need their own design.') +
    study('Reconnected but not revoked', 'The session stayed valid after reconnecting.', 'The browser "online" event fired before requests worked, and there was one attempt.', 'Retry while pending.', '"Online" is a hint, not a guarantee.') +
    study('Error pages after a restart', 'The web server returned HTML errors.', 'It cached the old container address.', 'Re-resolve through Docker DNS.', 'Service discovery is part of the design.') +
    study('Every page change refreshed the session', 'One browser engine signed users out when navigating.', 'An effect depended on a function whose identity changes per route.', 'Restore the session once per page load.', 'Check effect dependencies; test more than one browser.') +
    study('A menu you could not click', 'Sign out was unreachable on the document page.', 'A blur effect created a new stacking layer under the content.', 'Give the header its own layer.', 'Visual polish can break behaviour; keep browser tests.') +
    study('The queue that stuck forever (1.1)', 'Offline task changes were never sent after reconnecting.', 'An async function with nothing to await finished before its "running" marker was assigned, so the marker was never cleared.', 'Clear it in `.finally()` of the returned promise, with a unit test for that exact path.', 'Know when async code runs synchronously.') +
    study('A reload that lost offline work (1.1)', 'A task created offline vanished after a quick reload.', 'The cache was saved after a quiet period that constant activity kept postponing.', 'Throttle instead of debounce, and save on page hide.', 'Debounce is wrong for durability.') +
    study('Search quietly got slower (1.1)', 'A later run looked slower everywhere, but single runs on a busy laptop swung by a factor of two.', 'Running the old and new servers side by side, alternating seven rounds, showed that only search was really slower: it listed the whole trash on every request.', 'Check only the tasks of the comments that actually matched.', 'Do not trust one benchmark; compare alternately on the same machine, then fix what survives.') +
    study('Everyone sharing one rate limit (1.1)', 'Found in review while adding the HTTPS proxy, before it could happen.', 'With two proxies, the server took the proxy address as the client address.', 'Configurable number of trusted proxies.', 'Adding infrastructure changes security assumptions.'),
};

export const interviewExtra =
  h2('Version 1.1 questions') +
  table(['Question', 'Answer in short'], [
    ['Why not make tasks CRDTs too?', 'A status conflict is a business disagreement a person should see; a merge function that picks silently hides it. Field merge is smaller and explains itself.'],
    ['How do you avoid duplicate tasks after a lost response?', 'Client-generated idempotency key with a unique partial index; the replay returns the original.'],
    ['What if the same field was changed by both?', 'The server value stays; the user is told what theirs was and what was not applied.'],
    ['Why move deleted records instead of flagging them?', 'No existing query can forget a filter; restore is exact. The cost is a transaction and a second collection.'],
    ['How do you stop a TOTP code being replayed?', 'Store the last used time step and update conditionally.'],
    ['Why put tokens after # in links?', 'Fragments are not sent to servers, so they stay out of logs.'],
    ['How does a reminder from another process reach the browser?', 'Redis publish/subscribe to the API that holds the socket; the database row is the durable record.'],
    ['What breaks with two API instances?', 'Document rooms and rate limits are per process; events already cross processes.'],
  ]) +
  h2('Resume bullets (adjust to your own words and be ready to defend each)') +
  ul([
    'Built an offline-first collaborative workspace (React, Node.js, MongoDB, Redis, Yjs) with real-time co-editing, version history and restore.',
    'Designed offline task synchronization with idempotent writes and field-level three-way merge that surfaces conflicts instead of overwriting.',
    'Implemented multi-tenant authorization (role-based plus project-level) enforced across REST, WebSocket, search and file access.',
    'Secured accounts with rotating refresh tokens and reuse detection, TOTP two-factor sign-in and a strict content security policy.',
    'Containerized a six-service stack with health checks, background job processing with retry and dead-lettering, backups, and automated unit, API and browser tests.',
  ]) +
  h2('How to present it honestly') +
  ul(['Say what you built, what you used libraries for (Yjs does the CRDT mathematics) and which tools helped you.', 'Open the code for any claim: be able to walk through `lib/merge.ts`, `lib/offline.ts`, `collab/server.ts`, `modules/project-access.ts` and `core/worker.ts`.', 'Quote only measured numbers and say they are local.', 'State the limits before you are asked.']);

export const demoExtra =
  h2('I. Version 1.1 moments to add to any demo') +
  table(['Moment', 'Do this', 'Say this'], [
    ['Start full', 'New account, press "Explore a sample workspace"', 'Nobody evaluates an empty product'],
    ['Command palette', 'Ctrl+K, type "mobile", Enter', 'Everything is reachable without the mouse'],
    ['Offline tasks (most impressive)', 'Open the board. DevTools, Network, Offline. Add a task, move a card, reload. In the second browser change the priority of a task you also edit offline. Go online.', 'The change was queued with the values I saw; on return it merged field by field and told me the one real conflict'],
    ['Nothing is lost', 'Delete a task, press Undo; delete a document, restore it from Trash', 'Deletion moves data aside for 30 days'],
    ['Docs meet tasks', 'In Launch plan select a sentence, Tasks, "Task from selection"', 'Writing and doing are one product'],
    ['Timeline', 'Project, Timeline tab', 'Dates and dependencies at a glance'],
    ['Security', 'Profile, set up two-factor with your phone, sign out, sign in', 'Standard TOTP; the secret is encrypted at rest and a code cannot be reused'],
    ['Theme', 'Press the sun/moon button', 'Design tokens: one switch'],
  ]) +
  p('For the offline-task moment the browser DevTools offline switch is enough. The document offline demonstration still needs the console step in section E.');
