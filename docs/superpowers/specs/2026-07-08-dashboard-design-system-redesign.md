# Dashboard Design System & Redesign — Spec

**Status:** Approved by user, ready for implementation planning.
**Phase:** 1 of N (Design System foundation + Dashboard pilot only). Rollout to other pages/roles — Produk, Kasir, Karyawan, Supplier, Support, Returns, Logs, Billing, Super Admin — is explicitly **out of scope** here and becomes its own spec → plan → implementation cycle once this phase ships and proves out.

## 1. Problem

User feedback (verbatim): current dashboard UI/UX is ugly, grows too long vertically ("panjang ke bawah"), layout doesn't fit/match well. Wants it made as premium/luxurious ("mewah") and sophisticated ("canggih") as possible, "yang memanjakan mata" (eye-pleasing).

Root cause identified: the app already has a solid claymorphism visual system (`public/css/style.css` — `clay-card`, `clay-btn`, `clay-blue/emerald/rose/amber/purple`, Plus Jakarta Sans/Outfit/Inter fonts, layered soft shadows). The problem is **not** the visual language — it's the Dashboard's information layout. Specifically `views/dashboard.ejs`'s "Forms & Graphs" section stacks two full chart+legend blocks (Alokasi Pengeluaran doughnut, then Kontribusi Penjualan per Kategori doughnut) vertically inside one narrow column, which is the single biggest contributor to page length.

## 2. Decisions (locked)

- **Palette direction:** refine the existing white/pastel claymorphism system rather than replace it. Add one new premium accent (gold) used sparingly for the single most important KPI and rank-1 highlights — everything else keeps its current semantic color.
- **Dashboard chart layout:** replace the stacked 3-column layout with a **tabbed single chart panel** (leaderboard beside it) — user picked this directly via mockup comparison over a "2-row grid" and "bento 3-column" alternative. Trade-off accepted: only one chart is visible at a time; switching is a click away via tabs.
- **Consistency:** claymorphism effects (shadows, hover elevation, press animation) apply at full strength everywhere, including operationally fast pages like Kasir in later phases — no "lite" variant.

## 3. Design Tokens

All values are additions/formalizations on top of `public/css/style.css` — nothing here breaks the existing 5 semantic clay colors, which stay as-is.

### Color

| Token | Value | Usage |
|---|---|---|
| `--color-bg` | `#f1f5f9` | page background (unchanged) |
| `--color-surface` | `#ffffff` | card background (unchanged) |
| `clay-blue/emerald/rose/amber/purple` | unchanged | existing semantic variants, unchanged |
| `--color-gold` | `#B7862B` | new: premium accent, text/icon only |
| `--color-gold-bg` | `#FEF9EC` | new: premium accent, background wash |
| `--color-gold-border` | `#F0DFB4` | new: premium accent border |

**Gold usage rule:** at most one element per screen may use the gold accent as its dominant color — the single headline metric (on Dashboard: "Laba Bersih Akhir" KPI card) and a rank-1 badge in leaderboards. Never apply gold to more than one card/badge at once; it loses its "premium spotlight" effect if overused.

### Spacing

Formalize a 3-tier vertical rhythm, applied consistently between major page sections (header → banner → KPI grid → chart section):

- `space-sm` = 24px — inside a component (e.g. KPI card internal padding)
- `space-md` = 32px — between related components in the same section
- `space-lg` = 48px — between major page sections

### Elevation (shadow tiers)

Formalizes the existing `clay-card` shadow into 3 explicit levels so every component picks one deliberately instead of ad-hoc shadow values:

- **Level 1 (resting):** current `clay-card` default shadow — used for all cards at rest.
- **Level 2 (hover/active):** current `clay-card:hover` shadow + `translateY(-2px)` — used on hover, and permanently on the currently-selected tab / active nav item.
- **Level 3 (raised/focal):** new, slightly stronger than Level 2 (`10px 10px 8px rgba(255,255,255,1) inset, -10px -10px 8px rgba(0,0,0,0.04) inset, 8px 12px 28px rgba(100,116,139,0.12), 16px 32px 56px rgba(100,116,139,0.16)`) — reserved for the gold-accented headline KPI card only, so it visually "floats" above the rest of the grid.

### Typography scale

Formalize the existing font stack (Plus Jakarta Sans / Outfit / Inter) into an explicit scale, reused everywhere:

| Role | Size | Weight | Font |
|---|---|---|---|
| KPI figure (large number) | 32px | 800 | Outfit |
| Section heading | 18px | 700 | Plus Jakarta Sans |
| Card label / caption | 12px | 600 | Plus Jakarta Sans |
| Body text | 16px | 400–500 | Inter |
| Tab label | 14px | 700 | Plus Jakarta Sans |

## 4. Component Patterns (reusable, defined once here — Phase 2 pages consume these as-is)

### 4.1 KPI Card
- Base: existing `clay-card`, Level 1 elevation, icon badge (top-left) + label + big figure + caption, unchanged structure.
- **New "headline" variant**: applies `--color-gold-bg` background wash, `--color-gold-border` border, Level 3 elevation, and renders the figure in `--color-gold` instead of the default dark slate. Used once per dashboard, on the single most important KPI (Laba Bersih Akhir).

### 4.2 Tabbed Chart Panel (new component, replaces the stacked-doughnuts column)
- One `clay-card` (Level 1, min-height reserved at `440px` so switching tabs never causes layout jump).
- Tab bar at top: 3 pill buttons using a new `.clay-tab` class (rounded-full, Level 1 at rest, Level 2 + colored text when active — mirrors the existing `.nav-link-active` treatment, reusing the same color per tab: blue for "Arus Kas", amber for "Alokasi Pengeluaran", purple for "Kontribusi Kategori").
- Only the active tab's chart+legend renders in the content area below the tab bar. Filter dropdown (daily/monthly/yearly) shows only inside the "Arus Kas" tab, exactly as today.
- Tab switch animates with a 200ms crossfade (opacity), matching the token system's animation guidance (150–300ms, meaningful motion only).
- **Technical constraint (for the implementation plan):** Chart.js canvases report zero size when their container is `display:none` at chart-creation time. All three charts must be initialized once on page load (or lazily on first tab activation) and shown/hidden via opacity + `pointer-events` (not `display:none`), OR each chart must call `.resize()` immediately after its tab becomes visible. The implementation plan must pick one approach explicitly.

### 4.3 Leaderboard
- Unchanged structure and position (left column, beside the tabbed chart panel).
- Rank-1 row gets the gold accent (background wash + gold rank badge) instead of its current generic styling; ranks 2–3 unchanged.

### 4.4 Low-stock banner, header, branch selector
- Unchanged in this phase — not part of the reported problem, no changes needed.

### 4.5 Sidebar / nav
- Unchanged in this phase (`clay-sidebar`, `.nav-link`) — already consistent; deeper polish (if any) is Phase 2 scope since it's shared across every role's page.

## 5. Dashboard Page Structure (`views/dashboard.ejs`)

Top to bottom, after this redesign:

1. Header row — unchanged.
2. Low-stock banner (conditional) — unchanged.
3. KPI grid, 4 cards — unchanged grid, except the 4th card ("Laba Bersih Akhir") uses the new headline/gold variant.
4. Charts & Leaderboard row — **replaces** the old 3-column "Forms & Graphs" block:
   - `lg:col-span-1`: Leaderboard (unchanged content, gold rank-1 accent).
   - `lg:col-span-3`: Tabbed Chart Panel containing the 3 existing charts (Arus Kas line chart, Alokasi Pengeluaran doughnut, Kontribusi Kategori doughnut) — same Chart.js render functions as today, just switched via tabs instead of being stacked in separate cards.

Net effect: the page drops from 3 stacked chart blocks (one of which contained two charts) to exactly one chart panel visible at a time — removing the single largest contributor to vertical length while keeping every existing chart and its AJAX filter behavior intact.

## 6. Non-goals for this phase

- No changes to any page other than `views/dashboard.ejs` and the shared `public/css/style.css` tokens/components.
- No dark mode.
- No changes to backend controllers, routes, or data — this is a pure front-end/view layer change. `controllers/dashboardController.js` and the `/finance/dashboard` XHR JSON contract stay exactly as they are today.
- No refactor of the duplicated doughnut-chart JS helper functions beyond what's needed to make them work inside the new tab panel — a deeper JS cleanup is not requested and stays out of scope.

## 7. Risks & mitigations

- **Chart.js zero-size-when-hidden issue** — addressed explicitly in §4.2; the implementation plan must pick and document one of the two mitigations.
- **Layout jump between tabs** — mitigated by reserving a fixed min-height on the panel (§4.2).
- **Overusing the gold accent dilutes the "premium" effect** — mitigated by the one-gold-element-per-screen rule (§3).
