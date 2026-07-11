# Kasir/POS Design System Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop the Kasir/POS page (`views/cashier.ejs`) from growing unboundedly downward as the product catalog grows, and bring its remaining flat/plain components up to the full claymorphism standard established in Phase 1 (Dashboard).

**Architecture:** Pure front-end change. Add two new CSS component classes to `public/css/style.css` (reusing Phase 1's existing `.clay-tab`, `.clay-blue/rose/amber`, `.text-gold` tokens as-is), then cap the two unbounded tables in `views/cashier.ejs` with scrollable, sticky-header containers, and swap flat utility classes for clay classes on the category tabs, stock badges, cart item cards, and the checkout total.

**Tech Stack:** EJS templates, hand-written CSS (`public/css/style.css`, plain `<link>`, no build step), vanilla JS (inline `<script>` in `cashier.ejs`).

## Global Constraints

- Spec: `docs/superpowers/specs/2026-07-08-kasir-pos-design-system-redesign.md`.
- Only these files may change: `public/css/style.css`, `views/cashier.ejs`. No other view, controller, or route file.
- No backend/controller/route changes. The `/finance/income` POST contract, IMEI validation rules, and the cart JS functions (`addToCart`, `updateImeiOptions`, `removeFromCart`, `renderCart`, `prepareSubmit`) must keep their current names, signatures, and behavior — only their rendered CSS classes change.
- No structural/layout changes: the 3-column grid (Input & Cart panel | 2-col Inventory table) and the full-width Recent Transactions section below stay in their current positions and order.
- No new CSS needed for category tabs or stock badges — those reuse Phase 1's existing `.clay-tab`, `.clay-tab-active.clay-tab-blue`, `.clay-blue`, `.clay-rose`, `.clay-amber` classes verbatim (already present in `public/css/style.css` from the Phase 1 plan).
- Gold accent (`.text-gold`, new `.clay-total-gold`) is applied to exactly one element on this page: the "Total Tagihan" (cart grand total) row. Do not add gold styling anywhere else on this page.
- No pagination or search/filter added to the Inventory table — scroll-containment (`max-h-[420px] overflow-y-auto`) is the only fix for table length, per the spec's non-goals.
- No automated test suite exists in this repo (`package.json` has no `test` script). Verification for every task in this plan is: (a) the EJS template must still compile with no syntax errors, and (b) grep-based structural assertions confirming the expected markup/CSS landed — the same method used successfully in the Phase 1 (Dashboard) plan.

---

### Task 1: Add `.clay-cart-item` and `.clay-total-gold` CSS components

**Files:**
- Modify: `public/css/style.css` (append after the `DASHBOARD TAB PANELS` block added in Phase 1, which currently ends with `.dash-tab-panel-active { opacity: 1 !important; pointer-events: auto !important; }`, right before the `SIDEBAR & NAVIGATION` comment block)

**Interfaces:**
- Produces: CSS classes `.clay-cart-item`, `.clay-total-gold` — consumed by Task 5.
- Consumes: none (this task only adds new, independent CSS rules).

- [ ] **Step 1: Insert the new CSS block**

Open `public/css/style.css` and find this block (added in the Phase 1 plan):

```css
.dash-tab-panel-active {
    opacity: 1 !important;
    pointer-events: auto !important;
}

/* ============================================================
   SIDEBAR & NAVIGATION — Clean 3D White Clay Sidebar
   ============================================================ */
```

Insert this new block between the two, right after `.dash-tab-panel-active`'s closing `}` and before the `SIDEBAR & NAVIGATION` comment:

```css

/* ============================================================
   KASIR/POS — Cart Item Card & Gold Total (Phase 2)
   ============================================================ */
.clay-cart-item {
    background: #ffffff !important;
    border: 1px solid rgba(255, 255, 255, 0.9) !important;
    border-radius: 14px !important;
    box-shadow:
        inset 1px 1px 3px rgba(255, 255, 255, 0.9),
        inset -1px -1px 3px rgba(100, 116, 139, 0.04),
        2px 4px 10px rgba(100, 116, 139, 0.08) !important;
}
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

- [ ] **Step 2: Verify the file still has balanced braces**

Run:
```bash
node -e "
const fs = require('fs');
const css = fs.readFileSync('public/css/style.css', 'utf8');
const open = (css.match(/\{/g) || []).length;
const close = (css.match(/\}/g) || []).length;
console.log('open:', open, 'close:', close);
if (open !== close) { console.error('MISMATCH'); process.exit(1); }
console.log('OK: braces balanced');
"
```
Expected: `OK: braces balanced`.

- [ ] **Step 3: Verify both new classes are present**

Run:
```bash
grep -c "clay-cart-item\|clay-total-gold" public/css/style.css
```
Expected: `2` or more (each class name appears at least once).

- [ ] **Step 4: Commit**

```bash
git add public/css/style.css
git commit -m "feat(style): add clay-cart-item and clay-total-gold CSS components"
```

---

### Task 2: Cap the Inventory Stock Table and Recent Transactions table with scrollable, sticky-header containers

**Files:**
- Modify: `views/cashier.ejs:120-159` (Inventory Stock Table), `views/cashier.ejs:162-208` (Recent Transactions table)

**Interfaces:**
- Consumes: none (pure Tailwind utility classes, no new CSS).
- Produces: no new IDs or functions — table markup structure only.

- [ ] **Step 1: Cap the Inventory Stock Table**

Find this block in `views/cashier.ejs`:

```html
    <!-- Inventory Stock Table -->
    <div class="lg:col-span-2 clay-card p-6">
        <h3 class="text-xs font-bold mb-4 text-emerald-600 uppercase tracking-wider font-outfit">Persediaan Stok Barang Ritel</h3>
        <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
                <thead>
                    <tr class="border-b-2 border-slate-100 text-slate-400 font-outfit">
                        <th class="pb-3 pl-2">Model iPhone</th>
                        <th class="pb-3">Varian & Warna</th>
                        <th class="pb-3 text-right">Harga Jual Satuan</th>
                        <th class="pb-3 text-center">Sisa Stok</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 text-slate-700">
```

Replace it with:

```html
    <!-- Inventory Stock Table -->
    <div class="lg:col-span-2 clay-card p-6">
        <h3 class="text-xs font-bold mb-4 text-emerald-600 uppercase tracking-wider font-outfit">Persediaan Stok Barang Ritel</h3>
        <div class="max-h-[420px] overflow-y-auto overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
                <thead class="sticky top-0 z-10">
                    <tr class="border-b-2 border-slate-100 text-slate-400 font-outfit">
                        <th class="pb-3 pl-2 bg-white">Model iPhone</th>
                        <th class="pb-3 bg-white">Varian & Warna</th>
                        <th class="pb-3 text-right bg-white">Harga Jual Satuan</th>
                        <th class="pb-3 text-center bg-white">Sisa Stok</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 text-slate-700">
```

(The `</tbody></table></div></div>` closing tags below this block are unchanged — only the opening tags shown above change.)

- [ ] **Step 2: Cap the Recent Transactions table**

Find this block:

```html
    <% if (recentSales.length === 0) { %>
        <p class="text-xs text-slate-400 italic">Belum ada transaksi dalam 15 menit terakhir.</p>
    <% } else { %>
        <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
                <thead class="text-slate-400 border-b-2 border-slate-100">
                    <tr>
                        <th class="p-2">Invoice</th>
                        <th class="p-2">Produk</th>
                        <th class="p-2">Qty</th>
                        <th class="p-2">Total</th>
                        <th class="p-2">Status</th>
                        <th class="p-2 text-center">Aksi</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
```

Replace it with:

```html
    <% if (recentSales.length === 0) { %>
        <p class="text-xs text-slate-400 italic">Belum ada transaksi dalam 15 menit terakhir.</p>
    <% } else { %>
        <div class="max-h-[420px] overflow-y-auto overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
                <thead class="sticky top-0 z-10 text-slate-400 border-b-2 border-slate-100">
                    <tr>
                        <th class="p-2 bg-white">Invoice</th>
                        <th class="p-2 bg-white">Produk</th>
                        <th class="p-2 bg-white">Qty</th>
                        <th class="p-2 bg-white">Total</th>
                        <th class="p-2 bg-white">Status</th>
                        <th class="p-2 text-center bg-white">Aksi</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
```

- [ ] **Step 3: Verify the EJS template still compiles**

Run:
```bash
node -e "
const ejs = require('ejs');
const fs = require('fs');
try {
  ejs.compile(fs.readFileSync('views/cashier.ejs', 'utf8'));
  console.log('OK: cashier.ejs compiles');
} catch (e) {
  console.error('COMPILE ERROR:', e.message);
  process.exit(1);
}
"
```
Expected: `OK: cashier.ejs compiles`.

- [ ] **Step 4: Verify both tables got the scroll-cap treatment**

Run:
```bash
grep -c "max-h-\[420px\] overflow-y-auto overflow-x-auto" views/cashier.ejs
grep -c "sticky top-0" views/cashier.ejs
```
Expected: `2` and `2` (one of each per table).

- [ ] **Step 5: Commit**

```bash
git add views/cashier.ejs
git commit -m "feat(cashier): cap inventory and recent-sales tables with sticky scroll containers"
```

---

### Task 3: Apply clay-tab styling to the product category filter

**Files:**
- Modify: `views/cashier.ejs:30-38` (category tab button markup), `views/cashier.ejs:219-236` (category tab JS click handler)

**Interfaces:**
- Consumes: `.clay-tab`, `.clay-tab-active`, `.clay-tab-blue` from the Phase 1 plan (already present in `public/css/style.css`).
- Produces: no new IDs — the `.pos-category-tab` class and `data-category` attribute (consumed by `updateImeiOptions`'s category-filter logic elsewhere in the file) are unchanged.

- [ ] **Step 1: Replace the category tab button markup**

Find this block:

```html
                    <div id="posCategoryTabs" class="flex flex-wrap gap-2 mb-3">
                        <button type="button" class="pos-category-tab px-3 py-1.5 rounded-full text-xs font-semibold border border-blue-500 bg-blue-500 text-white" data-category="Semua">Semua</button>
                        <% const uniqueCategories = [...new Set(products.map(p => p.category))]; %>
                        <% uniqueCategories.forEach(cat => { %>
                            <button type="button" class="pos-category-tab px-3 py-1.5 rounded-full text-xs font-semibold border border-slate-300 text-slate-600" data-category="<%= cat %>"><%= cat %></button>
                        <% }) %>
                    </div>
```

Replace it with:

```html
                    <div id="posCategoryTabs" class="flex flex-wrap gap-2 mb-3">
                        <button type="button" class="pos-category-tab clay-tab clay-tab-active clay-tab-blue" data-category="Semua">Semua</button>
                        <% const uniqueCategories = [...new Set(products.map(p => p.category))]; %>
                        <% uniqueCategories.forEach(cat => { %>
                            <button type="button" class="pos-category-tab clay-tab" data-category="<%= cat %>"><%= cat %></button>
                        <% }) %>
                    </div>
```

- [ ] **Step 2: Update the JS click handler to toggle the new classes**

Find this block inside the `<script>` tag:

```javascript
    // Filter kategori produk pada dropdown pemilihan lewat tab kategori
    document.querySelectorAll('.pos-category-tab').forEach(tab => {
        tab.addEventListener('click', function() {
            document.querySelectorAll('.pos-category-tab').forEach(t => {
                t.classList.remove('bg-blue-500', 'text-white', 'border-blue-500');
                t.classList.add('border-slate-300', 'text-slate-600');
            });
            this.classList.add('bg-blue-500', 'text-white', 'border-blue-500');
            this.classList.remove('border-slate-300', 'text-slate-600');

            const selectedCategory = this.dataset.category;
```

Replace it with:

```javascript
    // Filter kategori produk pada dropdown pemilihan lewat tab kategori
    document.querySelectorAll('.pos-category-tab').forEach(tab => {
        tab.addEventListener('click', function() {
            document.querySelectorAll('.pos-category-tab').forEach(t => {
                t.classList.remove('clay-tab-active', 'clay-tab-blue');
            });
            this.classList.add('clay-tab-active', 'clay-tab-blue');

            const selectedCategory = this.dataset.category;
```

(The rest of the click handler — the `productSelect.options` filtering logic — is unchanged.)

- [ ] **Step 3: Verify the EJS template still compiles**

Run:
```bash
node -e "
const ejs = require('ejs');
const fs = require('fs');
try {
  ejs.compile(fs.readFileSync('views/cashier.ejs', 'utf8'));
  console.log('OK: cashier.ejs compiles');
} catch (e) {
  console.error('COMPILE ERROR:', e.message);
  process.exit(1);
}
"
```
Expected: `OK: cashier.ejs compiles`.

- [ ] **Step 4: Verify no old flat tab classes remain and the new classes are wired consistently**

Run:
```bash
grep -n "bg-blue-500\|border-slate-300', 'text-slate-600" views/cashier.ejs
grep -c "clay-tab-active', 'clay-tab-blue'" views/cashier.ejs
grep -c "pos-category-tab clay-tab" views/cashier.ejs
```
Expected: first command outputs nothing (empty — old flat classes fully removed); second outputs `1` (the `classList.add` call in the click handler); third outputs `2` (the "Semua" button and the looped category button).

- [ ] **Step 5: Commit**

```bash
git add views/cashier.ejs
git commit -m "feat(cashier): apply clay-tab styling to product category filter"
```

---

### Task 4: Apply clay classes to stock status badges

**Files:**
- Modify: `views/cashier.ejs:144-152`

**Interfaces:**
- Consumes: `.clay-rose`, `.clay-amber`, `.clay-blue` (existing classes already in `public/css/style.css`, unrelated to this plan's new additions).

- [ ] **Step 1: Replace the flat badge classes**

Find this block:

```html
                                <td class="py-3.5 text-center font-outfit">
                                    <% if (prod.stock === 0) { %>
                                        <span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold bg-rose-500/10 text-rose-600 border border-rose-500/20">HABIS</span>
                                    <% } else if (prod.stock <= 2) { %>
                                        <span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold bg-amber-500/10 text-amber-600 border border-amber-500/20"><%= prod.stock %> Unit</span>
                                    <% } else { %>
                                        <span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold bg-blue-500/10 text-blue-600 border border-blue-500/20"><%= prod.stock %> Unit</span>
                                    <% } %>
                                </td>
```

Replace it with:

```html
                                <td class="py-3.5 text-center font-outfit">
                                    <% if (prod.stock === 0) { %>
                                        <span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold clay-rose">HABIS</span>
                                    <% } else if (prod.stock <= 2) { %>
                                        <span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold clay-amber"><%= prod.stock %> Unit</span>
                                    <% } else { %>
                                        <span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold clay-blue"><%= prod.stock %> Unit</span>
                                    <% } %>
                                </td>
```

- [ ] **Step 2: Verify the EJS template still compiles**

Run:
```bash
node -e "
const ejs = require('ejs');
const fs = require('fs');
try {
  ejs.compile(fs.readFileSync('views/cashier.ejs', 'utf8'));
  console.log('OK: cashier.ejs compiles');
} catch (e) {
  console.error('COMPILE ERROR:', e.message);
  process.exit(1);
}
"
```
Expected: `OK: cashier.ejs compiles`.

- [ ] **Step 3: Verify the old flat badge classes are gone and the new ones are present**

Run:
```bash
grep -n "bg-rose-500/10\|bg-amber-500/10\|bg-blue-500/10" views/cashier.ejs
grep -c "clay-rose\">HABIS\|clay-amber\">\|clay-blue\">" views/cashier.ejs
```
Expected: first command outputs nothing (empty); second outputs `3`.

- [ ] **Step 4: Commit**

```bash
git add views/cashier.ejs
git commit -m "feat(cashier): apply clay classes to stock status badges"
```

---

### Task 5: Apply clay-cart-item to cart line items and clay-total-gold to the checkout total

**Files:**
- Modify: `views/cashier.ejs:107-111` (Total Tagihan row), `views/cashier.ejs:374-388` (cart item JS template string inside `renderCart()`)

**Interfaces:**
- Consumes: `.clay-total-gold`, `.clay-cart-item` from Task 1; `.text-gold` (existing Phase 1 class).

- [ ] **Step 1: Wrap the Total Tagihan row in the gold container**

Find this block:

```html
                <!-- Total Summary -->
                <div class="flex justify-between items-center px-2 font-bold text-xs">
                    <span class="text-slate-500">Total Tagihan:</span>
                    <span class="text-emerald-600 font-black text-sm" id="cartTotalPrice">Rp 0</span>
                </div>
```

Replace it with:

```html
                <!-- Total Summary -->
                <div class="clay-total-gold flex justify-between items-center font-bold text-xs">
                    <span class="text-slate-500">Total Tagihan:</span>
                    <span class="text-gold font-black text-sm" id="cartTotalPrice">Rp 0</span>
                </div>
```

- [ ] **Step 2: Update the cart item card classes in `renderCart()`**

Find this block inside the `<script>` tag:

```javascript
            cartList.innerHTML += `
                <div class="flex justify-between items-start bg-white p-3 rounded-xl border border-slate-100 shadow-sm relative group">
```

Replace it with:

```javascript
            cartList.innerHTML += `
                <div class="flex justify-between items-start clay-cart-item p-3 relative group">
```

- [ ] **Step 3: Verify the EJS template still compiles**

Run:
```bash
node -e "
const ejs = require('ejs');
const fs = require('fs');
try {
  ejs.compile(fs.readFileSync('views/cashier.ejs', 'utf8'));
  console.log('OK: cashier.ejs compiles');
} catch (e) {
  console.error('COMPILE ERROR:', e.message);
  process.exit(1);
}
"
```
Expected: `OK: cashier.ejs compiles`.

- [ ] **Step 4: Verify the gold total and cart-item classes landed, and `cartTotalPrice`'s ID is unchanged**

Run:
```bash
grep -c "clay-total-gold" views/cashier.ejs
grep -c "text-gold" views/cashier.ejs
grep -c "clay-cart-item" views/cashier.ejs
grep -c "id=\"cartTotalPrice\"" views/cashier.ejs
```
Expected: `1`, `1`, `1`, `1`.

- [ ] **Step 5: Commit**

```bash
git add views/cashier.ejs
git commit -m "feat(cashier): apply gold accent to checkout total and clay styling to cart items"
```

---

### Task 6: Full-page regression check

**Files:**
- No new file changes — this task only verifies Tasks 1-5 together.

- [ ] **Step 1: Re-verify the whole file compiles cleanly end-to-end, and CSS is balanced**

Run:
```bash
node -e "
const ejs = require('ejs');
const fs = require('fs');
ejs.compile(fs.readFileSync('views/cashier.ejs', 'utf8'));
console.log('OK: cashier.ejs compiles');
"
node -e "
const fs = require('fs');
const css = fs.readFileSync('public/css/style.css', 'utf8');
const open = (css.match(/\{/g) || []).length;
const close = (css.match(/\}/g) || []).length;
if (open !== close) { console.error('CSS brace mismatch'); process.exit(1); }
console.log('OK: style.css braces balanced');
"
```
Expected: both `OK:` lines print, no errors.

- [ ] **Step 2: Confirm no flat/legacy classes remain anywhere on the page**

Run:
```bash
grep -n "bg-rose-500/10\|bg-amber-500/10\|bg-blue-500/10\|bg-blue-500', 'text-white', 'border-blue-500" views/cashier.ejs
```
Expected: no output (empty).

- [ ] **Step 3: Confirm exactly one gold element on the page**

Run:
```bash
grep -o "clay-total-gold" views/cashier.ejs | wc -l
grep -o "text-gold" views/cashier.ejs | wc -l
```
Expected: `1` and `1`.

- [ ] **Step 4: Confirm both tables are scroll-capped and the cart/IMEI JS functions are untouched by name**

Run:
```bash
grep -c "max-h-\[420px\]" views/cashier.ejs
grep -c "function addToCart()\|function updateImeiOptions()\|function removeFromCart(index)\|function renderCart()\|function prepareSubmit(event)" views/cashier.ejs
```
Expected: `2` and `5` (all five original function signatures present, unchanged).

- [ ] **Step 5: Manual visual check (requires a running dev server and a logged-in cashier/owner session — note the result in the task report but do not block commit on it if credentials are unavailable in this environment)**

If the app is running and a login is available, open the Kasir/POS page and confirm:
- Category tabs render as soft clay pills; clicking one switches the active pill to the blue clay-active style and correctly filters the product dropdown (unchanged behavior).
- Stock badges (HABIS / low-stock / normal) render with soft clay shadows instead of flat color chips.
- Adding items to the cart renders each line item as a soft white clay card (no more flat border+shadow-sm look).
- "Total Tagihan" sits inside a soft gold-tinted box with the total figure in gold text.
- With more products than fit in ~420px, the Inventory Stock Table scrolls internally with its header staying visible (sticky), instead of pushing the whole page down.
- Checkout (`addToCart` → cart populates → submit) still works end-to-end with no console errors.

If no login is available in this environment, skip this step and report it as unverified in the task report — do not treat it as a blocking failure of this task.

- [ ] **Step 6: No commit needed for this task** (verification-only; nothing to stage).
