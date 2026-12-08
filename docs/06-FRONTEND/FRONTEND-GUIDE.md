# Frontend guide (apps/web)

React 18 + TypeScript + Vite, React Router 7 (declarative mode), TanStack Query (server state), Zustand (auth + toasts only), React Hook Form + Zod (auth forms), Tailwind with CSS-variable tokens, TipTap + Yjs. Dev server proxies `/api`, `/collab`, `/events` to `localhost:4000`.

| Path | Purpose |
|---|---|
| `src/main.tsx` | router, protected/guest routes, lazy-loaded document pages, error boundary, SW registration (prod) |
| `src/lib/api.ts` | fetch wrapper: bearer token in memory, single-flight refresh on 401, network-vs-auth failure distinction |
| `src/lib/store.ts` | auth store (boot/login/register/logout, offline identity cache), toast store, theme |
| `src/lib/hooks.ts` | workspace/members queries, `useOnline`, `useEvents` (presence + notification socket with exponential backoff) |
| `src/lib/collab.ts` | **offline-first collaboration session** (Y.Doc, IndexedDB, y-websocket, sync-state machine) |
| `src/components/ui.tsx` | Button, Modal (focus trap, Esc), Confirm, Field (label-wrapped), Menu, Toaster, Skeleton, Badge, Avatar, Empty/Error states |
| `src/components/Shell.tsx` | responsive shell: sidebar → drawer on mobile, workspace switcher, search, bell with unread count, theme toggle, presence |
| `src/pages/auth.tsx` | login/register/forgot/reset (+ `safeNext`) |
| `src/pages/onboarding.tsx` | onboarding wizard, workspace selector, invitations |
| `src/pages/work.tsx` | dashboard, projects, project page (board/list/calendar/overview), task drawer (comments, mentions, dependencies, 409 handling) |
| `src/pages/docs.tsx` | document list, editor (toolbar, presence avatars, sync badge, share dialog), version history |
| `src/pages/misc.tsx` | landing, 404, error boundary, members, activity, notifications, search, workspace settings, profile & security |

State rules: server data lives in TanStack Query; optimistic updates only for board moves (with rollback); no business data in Zustand.

## Design system (tokens in `src/styles.css`, mapped in `tailwind.config.js`)
* Colour tokens (CSS variables, light/dark): `bg, surface, subtle, border, fg, muted, accent, accent-fg, danger, success, warn`. One indigo accent; neutrals elsewhere; semantic colours only for state.
* Typography: system/Inter stack, 14 px base, headings 18-28 px (no oversized display text).
* Radius: 8 px default, 12 px for cards. Shadows: `card` (hairline) and `pop` (menus/dialogs) only. Borders: 1 px token colour.
* Interaction: `:focus-visible` 2 px accent ring everywhere; disabled opacity .5; hover states on every interactive row; `prefers-reduced-motion` disables animation globally.
* Motion system (final iteration). Every animation is a Tailwind keyframe in `tailwind.config.js`, and `prefers-reduced-motion` turns them all off in `styles.css`:
  * `fade`: 180 ms on route changes (the outlet is keyed by pathname) and on page content, with staggered delays on dashboard tiles and landing cards.
  * `pop`: dialogs and menus. Dialog backdrops fade in (`backdrop`) and blur.
  * `drawer`: the mobile navigation slides in over 220 ms with an ease-out curve.
  * `toast`: toasts rise and settle. They have icons and a dismiss button, at most four stack, and error toasts stay 6 s.
  * `progress`: an indeterminate top bar shown after 250 ms of any in-flight query or mutation, so fast requests never flicker.
  * Buttons press to 97 %. Clickable cards (`.card-hover`) lift by 1 px with a shadow.
  * Theme changes cross-fade colours for 250 ms (the `html.theme-anim` class, applied only for that one switch). Dark mode is applied before first paint by `/theme-init.js`, so there is no flash.
  * Skeleton shimmer for lists, sync-badge colour transitions, a pulsing "pending" icon, and remote cursors animate their position.
* Navigation affordances:
  * A header breadcrumb (workspace / section).
  * `Ctrl/Cmd+K` and `/` focus search, with a visible `kbd` hint.
  * Skip-to-content link.
  * Escape closes menus, dialogs and the mobile drawer. Focus returns to the opener.
* Breakpoints: Tailwind defaults (`sm` 640, `md` 768, `lg` 1024). Below `md` the sidebar becomes a drawer; the Kanban becomes horizontally snapping columns; the editor header wraps (title gets its own row); toolbar scrolls horizontally.

## Accessibility measures (and limits)
* Labelled form controls (a unit test guards this).
* Dialog roles, a focus trap that skips disabled controls (fixed in the final iteration), and Escape to close.
* `aria-live` for toasts, presence and sync status.
* Keyboard-operable board (`Enter` opens, `Alt+←/→` moves); table rows are focusable.
* Inline text links are underlined, not distinguished by colour alone.

Automated checks: axe-core (WCAG 2 A/AA, serious and critical) runs on 15 app pages and 4 public pages, at 1440/1280/1024/768/390/360 px, in light and dark; it must report zero violations and no horizontal overflow (`e2e/visual.spec.ts`). A keyboard-only walkthrough covers the skip link, search shortcuts, the dialog focus trap and restore, the account menu and focus visibility (`e2e/keyboard.spec.ts`).

Limits: no manual screen-reader testing. Drag-and-drop uses HTML5 DnD, so there is no touch drag; mobile users use the status select in the task drawer.

## Visual verification performed (2026-12-07)
Final iteration: the sweep above writes screenshots for every page in light and dark at 1280 and 390 px to `docs/17-FINAL-REPORTS/screenshots/v2/`. The other four widths are checked for overflow and axe violations without being saved. The paragraph below describes the first iteration.
Rendered pages were inspected via screenshots (Chromium via Playwright, 1360×820 and 390×800): dashboard, board, documents, editor, members. One defect found and fixed (mobile editor header squeezed the title). Screenshots: `docs/17-FINAL-REPORTS/screenshots/`. **Not inspected visually:** dark theme on every page, tablet width, onboarding, settings, history, notifications, search, calendar and list views, error/empty states.
