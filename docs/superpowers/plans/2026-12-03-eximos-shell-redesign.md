# EximOS Shell Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Jahaaz's dark text sidebar with an EximOS-style top header (Home + 5 tabs, a sub-tab row, a ⚙ menu), move to the EximOS light palette, and add loading, transition, press and hover motion.

**Architecture:** A pure navigation model (`lib/nav.ts`) decides tabs, permissions and the active item, and is unit-tested. The shell (`components/shell.tsx`) renders it as one sticky `<header>` directly before `<main id="main">`. The look comes from Tailwind v4 `@theme` tokens in `app/globals.css` plus the shared primitives in `components/ui.tsx`, so every page inherits it. Motion uses CSS keyframes, Radix `data-state` attributes and React 19.3 `<ViewTransition>`. No new libraries.

**Tech Stack:** Next.js 16.4.6 (App Router, Turbopack), React 19.3.1, Tailwind v4, TanStack Query 5, Radix Dialog, cmdk, lucide-react, Vitest 3 (unit), Playwright (e2e).

**Spec:** `docs/superpowers/specs/2026-12-02-eximos-shell-redesign-design.md`. Read it before starting. It holds the tab map, palette values and motion table this plan implements.

## Global Constraints

- `apps/web/AGENTS.md`: read the relevant guide in `node_modules/next/dist/docs/` before writing Next-specific code. For transitions, read `01-app/02-guides/view-transitions.md`.
- No new dependencies. `vitest@^3.2.4` is already in the lockfile through the other workspaces. Adding it to `apps/web` devDependencies is allowed.
- Permission rule: an item is visible only if the user has **every** permission in `perm`. A tab with no visible items is hidden.
- The whole top area is **one `<header>` directly before `<main id="main">`**. The tab nav is `<nav aria-label="Main">` and the sub-tab nav is `<nav aria-label="Section">`. The print page CSS (`app/(app)/sales/enquiries/[id]/print/[kind]/page.tsx:43-49`) relies on this.
- Durations are 120–200 ms with ease-out. Everything is off under `prefers-reduced-motion`.
- Keyframes animate the `opacity`, `scale` and `translate` CSS **properties**, never `transform`. Tailwind v4's `-translate-x-1/2` sets `translate`, and a `transform` keyframe would break centred dialogs.
- Active tab and sub-tab links carry `aria-current="page"`. Tabs are links, not an ARIA tablist.
- Local stack: web on **3101** (port 3100 is taken by another project). Run e2e with `BASE_URL=http://localhost:3101`. API and worker are running with `WEB_ORIGIN=http://localhost:3101`.
- Baseline: `npm run typecheck -w @jahaaz/web` passes today, so it must still pass after every task.

## Review Focus

1. **A deep link to a page the role can't see** (for example warehouse opening `/sales/orders`). The tab may be visible while that sub-tab is not. Expect no crash, and no sub-tab marked active. Covered by the Task 1 test `active item hidden by permissions`.
2. **Narrow screens hide the active sub-tab** (Contacts is last in Sales). Expect the active sub-tab to scroll into view at 390px. Covered by the Task 6 screenshot of `/masters/contact` at 390px.
3. **iOS rubber-band and scroll jitter** (negative `scrollY`, ±4px wobble). Expect the header to never hide at the top and never flicker. Covered by the Task 5 unit tests `negative scroll` and `jitter`.
4. **Polling pages** (`/admin/jobs` every 5s, imports every 1.5s). Expect the top progress bar never to flash. Covered by the Task 5 e2e `progress bar stays hidden on a polling page`.
5. **Keyboard users on the ⚙ menu and the hidden phone header.** Escape should close the menu and return focus to its button, and tabbing into a hidden header should bring it back. Covered by the Task 4 e2e `⚙ menu works from the keyboard` and the Task 5 e2e `header hides on scroll down and returns on scroll up`.

---

### Task 0: Branch

- [ ] **Step 1:** `git checkout -b ui/eximos-shell` in the repo root. Leave the unrelated `package-lock.json` change from the earlier `npm install` out of every commit unless Task 1 changes it.

### Task 1: Navigation model

**Files:**
- Modify (rewrite): `apps/web/src/lib/nav.ts`
- Create: `apps/web/src/lib/nav.test.ts`
- Modify: `apps/web/package.json` (add `"test": "vitest run"` and devDependency `"vitest": "^3.2.4"`), root `package.json` (`test` script appends `&& npm run test -w @jahaaz/web`)

**Interfaces (produced):**
```ts
export interface NavItem { label: string; href: string; perm?: string | string[] }
export interface NavTab { label: string; items: NavItem[] }
export const TABS: NavTab[];            // Sales, Orders & stock, Shipping, Money: labels, order and hrefs from the spec's IA table
export const ADMIN: NavItem[];          // the ⚙ menu items, in spec order
export const ALL_PAGES: NavItem[];      // { label: 'Home', href: '/' } + every tab item + ADMIN (command palette)
export function canSee(item: NavItem, permissions: string[]): boolean;
export function visibleItems(items: NavItem[], permissions: string[]): NavItem[];
export function tabHref(tab: NavTab, permissions: string[]): string | null;   // first visible item's href
export function activeNav(path: string): { tab: NavTab | null; item: NavItem | null; admin: boolean };
```
Each `perm` value is copied from the current `NAV` entry with the same `href`. Hrefs ending in `#…` never match in `activeNav`.

- [ ] **Step 1: Write the failing tests** in `nav.test.ts` (Vitest, `import { describe, it, expect } from 'vitest'`):
  - `keeps every page`: the set of all hrefs in `TABS` + `ADMIN` equals exactly these 33. Pin them as a literal array: the current `NAV` hrefs, **excluding** items without an href.
  - `activeNav maps deep paths`:
    - `/sales/enquiries/abc/print/quote` → tab `Sales`, item `Enquiries`
    - `/masters/buyer/123` → `Sales`/`Buyers`
    - `/production/boms/new` → `Orders & stock`/`Production`
    - `/inventory/counts/7` → `Orders & stock`/`Stock`
    - `/masters/party` → `Orders & stock`/`Suppliers`, where the longest prefix beats `/masters`
    - `/finance` → `Money`/`Ledger & realisation`
  - `admin paths`: `/masters/hs_code` → `{ tab: null, item: All records, admin: true }`. `/audit` → `admin: true`.
  - `home and unknown`: `/` → `{ tab: null, item: null, admin: false }`. `/sales/enquiriesX` → all null, which checks the segment boundary.
  - `warehouse permissions`: with `['products.read','reference.read','company.read','partners.read','purchase.read','inventory.read','inventory.write','shipments.read']`:
    - the tabs that have visible items are `['Orders & stock','Shipping','Money']`
    - `tabHref(Orders & stock)` is `/purchasing`
    - `tabHref(Sales)` is `null`
  - `sales exec permissions`: with `['leads.read','leads.write','buyers.read','buyers.write','products.read','reference.read','company.read']`:
    - `tabHref(Sales)` is `/sales/enquiries`
    - `tabHref(Orders & stock)` is `/sales/orders`
    - `visibleItems(ADMIN)` excludes `Audit log`, `Background jobs` and `Imports`
  - `canSee needs every permission`: `{perm:['buyers.read','products.read']}` with only `['buyers.read']` → false. With no `perm` → true.
  - `active item hidden by permissions`: for warehouse, `activeNav('/sales/orders').item` is `Sales orders`, and `visibleItems(...)` does not contain it. This documents that the shell must not assume the active item is visible.
- [ ] **Step 2:** Run `npm install` (it only links vitest into the workspace), then `npm test -w @jahaaz/web`. Expected: FAIL, because the exports don't exist.
- [ ] **Step 3:** Rewrite `nav.ts` with the interfaces above. Remove `stage` and the old `NAV` export. `activeNav` picks the longest `href` (without any `#` part) where `path === href || path.startsWith(href + '/')`, across all tab items and `ADMIN`.
- [ ] **Step 4:** `npm test -w @jahaaz/web` → PASS. `npm run typecheck -w @jahaaz/web` is expected to FAIL only in `components/shell.tsx`, which still imports `NAV`. Task 4 fixes it. To keep this commit green, temporarily change `shell.tsx` to import `TABS`/`ADMIN` and map them into the old sidebar loop (minimal edit), then re-run typecheck → PASS.
- [ ] **Step 5:** Commit `feat(web): tab-based navigation model with permission and active-path rules`.

### Task 2: EximOS palette

**Files:**
- Modify: `apps/web/src/app/globals.css` (`@theme`, `html` background)
- Modify: every file under `apps/web/src` that uses `teal`, `lime` or the old hard-coded hexes
- Modify: `apps/web/src/components/ui.tsx` (`TONES`, `ErrorNote`)

**Interfaces (produced):** Tailwind colour tokens that later tasks use:
- `accent-50 #E3EAF8`, `accent-600 #2F62C4`, `accent-700 #1F4FA8`, `accent-800 #183F87`
- `hi-50 #FCF1D8`, `hi-400 #F2B84B`, `hi-500 #E8A317`
- `ok-50 #DFF1E6`, `warn-50 #FBEFD4`, `bad-50 #F9E2DF`, `ai-50 #ECE8FF`
- existing names with new values: `ink #1A1F2B`, `muted #676B75`, `line #E1DFD6`, `paper #F6F5F1`, `ok #17804A`, `warn #9A6400`, `bad #B8322A`, `ai-500 #6A4CF0`
- navy scale re-valued (*call*): `navy-950 #11151D`, `navy-900 #1A1F2B`, `navy-800 #262C3A`, `navy-700 #39404F`, `navy-300 #A3A6AD`, `navy-100 #EFEEE8`

`Badge` tone `teal` is renamed to `accent`.

- [ ] **Step 1:** Replace the `@theme` colours with the tokens above. Delete `teal-*` and `lime-400`. Update the comment on the first line to "EximOS tokens: warm neutrals, blue actions, amber attention, violet only for AI".
- [ ] **Step 2:** Rename `teal` to `accent` across `apps/web/src` (class names, `tone="teal"`, the `TONES` key): `grep -rl 'teal' apps/web/src | xargs sed -i '' 's/teal/accent/g'`. Then read the diff for any non-colour use of the word.
- [ ] **Step 3:** Replace `lime-400` case by case:
  - `bg-accent-700` for the logo diamonds in `app/(auth)/layout.tsx` and `components/shell.tsx`
  - `hi-400` for the uses on dark panels in `sales-overview.tsx`, `buyer-board.tsx` and `shipment-lane.tsx`
- [ ] **Step 4:** Swap the hard-coded hexes:
  - `#fbe7e4` → `bad-50`
  - `#fff3d8` and `#fbf1dd` → `warn-50`
  - `#e4f4ea` and `#e3f4ea` → `ok-50`
  - `#efebff` and `#f4f1ff` → `ai-50`
  - `#b7791f` → `warn`
  - Leave `#7a4f12`, `#6a5acd`, `#3b6ea8` and `#0f8f74` (chart series) unless they now clash. Note any you leave.
- [ ] **Step 5: Verify:**
  - `grep -rnE 'teal|lime|#fbe7e4|#fff3d8|#fbf1dd|#e4f4ea|#efebff' apps/web/src` returns nothing.
  - `npm run typecheck -w @jahaaz/web` → PASS.
  - Screenshot Home and `/sales/enquiries` at 1440px with the scratchpad Playwright script and look at them. The background is warm off-white, actions are blue, and no teal remains.
- [ ] **Step 6:** Commit `style(web): EximOS light palette; rename teal tokens to accent`.

### Task 3: Shared motion and loading primitives

**Files:**
- Modify: `apps/web/src/app/globals.css` (keyframes, utilities, reduced-motion)
- Modify: `apps/web/src/components/ui.tsx`
- Modify: `apps/web/src/components/data-table.tsx:176` (row hover)
- Modify: the 3 action-state call sites: `app/(app)/assistant/page.tsx:58`, `app/(app)/sales/enquiries/[id]/export-documents.tsx:52`, `app/(app)/imports/[id]/page.tsx:78`
- Modify: `components/sales-overview.tsx:16`, `components/buyer-board.tsx` (the link cards get `lift`)

**Interfaces (produced):**
- CSS in `globals.css`:
  - keyframes `pop-in` (opacity 0→1, scale .97→1) and `pop-out` (the reverse), plus `fade-in` (opacity only) for overlays
  - `shimmer` (background-position sweep)
  - `progress` (indeterminate bar sweep)
  - `rise-in` (opacity 0→1, translate 0 4px→0) and `fade-out`
- Utility class `.lift`: hover raises the border colour to `navy-300/60`, adds a soft shadow, and transitions over 150 ms.
- `ui.tsx` exports:
  - `Skeleton({ className }: { className?: string })`, a shimmering block
  - `Spinner({ label })`, with the same signature but rendering a skeleton: a 40%-width title bar plus 4 rows. It keeps `role="status"` and puts the label in `sr-only` text as `${label}…`.
  - `Working({ label }: { label: string })`, the old inline spinner, for "action running" states

- [ ] **Step 1:** Add the keyframes, `.lift` and the reduced-motion rules to `globals.css`. Extend the existing `prefers-reduced-motion` block with `::view-transition-old(*), ::view-transition-new(*), ::view-transition-group(*) { animation: none !important; }` and `::view-transition { pointer-events: none; }` (the last one outside the media query).
- [ ] **Step 2:** In `ui.tsx`:
  - `Button` gets `active:scale-[.98] transition-[scale,background-color,border-color,color] duration-150`.
  - `Dialog` overlay gets `data-[state=open]:animate-[fade-in_150ms_ease-out] data-[state=closed]:animate-[fade-out_100ms_ease-in]`. Content gets `pop-in` and `pop-out` the same way.
  - `Card` gets `transition-[border-color] duration-150`. It is not a link, so it gets no lift (*call*: a lift on non-clickable panels would falsely suggest they're clickable).
  - Add `Skeleton`, rewrite `Spinner` and add `Working`.
- [ ] **Step 3:** Change the 3 action-state call sites from `<Spinner label=… />` to `<Working label=… />`. Add `lift` to the link cards. Change the data-table row hover to `hover:bg-navy-100/60 transition-colors`.
- [ ] **Step 4: Verify:**
  - `npm run typecheck -w @jahaaz/web` → PASS.
  - Run a scratchpad Playwright script that delays every `**/api/v1/**` response by 1500 ms, signs in, opens `/sales/enquiries` and screenshots within 500 ms. Look at the screenshot: skeleton rows are visible, not "Loading…" text.
  - Open any `Dialog` (for example "New enquiry" on Home) and confirm it appears. The animation itself is judged by eye in Task 6.
- [ ] **Step 5:** Commit `feat(web): skeleton loading, press/hover motion and dialog animation`.

### Task 4: Top header, tabs, sub-tabs and menus

**Files:**
- Create: `apps/web/src/components/menu.tsx`
- Modify (rewrite the layout parts): `apps/web/src/components/shell.tsx`. Delete `Sidebar` and `MobileNav`, keep `NotificationBell` and `CommandPalette`, and change the palette to use `ALL_PAGES`.
- Modify: `apps/web/src/components/ui.tsx` (`Card` `scroll-mt-20` → `scroll-mt-28`)
- Modify: `e2e/helpers.ts` (add `signInAsSales`)
- Create: `e2e/shell.spec.ts`

**Interfaces:**
- Consumes `TABS`, `ADMIN`, `ALL_PAGES`, `visibleItems`, `tabHref` and `activeNav` from Task 1, and the tokens from Task 2.
- Produces:
  - `HeaderMenu({ label, trigger, active, children }: { label: string; trigger: React.ReactNode; active?: boolean; children: React.ReactNode })` in `menu.tsx`. It is built on Radix Dialog with `modal={false}` and **no Portal**. Content is absolutely positioned under the trigger, with an `sr-only` `RDialog.Title` equal to `label`. It closes on Escape, an outside click and navigation (any `a` click inside). It animates with `pop-in` and `pop-out`. `active` shows a small accent dot on the trigger.
  - `signInAsSales(page)` in `e2e/helpers.ts`, using `sales@demo.jahaaz.local` / `Demo@12345!` with no MFA, waiting for the `Good …` heading.

- [ ] **Step 1: Write the failing e2e tests** in `e2e/shell.spec.ts`, signing in with `signInAsSales`:
  - `tabs lead to the first allowed page`:
    - `getByRole('navigation', { name: 'Main' })` contains links `Home`, `Sales`, `Orders & stock`, `Shipping`, `Money`.
    - Clicking `Sales` lands on `/sales/enquiries`.
    - `getByRole('navigation', { name: 'Section' }).getByRole('link', { name: 'Enquiries' })` has `aria-current="page"`.
    - Clicking `Orders & stock` lands on `/sales/orders`, and the Section nav has no `Purchasing` link (count 0).
  - `⚙ menu works from the keyboard`:
    - Focus the button named `Admin and settings` and press Enter.
    - The `Settings` link is visible and `Audit log` has count 0.
    - Escape hides `Settings`, and the button is focused again.
  - `account menu signs out`: the button named by the user's initials opens a panel showing `Sales` (the user's name contains it) and a `Sign out` button. *Clicking it is not needed.*
  - `no sub-tab row on Home`: on `/`, `navigation` `Section` has count 0.
- [ ] **Step 2:** Run `BASE_URL=http://localhost:3101 npx playwright test e2e/shell.spec.ts`. Expected: FAIL, because there's no `Main` nav with tabs.
- [ ] **Step 3:** Build `HeaderMenu` in `menu.tsx`.
- [ ] **Step 4:** Rewrite the `AppShell` layout part of `shell.tsx`. Structure:

```
<header sticky top-0 z-20 bg-white border-b border-line>
  <div row h-14 flex flex-wrap items-center gap-x-5 px-4>
    logo Link "/" (diamond + "Jahaaz"; company name beneath in 11px muted, *call*)
    <nav aria-label="Main"> Home + tabs with visible items </nav>
        ← below lg: order-last basis-full, overflow-x-auto, no scrollbar
    right cluster ml-auto: search button, NotificationBell, HeaderMenu ⚙ (label "Admin and settings"), HeaderMenu initials (label = user name)
  </div>
  {active tab with visible items && <nav aria-label="Section"> row h-10 with visible sub-tabs</nav>}
</header>
<main id="main"> (unchanged classes) </main>
```

- Tab links point to `tabHref(tab, permissions)`. The active tab has a 2px `accent-700` underline. A sub-tab with `aria-current` has the same underline.
- Inactive tabs and sub-tabs are `text-muted`. On hover they turn `text-ink` and show a faint `navy-100` underline, with `transition-colors duration-150`.
- The notification panel gets `animate-[pop-in_150ms_ease-out]`. It has no exit, because it unmounts.
- The cmdk palette's `overlayClassName` and `contentClassName` get the same `data-[state=…]` fade and pop classes as `Dialog`.
- On navigation, scroll the active tab and sub-tab into view (`scrollIntoView({ inline: 'nearest', block: 'nearest' })`).
- The ⚙ trigger shows `active` when `activeNav(path).admin`.
- Below `sm`, the search button collapses to its icon.
- Keep the skip link, the 401/MFA redirect effect and the Ctrl/⌘K handler.

- [ ] **Step 5:** `npx playwright test e2e/shell.spec.ts` → PASS. `npm run typecheck -w @jahaaz/web` → PASS. Screenshot `/sales/enquiries` at 1440px and look: one header, the tabs row and the sub-tab row, no sidebar.
- [ ] **Step 6:** Commit `feat(web): EximOS top header with tabs, sub-tabs and ⚙ menu`.

### Task 5: Shell motion

**Files:**
- Create: `apps/web/src/lib/hide-on-scroll.ts`, `apps/web/src/lib/hide-on-scroll.test.ts`
- Modify: `apps/web/src/components/shell.tsx`, `apps/web/src/app/globals.css`
- Modify: `e2e/shell.spec.ts` (add 2 tests)

**Interfaces (produced):**
```ts
export function nextHidden(prevY: number, y: number, hidden: boolean, revealZone: number): boolean;
export function useHideOnScroll(revealZone?: number): boolean;   // default revealZone 140
```
`TopProgress()` is internal to `shell.tsx`.

- [ ] **Step 1: Write the failing unit tests** in `hide-on-scroll.test.ts`:
  - `shown near the top`: `nextHidden(0, 100, true, 140)` → false
  - `negative scroll`: `nextHidden(0, -30, true, 140)` → false
  - `hides on scroll down`: `nextHidden(300, 360, false, 140)` → true
  - `shows on scroll up`: `nextHidden(600, 580, true, 140)` → false
  - `jitter`: `nextHidden(600, 604, true, 140)` → true and `nextHidden(600, 596, false, 140)` → false, where movement under 8px keeps the state
- [ ] **Step 2:** `npm test -w @jahaaz/web` → FAIL.
- [ ] **Step 3:** Implement `hide-on-scroll.ts`. The rules: `y <= revealZone` → false; `y - prevY > 8` → true; `prevY - y > 8` → false; otherwise `hidden`. The hook uses a passive `scroll` listener on `window`, through `requestAnimationFrame`.
- [ ] **Step 4:** `npm test -w @jahaaz/web` → PASS.
- [ ] **Step 5: Write the failing e2e tests** in `shell.spec.ts`:
  - `header hides on scroll down and returns on scroll up`:
    - Use a 390×844 viewport on `/`, signed in as sales.
    - Run `window.scrollTo(0, 700)`, wait 300 ms, and assert the header `boundingBox().y + height <= 0`.
    - Run `window.scrollTo(0, 600)`, wait 300 ms, and assert `boundingBox().y` is 0.
    - Scroll down again, focus the `Home` link in `Main` with `focus()`, and assert the header is visible again.
  - `progress bar stays hidden on a polling page`: this needs `/admin/jobs`, which sales can't open, so use the `owner` `signIn` here. Open `/admin/jobs`, wait 6 s, and assert `getByTestId('top-progress')` was never visible. Poll `isVisible()` every 200 ms and require no `true`.
- [ ] **Step 6:** In `shell.tsx`:
  - The header gets `transition-[translate] duration-200`, plus `-translate-y-full` when `useHideOnScroll()` is true, overridden by `lg:translate-y-0 focus-within:translate-y-0 motion-reduce:translate-y-0`.
  - `TopProgress` is a fixed 2px `accent-700` bar with `data-testid="top-progress"` and the `progress` animation. It shows when `useIsFetching({ predicate: (q) => q.state.data === undefined }) > 0` has held for 150 ms.
  - Wrap the page content as `<ViewTransition key={pathname} enter="page-enter" exit="page-exit" default="none"><div>{children}</div></ViewTransition>` inside `<main>`.
  - The active tab underline and the active sub-tab underline are each wrapped in `<ViewTransition name="tab-underline" share="auto" default="none">` and `name="subtab-underline"` respectively.
  - In `globals.css`, `::view-transition-old(.page-exit)` runs `fade-out` for 90 ms ease-in, and `::view-transition-new(.page-enter)` runs `rise-in` for 180 ms ease-out.
- [ ] **Step 7:** `npx playwright test e2e/shell.spec.ts` → PASS. `npm test -w @jahaaz/web` → PASS. `npm run typecheck -w @jahaaz/web` → PASS.
- [ ] **Step 8:** Commit `feat(web): page transitions, sliding tab underline, top progress bar, hide-on-scroll header`.

### Task 6: Update existing e2e specs and verify the whole thing

**Files:**
- Modify: `e2e/people-and-records.spec.ts:47-51`, `e2e/pipeline.spec.ts:9,38,64`, `e2e/sales-enquiries.spec.ts:15`, `e2e/stage-2.spec.ts:20,141,151,161`, `e2e/stage-3-purchasing.spec.ts:10`, `e2e/workspace-features.spec.ts:86-90`

- [ ] **Step 1:** Rewrite the nav clicks to tab then sub-tab: click `Main` › tab, then `Section` › sub-tab.
  - `Enquiries` becomes Sales › Enquiries.
  - `Sales orders` becomes Orders & stock › Sales orders.
  - `Buyers` becomes Sales › Buyers.
  - `Document vault` becomes Shipping › Documents.
  - `Home` becomes the `Main` › `Home` link.
  - `Leads & pipeline` (a stale label) becomes Sales › Deals. Check what the test then expects on that page and adjust it to the real heading.
  - In `people-and-records`:
    - The `Main` nav has `Orders & stock` visible and `Sales` with count 0.
    - Clicking `Orders & stock` lands on `/purchasing`.
    - The `Section` nav has `Purchasing` visible and `Sales orders` with count 0.
    - Remove the stale `Stock & production` assertion.
  - In `workspace-features`, at 390px, scroll the `Main` nav to `Orders & stock`, click it, and expect the `Purchase orders` heading. Remove the drawer and dialog assertions.
- [ ] **Step 2:** Run `BASE_URL=http://localhost:3101 npx playwright test e2e/people-and-records.spec.ts e2e/pipeline.spec.ts e2e/sales-enquiries.spec.ts e2e/stage-2.spec.ts e2e/stage-3-purchasing.spec.ts e2e/workspace-features.spec.ts e2e/shell.spec.ts` → all PASS. If a failure has nothing to do with the nav (data, seed, TOTP timing), record it with its output and don't paper over it.
- [ ] **Step 3: Print check.** Sign in as owner and open an enquiry with an issued quote. Find one with `/sales/enquiries` filtered to "Accepted" or "Sent to buyer" from the demo seed, then open `/sales/enquiries/<id>/print/quote`. Run `page.emulateMedia({ media: 'print' })` and assert `header` is not visible and `navigation` `Main` has count 0 visible. Also save `page.pdf()` to the scratchpad and look at page 1.
- [ ] **Step 4: Reduced motion.** Run `page.emulateMedia({ reducedMotion: 'reduce' })` at 390px, scroll down 700px, and assert the header stays at `y = 0`.
- [ ] **Step 5: Screenshots.** Take Home, `/sales/enquiries`, one enquiry detail, `/shipments`, `/settings` and `/masters/contact` at 1440×900 and 390×844 into the scratchpad, and look at every one. Pass criteria:
  - no sidebar
  - the active tab and sub-tab are underlined
  - at 390px the `Contacts` sub-tab is scrolled into view
  - no text overlaps
  - the dark Home panels are still legible
- [ ] **Step 6:** `npm run typecheck -w @jahaaz/web` → PASS. `npm test -w @jahaaz/web` → PASS.
- [ ] **Step 7:** Commit `test(e2e): navigate through tabs and sub-tabs; drop sidebar drawer`.
