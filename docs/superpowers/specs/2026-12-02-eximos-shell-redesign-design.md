# EximOS-style app shell, look and motion for Jahaaz web

Date: 2026-12-02 · Scope: `apps/web` only · Status: approved by the owner 2026-12-03 (layout B; phone header hides on scroll)

## Why

The left sidebar is a long wall of text links: 9 group headings, about 33 links, plus "Later: …" lines for unbuilt modules. The owner finds it cluttered and wants the app simpler and better looking. They also want it to feel responsive, with proper loading states, page transitions, and click and hover feedback. They chose the layout and look of their earlier `EximOS-prototype.html` (in the folder above the repo): tabs across the top, a light warm palette and a blue accent.

## Goals

1. Replace the dark left sidebar with a top bar: **Home + 4 tabs** (Sales, Orders & stock, Shipping, Money), one row of sub-tabs for the active tab, and a ⚙ menu for admin pages.
2. Re-skin the app in the EximOS light palette. Every page picks it up through the shared tokens and components.
3. Add the motion described in [Motion](#motion): page transitions, a sliding tab underline, a top progress bar, skeleton placeholders, press, hover and dialog motion.
4. Keep every role seeing only the pages it is allowed to open.

## Non-goals (this pass)

- The EximOS **flow board** as Home, and the **deadline strip** under the tabs. Both need new data work and come with the feature review that follows.
- Dark mode.
- Re-laying out what is inside individual pages. They inherit the new tokens and components but keep their structure.
- Any API, data or permission change.

## Anti-goals (it fails even if it "works" when)

- A role sees a tab or sub-tab for a page it can't open, or loses a page it could open before.
- Motion slows work down, plays for users with reduced motion switched on, or makes the screen flicker on fast loads.
- Printing a quote, pro forma or export document shows the new header.
- It adds an animation or UI library.

## Constraints

- **Next.js 16.4 and React 19.3.** `apps/web/AGENTS.md` says to read `node_modules/next/dist/docs/` before writing code, because APIs differ from older versions. Page transitions use React's `<ViewTransition>` (`import { ViewTransition } from 'react'`). App Router needs no config for it; see `01-app/02-guides/view-transitions.md`. Browsers without support skip the animation and still work.
- **No new dependencies.** The app already has Tailwind v4 (tokens in `app/globals.css` under `@theme`), lucide icons, Radix Dialog and Tabs, cmdk, and TanStack Query.
- **Permissions:** keep the current rule from `components/shell.tsx`. An item is shown only if the user has **every** permission in its `perm`. A tab with no visible sub-tabs is hidden. The ⚙ menu hides items the same way.
- **Print:** `app/(app)/sales/enquiries/[id]/print/[kind]/page.tsx` hides the frame with `nav[aria-label="Main"]` and `header:has(+ main#main)`. The whole new top area (tabs and sub-tabs) must be **one `<header>` directly before `<main id="main">`**, and the tab nav keeps `aria-label="Main"`. Alternatively, update that print CSS in the same change and check a print preview.
- **Reduced motion:** `globals.css` already turns off `*` animations and transitions. That rule does not reach `::view-transition-*` pseudo-elements, so add a matching rule for them.
- **Accessibility:** tabs are links that navigate, not an ARIA tablist. The active tab and sub-tab carry `aria-current="page"`. Keep the skip link, visible focus, keyboard reach for the ⚙ menu (Radix or a disclosure button), and a contrast of at least 4.5:1 for text.
- **Tests:** the e2e specs click nav links by name and check per-role visibility (`e2e/people-and-records.spec.ts:47-51`, `pipeline.spec.ts`, `sales-enquiries.spec.ts`, `stage-2.spec.ts` ("Document vault", "Sales orders", "Buyers"), `stage-3-purchasing.spec.ts`, and `workspace-features.spec.ts` around line 86, which opens the removed "Open menu" drawer at 390px). Update them to the new structure, and keep the per-role visibility assertion. Some already name links that no longer exist ("Stock & production", "Leads & pipeline"); fix those while you're there.

## Approaches considered

| | Approach | Trade-off | |
|---|---|---|---|
| A | Keep a left sidebar with 6–7 icon sections that expand, collapsible to an icon rail | Smallest change, but still a sidebar, and not the EximOS look the owner picked | — |
| **B** | **Top tabs + sub-tab row + ⚙ menu (EximOS)** | Cleaner, gives the page full width and matches the prototype. Needs a new header, a tab map and test updates | **Chosen by the owner** |
| C | Top tabs with hover mega-menus, no sub-tab row | Hides where you are once you land on a page, and is fiddly on touch screens | Rejected |

## Design

### Information architecture

`lib/nav.ts` becomes tabs of items. Items keep their existing `href` and `perm`; only the labels are shortened. Items without an `href` (the "Later" modules) are **removed** from the nav, so the stage map now lives only in `docs/FEATURE_COVERAGE.md`.

| Tab | Sub-tabs in order (href) |
|---|---|
| **Home** | none (`/`) |
| **Sales** | Enquiries `/sales/enquiries` · Deals `/sales/pipeline` · Quotes `/sales/quotations` · Leads `/leads` · Calendar `/calendar` · Campaigns `/campaigns` · Buyers `/masters/buyer` · Contacts `/masters/contact` |
| **Orders & stock** | Sales orders `/sales/orders` · Purchasing `/purchasing` · Suppliers `/masters/party` · Products `/masters/product` · Stock `/inventory` · Production `/production` · Quality `/quality` |
| **Shipping** | Shipments `/shipments` · Documents `/documents` · Licences `/masters/exporter_licence` · Ports `/masters/port` · Calculators `/tools` |
| **Money** | Ledger & realisation `/finance` · Incentives `/finance#incentives` · Exchange rates `/masters/fx_rate` · Bank accounts `/masters/bank_account` |
| **⚙ menu** | Settings `/settings` · All records `/masters` · Imports `/imports` · Pipeline stages `/masters/pipeline_stage` · Regulatory rules `/masters/rule` · Audit log `/audit` · Background jobs `/admin/jobs` · Integrations `/integrations` · Workflows & AI `/assistant` |

**Which tab is active.** The active tab and sub-tab come from the longest item `href` that the path equals or begins with followed by `/`.

- `/sales/enquiries/abc/print/quote` → Sales › Enquiries.
- `/masters/buyer/123` → Sales › Buyers.
- `/production/boms/new` → Orders & stock › Production.
- `/inventory/counts/7` → Orders & stock › Stock.
- A path that matches only a ⚙ item, or none (for example `/masters/hs_code`), underlines no tab and shows no sub-tab row. The ⚙ button shows an active dot instead.
- Incentives is an in-page anchor, so it is never marked active, and `/finance` marks Ledger & realisation.

**Where a tab link goes** (*call*): to the first sub-tab that user is allowed to see. That way a role never lands on a page it can't open.

**Command palette.** The "Go to" list keeps listing every page, taken from the new structure (tabs and ⚙ items, flattened).

### Header layout

```
┌───────────────────────────────────────────────────────────────────────────┐
│ ◆ Jahaaz  Home  Sales  Orders & stock  Shipping  Money   [⌕ Search ⌘K] 🔔 ⚙ ◯│ 56px, white, hairline bottom
│                 ━━━━━                                                     │ accent underline on active tab
├───────────────────────────────────────────────────────────────────────────┤
│ Enquiries  Deals  Quotes  Leads  Calendar  Campaigns  Buyers  Contacts     │ 40px sub-tab row, only when a tab is active
└───────────────────────────────────────────────────────────────────────────┘
<main id="main"> full width (keep max-w-[1560px] and padding)
```

- **Sticky:** the whole `<header>` sticks to the top.
- **Right side:** search (opens the existing cmdk palette), the notification bell (existing), the ⚙ menu, then the user's initials in a circle. Clicking the initials shows the user's name, the company name and Sign out. These move out of the header row, which now shows only the company name.
- **Company name:** shown small in the logo block under "Jahaaz", or in the initials menu. Builder's call.
- **Below 1024px:** the header has three rows: logo and icons, tabs, then sub-tabs (about 140px). The tab row and sub-tab row scroll sideways, with no wrapping and no scrollbar. The active item scrolls into view on navigation. The old mobile drawer (`MobileNav`) is removed. Search collapses to an icon.
- **Phone scroll behaviour** (*the owner chose this*): below 1024px the header **slides away when you scroll down and comes back the moment you scroll up**, like mobile Chrome and Safari. It is always visible near the top of the page and whenever focus is inside it. It uses one small scroll listener and a `translateY(-100%)` transition of about 200 ms, and it is off under reduced motion, where it simply stays pinned. At 1024px and up the whole header stays pinned.

### Look (EximOS light palette)

Tokens in `app/globals.css` `@theme`:

| Role | Value | Replaces |
|---|---|---|
| Page background | `#F6F5F1` | `paper #f5f7f9` |
| Surface / cards | `#FFFFFF` | — |
| Surface 2 (hover, table head) | `#EFEEE8` | `navy-100` |
| Text | `#1A1F2B` | `ink #10243a` |
| Muted text | `#676B75` | `muted #586a7e` |
| Hairline | `#E1DFD6` | `line #dbe2ea` |
| Accent (actions, active tab) | `#1F4FA8`, hover `#183F87`, soft `#E3EAF8` | `teal-*` |
| Highlight (deadlines, attention) | `#E8A317`, soft `#FCF1D8` | `lime-400` where it marks attention |
| OK / warn / bad | `#17804A` / `#9A6400` / `#B8322A` (+ soft tints) | `ok` / `warn` / `bad` |
| AI | `#6A4CF0`, soft `#ECE8FF` | `ai-500` |

**Renames.** `teal` is renamed to a semantic **`accent`** scale (sed across 56 files, about 213 uses). Keeping the name `teal` for a blue would mislead every later reader. The `navy` scale keeps its name, but its values move to the neutrals above: the dark end is the text colour, and the light end is surface 2. Its 81 uses in 18 files keep working. `lime` (13 uses) is replaced case by case: the accent where it marked the active nav item, and the highlight where it draws attention.

**Fonts:** IBM Plex Sans, Plex Sans Condensed and Plex Mono, already loaded in `app/layout.tsx`. Nothing changes here.

**Dark panels inside pages** (Home's stat band and the "On the water" panel) stay dark. They read as deliberate feature panels against the light page. Restyling them is page-content work and out of scope. *Call:* the builder picks the in-between dark greys they need (`navy-950/800/700/300`) so those panels keep their contrast. Any `scroll-mt-*` offsets are raised to clear the taller header.

### Motion

Every duration is 120–200 ms with ease-out. Every effect is off under `prefers-reduced-motion`.

| What | Behaviour | How |
|---|---|---|
| Page change | New content fades in and rises 4px (180 ms). Old content fades out (90 ms). The header never animates. | `<ViewTransition>` around the page content **keyed on the pathname**, with an enter/exit class styled by `::view-transition-*` CSS. The Next 16.4 guide says one placed in a layout never runs enter/exit, so it can't just wrap `{children}`. |
| Tab underline | Slides from the old tab to the new one | Give the active tab's underline element (and the active sub-tab's) a stable `<ViewTransition name="tab-underline">` / `"subtab-underline"` so the browser morphs it during the navigation transition. No position measuring. |
| Top progress bar | A 2px accent bar runs indeterminately along the very top while data loads. It shows only after 150 ms, so fast loads never flicker. | `useIsFetching()` from TanStack Query, plus a delay. *Call:* count only first loads (queries with no data yet), so pages that poll (`/admin/jobs` every 5s, enquiry documents every 1.2s, imports every 1.5s) never flash it. |
| Loading | Grey skeleton blocks (title bar, 3–5 rows) with a soft shimmer replace "Spinner + Loading…". | Change `Spinner` in `components/ui.tsx` to render a skeleton. Keep `role="status"` and the label as screen-reader-only text, so its 47 call sites change with no edits. Add a `Skeleton` primitive for new code. Keep the inline `Loader2` spinner on busy buttons. *Call:* the three call sites that mean "an action is running" rather than "loading" ("Working", "Generating documents", "Working in the background") keep a spinner. |
| Press | Buttons scale to 0.98 while pressed | `active:scale-[.98] transition-[transform,background-color,border-color]` on `Button`. |
| Hover | Cards: border darkens and a soft shadow appears. Table rows: surface-2 background. Tabs: text darkens and a faint underline shows. | Shared card/panel styles and `DataTable` row class. |
| Dialogs and menus | Fade in and scale up from 0.97 (150 ms); close faster (100 ms). Applies to Radix Dialog, the notification panel, the ⚙ and initials menus, and the cmdk palette. | `data-[state=open]` / `data-[state=closed]` CSS keyframes in `globals.css`. |

## Left to the builder

- Where the company name sits (logo block or initials menu).
- Exact skeleton shapes, the shimmer and keyframe curves, and shadow values, within the durations above.
- Whether the ⚙ and initials menus use Radix Dropdown (`@radix-ui/react-dropdown-menu` is **not** installed, so don't add it) or a small disclosure built on Radix Dialog or Popover-like markup with focus handling.
- Whether the sweep of `lime`, `bg-white` and other one-off colour uses needs per-file judgement beyond the sed.
- How to group the commits.

## Done when

- Every role sees the same set of pages it did before, now reached through tabs, sub-tabs and the ⚙ menu.
- The automated tests pass: typecheck (ignoring the existing `packages/shared` zod error), the API and shared tests are untouched, and the updated e2e specs pass against the running stack.
- Print preview of a quote shows only the document.
- With reduced motion turned on, nothing animates.
- Screenshots of Home, the Enquiries list, an enquiry's detail page, Shipments and Settings at 1440px and 390px look right.
