# Kasir/POS Design System Redesign — Spec

**Status:** Approved by user, ready for implementation planning.
**Phase:** 2 of N (Design System rollout — Kasir/POS page). Builds on the design tokens/components established in Phase 1 (`docs/superpowers/specs/2026-07-08-dashboard-design-system-redesign.md`). Rollout to remaining pages/roles — Produk, Karyawan, Supplier, Support, Returns, Logs, Billing, Super Admin — stays out of scope and becomes its own future cycle.

## 1. Problem

User feedback (verbatim, informal): current Kasir/POS page visual is still not good enough — as more products are listed, the "Persediaan Stok Barang Ritel" (Retail Stock Inventory) table pushes the page further and further down ("semakin banyak barang di turun ke bawah"), same root-cause pattern as the Dashboard's Phase 1 problem. User wants it as professional, polished, and sophisticated as possible, and explicitly delegated all remaining visual/detail decisions to the implementer ("gue minta lo disen dan pilih sendiri" — you design and choose yourself).

Root cause: `views/cashier.ejs`'s Inventory Stock Table has no height cap or scroll container — it renders every product in `products` as a `<tr>`, so page length grows linearly with catalog size. Secondarily, several components on this page still use flat/plain Tailwind utility styling instead of the claymorphism system already established in Phase 1, which stands out now that the Dashboard is fully clay.

## 2. Decisions (locked)

- **Layout fix:** cap the Inventory Stock Table's visible height and make it internally scrollable with a sticky header, instead of letting it grow the page. Apply the same treatment to the "Transaksi Saya (15 Menit Terakhir)" table for consistency (it's time-bounded but can still get long during a busy shift).
- **Category tabs:** reuse the existing `.clay-tab` component from Phase 1 (no new CSS) for the product category filter row. Since categories are dynamic (derived from `products.map(p => p.category)`, not a fixed semantic set like the Dashboard's 3 chart tabs), all tabs share one consistent active-state color (blue, via `.clay-tab-active.clay-tab-blue`) rather than per-tab distinct colors.
- **Stock status badges:** replace the flat opacity-based pills (`bg-rose-500/10 text-rose-600 border border-rose-500/20`, etc.) with the existing `.clay-rose` / `.clay-amber` / `.clay-blue` classes already defined in `public/css/style.css` (used today for buttons/cards) — applied directly to the badge `<span>` alongside its existing sizing utility classes (`inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold`). No new CSS needed; this is pure reuse.
- **Cart item cards:** the per-item cards rendered by `renderCart()`'s JS template string currently use `bg-white p-3 rounded-xl border border-slate-100 shadow-sm`. Upgrade to a new lightweight clay treatment (see §3) so they don't look flat next to the surrounding `clay-card` panel — but keep it subtle since these render/re-render frequently as the cashier adds items (no heavy hover-lift animation needed here, just a resting soft shadow).
- **Gold headline accent:** apply the Phase 1 gold accent (`--color-gold` family) to exactly one element on this page — the "Total Tagihan" (cart grand total) figure and its container in the checkout form, since it's the single most important number a cashier looks at before submitting a sale. This is the page's one-gold-element allowance, matching the Phase 1 rule (one headline metric per screen).
- **No structural changes:** the 3-column grid (Input & Cart panel | 2-col Inventory table) and the full-width Recent Transactions section below stay in their current positions. No new sections, no removed sections.

## 3. Design Tokens & New Components

All values are additions to `public/css/style.css`, on top of the Phase 1 tokens (unchanged): `--color-gold` (`#B7862B`), `--color-gold-bg` (`#FEF9EC`), `--color-gold-border` (`#F0DFB4`), `.clay-tab` family, `.clay-blue/rose/amber` base classes.

**New: `.clay-cart-item`** (subtle resting clay card for cart line items, no hover-lift since these appear/disappear rapidly during checkout):
```css
.clay-cart-item {
    background: #ffffff !important;
    border: 1px solid rgba(255, 255, 255, 0.9) !important;
    border-radius: 14px !important;
    box-shadow:
        inset 1px 1px 3px rgba(255, 255, 255, 0.9),
        inset -1px -1px 3px rgba(100, 116, 139, 0.04),
        2px 4px 10px rgba(100, 116, 139, 0.08) !important;
}
```

**New: `.clay-total-gold`** (the cart grand-total container — headline metric wrapper):
```css
.clay-total-gold {
    background: linear-gradient(135deg, #FEF9EC 0%, #ffffff 70%) !important;
    border: 1.5px solid #F0DFB4 !important;
    border-radius: 16px !important;
    box-shadow:
        inset 2px 2px 4px rgba(255, 255, 255, 1),
        inset -2px -2px 4px rgba(183, 134, 43, 0.06),
        4px 8px 20px rgba(183, 134, 43, 0.14) !important;
    padding: 12px 16px !important;
}
```
The total figure text itself uses the existing `.text-gold` class from Phase 1 (`color: #B7862B`).

**Existing, reused as-is (no changes needed):** `.clay-tab`, `.clay-tab-active.clay-tab-blue`, `.clay-blue`, `.clay-rose`, `.clay-amber`.

## 4. Component Patterns

### 4.1 Scrollable Data Table (new pattern, replaces unbounded tables)
- Wrap the table's `<div class="overflow-x-auto">` in an outer container with `max-height: 420px` and `overflow-y: auto`.
- The `<thead>` gets `sticky top-0 bg-white z-10` (with a subtle bottom border) so column headers stay visible while scrolling through many rows.
- Applies to: Inventory Stock Table (`Persediaan Stok Barang Ritel`) and Recent Transactions table (`Transaksi Saya`).
- This is the Kasir-page equivalent of the Dashboard's tabbed panel — both solve "content that grows unboundedly pushes the page down" by capping height and containing scroll internally instead of letting the page grow.

### 4.2 Category Tab Bar
- Existing `#posCategoryTabs` button loop keeps its structure and `data-category` attributes (JS filtering logic in `addToCart`/`updateImeiOptions` is untouched — only the visual classes on the buttons change).
- Base class: `clay-tab`. Active tab additionally gets `clay-tab-active clay-tab-blue`. The existing inline `onclick`/JS listener that toggles active state must toggle these same two classes instead of the current ad-hoc `bg-blue-500 text-white border-blue-500` / `border-slate-300 text-slate-600` swap.

### 4.3 Stock Status Badge
- Same 3-state logic (`stock === 0` → habis, `stock <= 2` → menipis, else → normal), same sizing/text utility classes, only the color-treatment classes change: `bg-rose-500/10 text-rose-600 border border-rose-500/20` → `clay-rose`; `bg-amber-500/10 text-amber-600 border border-amber-500/20` → `clay-amber`; `bg-blue-500/10 text-blue-600 border border-blue-500/20` → `clay-blue`.

### 4.4 Cart Item Card
- The JS template string in `renderCart()` swaps `bg-white p-3 rounded-xl border border-slate-100 shadow-sm` for `clay-cart-item p-3`.

### 4.5 Total Tagihan (Headline Gold)
- Wrap the existing "Total Tagihan" row (`<div class="flex justify-between items-center px-2 font-bold text-xs">`) in a `.clay-total-gold` container (replacing the plain `px-2` padding), and change the total figure's class from `text-emerald-600` to `text-gold`.

## 5. Kasir/POS Page Structure (`views/cashier.ejs`)

No structural/positional changes — only the internal treatment of existing pieces changes:

1. Employee welcome header + "Sistem Kasir Aktif" badge — unchanged.
2. 3-column grid:
   - Col 1: Input & Cart panel — category tabs get clay-tab treatment, cart items get `.clay-cart-item`, Total Tagihan gets `.clay-total-gold` + `.text-gold`.
   - Col 2-3: Inventory Stock Table — wrapped in the new scrollable container (§4.1), stock badges get clay treatment (§4.3).
3. Recent Transactions table — wrapped in the same scrollable container pattern (§4.1).

## 6. Non-goals for this phase

- No changes to any page other than `views/cashier.ejs` and `public/css/style.css` tokens.
- No changes to backend controllers/routes/data — this is a pure front-end/view layer change. The cart JS logic (`addToCart`, `updateImeiOptions`, `renderCart`, `prepareSubmit`), the `/finance/income` POST contract, and the IMEI-tracking validation rules stay exactly as they are today.
- No pagination or search/filter added to the Inventory table beyond the existing category tabs — scroll-containment is the only fix for table length, per YAGNI (a search box is not something the user asked for).
- No dark mode.

## 7. Risks & mitigations

- **Sticky `<thead>` inside a scroll container needs `background` set explicitly** (a sticky element without its own opaque background lets table body rows show through underneath it while scrolling) — mitigated by the `bg-white` class specified in §4.1.
- **Changing category-tab active-state classes could break the existing JS toggle logic** (`updateImeiOptions`/category filter listener currently swaps Tailwind color classes) — the implementation plan must update that JS to toggle `clay-tab-active clay-tab-blue` instead of the old class list, and must verify the category filter still works after the change.
- **Overusing gold** — mitigated by the one-gold-element-per-screen rule (Total Tagihan only), consistent with Phase 1.
