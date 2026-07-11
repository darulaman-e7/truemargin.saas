# Dashboard Design System & Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign `views/dashboard.ejs` so its charts stop stacking vertically (replaced by a tabbed chart panel) and add a "gold" premium accent to the single most important KPI and the leaderboard's #1 rank, per the approved spec.

**Architecture:** Pure front-end change. Add new CSS component classes to the existing hand-written `public/css/style.css` (loaded directly, no build step), then restructure the relevant HTML block in `views/dashboard.ejs` to use them, then add one small vanilla-JS tab-switch function to the page's existing inline `<script>` block. No backend, route, or controller changes.

**Tech Stack:** EJS templates, hand-written CSS (`public/css/style.css`, plain `<link>`, not part of the Tailwind build), vanilla JS, Chart.js (already loaded, unchanged).

## Global Constraints

- Spec: `docs/superpowers/specs/2026-07-08-dashboard-design-system-redesign.md`.
- Only these files may change: `public/css/style.css`, `views/dashboard.ejs`. No other view, controller, or route file.
- No backend/controller/route changes. `controllers/dashboardController.js` and the `/finance/dashboard` XHR JSON contract (`chartData`, `expenseBreakdown`, `categoryBreakdown` fields returned by `loadFilteredChart()`'s fetch) must stay byte-for-byte the same — only how the returned data is *displayed* changes.
- No dark mode.
- Gold accent (`--color-gold` family: `#B7862B` text, `#FEF9EC` background, `#F0DFB4` border) is applied to exactly two elements on the Dashboard and nowhere else: the "Laba Bersih Akhir" KPI card (headline variant) and the leaderboard's rank-1 row/badge.
- Chart canvases must never sit behind a `display:none` ancestor at any point (including on initial page load) — Chart.js reads zero width/height from a `display:none` ancestor and renders broken/invisible charts. Inactive tabs are hidden with `opacity:0; pointer-events:none;` on an absolutely-positioned panel, never `display:none` or the Tailwind `hidden` class.
- Existing chart render functions (`renderChartInstance`, `renderDoughnutChartInstance`, `renderCategorySalesChart`) and `loadFilteredChart()` must keep their current names, signatures, and canvas IDs (`tradingFinansialChart`, `expenseCategoryChart`, `categorySalesChart`) unchanged — only the markup wrapping those canvases changes.
- No automated test suite exists in this repo (`package.json` has no `test` script). Verification for every task in this plan is: (a) the EJS template must still compile with no syntax errors, and (b) grep-based structural assertions confirming the expected markup/CSS landed. This is the project's actual test cycle for view-layer changes — do not invent a test framework that doesn't exist.

---

### Task 1: Add design tokens & new CSS components to `public/css/style.css`

**Files:**
- Modify: `public/css/style.css` (append after the `.clay-purple:hover` block, which currently ends at line 219, and before the `SIDEBAR & NAVIGATION` comment block)

**Interfaces:**
- Produces: CSS classes `.clay-card-gold`, `.text-gold`, `.bg-gold-badge`, `.rank-gold-row`, `.clay-tab`, `.clay-tab-blue`, `.clay-tab-amber`, `.clay-tab-purple`, `.clay-tab-active`, `.dash-tab-panel`, `.dash-tab-panel-active` — consumed by Tasks 2, 3, 4.

- [ ] **Step 1: Insert the new CSS block**

Open `public/css/style.css` and find this existing block (ends around line 219):

```css
.clay-purple:hover {
    background: #f3e8ff !important;
    border-color: #e9d5ff !important;
    color: #7e22ce !important;
    box-shadow:
        inset 3px 3px 6px rgba(255, 255, 255, 1),
        inset -3px -3px 6px rgba(107, 33, 168, 0.12),
        4px 6px 12px rgba(168, 85, 247, 0.12),
        8px 16px 32px rgba(168, 85, 247, 0.18) !important;
    transform: translateY(-1px) !important;
}
```

Immediately after that closing `}`, insert this new block (before the `SIDEBAR & NAVIGATION` section comment):

```css

/* ============================================================
   GOLD PREMIUM ACCENT — Headline KPI & Rank #1 Highlight
   ============================================================ */
.clay-card-gold {
    background: linear-gradient(180deg, #FEF9EC 0%, #ffffff 65%) !important;
    border: 1.5px solid #F0DFB4 !important;
    border-radius: 24px !important;
    box-shadow:
        inset 3px 3px 6px rgba(255, 255, 255, 1),
        inset -3px -3px 6px rgba(183, 134, 43, 0.06),
        8px 12px 28px rgba(183, 134, 43, 0.12),
        16px 32px 56px rgba(183, 134, 43, 0.16) !important;
    transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1) !important;
    cursor: default;
}
.clay-card-gold:hover {
    transform: translateY(-2px) !important;
    box-shadow:
        inset 4px 4px 8px rgba(255, 255, 255, 1),
        inset -4px -4px 8px rgba(183, 134, 43, 0.08),
        10px 16px 32px rgba(183, 134, 43, 0.16),
        20px 40px 64px rgba(183, 134, 43, 0.2) !important;
}
.text-gold {
    color: #B7862B !important;
}
.bg-gold-badge {
    background: #FEF9EC !important;
    color: #B7862B !important;
    border: 1px solid #F0DFB4 !important;
}
.rank-gold-row {
    background: #FEF9EC !important;
    border: 1px solid #F0DFB4 !important;
}

/* ============================================================
   TABS — Dashboard Chart Panel Switcher
   ============================================================ */
.clay-tab {
    border-radius: 9999px !important;
    padding: 8px 16px !important;
    font-size: 12px !important;
    font-weight: 700 !important;
    font-family: 'Plus Jakarta Sans', sans-serif !important;
    background: #f8fafc !important;
    color: #64748b !important;
    border: 1.5px solid #e2e8f0 !important;
    cursor: pointer !important;
    transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1) !important;
    box-shadow:
        inset 1px 1px 3px rgba(255, 255, 255, 0.8),
        inset -1px -1px 3px rgba(0, 0, 0, 0.02) !important;
}
.clay-tab:hover {
    color: #334155 !important;
}
.clay-tab-active.clay-tab-blue {
    background: #e0f2fe !important;
    border-color: #bae6fd !important;
    color: #0369a1 !important;
    box-shadow:
        inset 2px 2px 4px rgba(255, 255, 255, 0.8),
        inset -1px -1px 3px rgba(14, 165, 233, 0.08),
        2px 4px 8px rgba(14, 165, 233, 0.1) !important;
}
.clay-tab-active.clay-tab-amber {
    background: #fef3c7 !important;
    border-color: #fde68a !important;
    color: #b45309 !important;
    box-shadow:
        inset 2px 2px 4px rgba(255, 255, 255, 0.8),
        inset -1px -1px 3px rgba(180, 83, 9, 0.08),
        2px 4px 8px rgba(245, 158, 11, 0.1) !important;
}
.clay-tab-active.clay-tab-purple {
    background: #f3e8ff !important;
    border-color: #e9d5ff !important;
    color: #7e22ce !important;
    box-shadow:
        inset 2px 2px 4px rgba(255, 255, 255, 0.8),
        inset -1px -1px 3px rgba(107, 33, 168, 0.08),
        2px 4px 8px rgba(168, 85, 247, 0.1) !important;
}

/* ============================================================
   DASHBOARD TAB PANELS — stacked, fixed-height, crossfade
   ============================================================ */
.dash-tab-panel {
    position: absolute !important;
    inset: 0 !important;
    opacity: 0 !important;
    pointer-events: none !important;
    overflow-y: auto !important;
    transition: opacity 0.2s ease !important;
}
.dash-tab-panel-active {
    opacity: 1 !important;
    pointer-events: auto !important;
}
```

- [ ] **Step 2: Verify the file still has balanced braces (catches a missed/extra `}`)**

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
Expected: `OK: braces balanced` (open and close counts equal).

- [ ] **Step 3: Verify all new classes are present**

Run:
```bash
grep -c "clay-card-gold\|text-gold\|bg-gold-badge\|rank-gold-row\|clay-tab\|dash-tab-panel" public/css/style.css
```
Expected: a number greater than 10 (each class name appears at least once, several appear multiple times across base/hover/active rules).

- [ ] **Step 4: Commit**

```bash
git add public/css/style.css
git commit -m "feat(style): add gold accent and tabbed-panel CSS components"
```

---

### Task 2: Apply the gold headline KPI variant and leaderboard rank-1 highlight

**Files:**
- Modify: `views/dashboard.ejs:114-126` (Net Profit Metric card), `views/dashboard.ejs:150-166` (leaderboard row loop)

**Interfaces:**
- Consumes: `.clay-card-gold`, `.text-gold`, `.bg-gold-badge`, `.rank-gold-row` from Task 1.

- [ ] **Step 1: Replace the Net Profit Metric card**

Find this block in `views/dashboard.ejs` (lines 114-126):

```html
    <!-- Net Profit Metric -->
    <div class="clay-card p-5 flex flex-col justify-between group hover:scale-[1.02] duration-200">
        <div class="mb-4">
            <div class="flex justify-between items-start mb-3">
                <span class="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-outfit">Laba Bersih Akhir</span>
                <span class="p-2 bg-amber-100 text-amber-700 rounded-xl border border-amber-200 shadow-sm">
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-4.5 w-4.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                </span>
            </div>
            <h3 class="text-xl font-black text-amber-600 font-outfit">Rp <%= summary.netProfit.toLocaleString('id-ID') %></h3>
        </div>
        <p class="text-[10px] text-slate-400 border-t border-slate-100 pt-2 font-medium">Laba bersih dikurangi operasional</p>
    </div>
```

Replace it with:

```html
    <!-- Net Profit Metric (Premium Headline KPI) -->
    <div class="clay-card-gold p-5 flex flex-col justify-between group hover:scale-[1.02] duration-200">
        <div class="mb-4">
            <div class="flex justify-between items-start mb-3">
                <span class="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-outfit">Laba Bersih Akhir</span>
                <span class="p-2 bg-gold-badge rounded-xl shadow-sm">
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-4.5 w-4.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                </span>
            </div>
            <h3 class="text-xl font-black text-gold font-outfit">Rp <%= summary.netProfit.toLocaleString('id-ID') %></h3>
        </div>
        <p class="text-[10px] text-slate-400 border-t border-slate-100 pt-2 font-medium">Laba bersih dikurangi operasional</p>
    </div>
```

- [ ] **Step 2: Highlight rank-1 in the leaderboard**

Find this block (lines 150-166):

```html
                    <% sortedSales.forEach((emp, index) => { %>
                        <div class="flex items-center justify-between p-2.5 bg-slate-50/50 border border-slate-100 rounded-xl">
                            <div class="flex items-center gap-2">
                                <span class="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black font-outfit <%= index === 0 ? 'bg-amber-100 text-amber-700' : (index === 1 ? 'bg-slate-200 text-slate-700' : 'bg-orange-100 text-orange-700') %>">
                                    <%= index + 1 %>
                                </span>
                                <div>
                                    <p class="font-bold text-slate-800 text-[10px] font-outfit leading-tight"><%= emp.name %></p>
                                    <p class="text-slate-400 text-[9px] font-medium"><%= emp.position %></p>
                                </div>
                            </div>
                            <div class="text-right">
                                <p class="font-black text-[10px] text-emerald-600 font-outfit">Rp <%= emp.commission_earnings.toLocaleString('id-ID') %></p>
                                <p class="text-[8px] text-slate-400 font-bold uppercase tracking-wider">Komisi</p>
                            </div>
                        </div>
                    <% }) %>
```

Replace it with:

```html
                    <% sortedSales.forEach((emp, index) => { %>
                        <div class="flex items-center justify-between p-2.5 rounded-xl <%= index === 0 ? 'rank-gold-row' : 'bg-slate-50/50 border border-slate-100' %>">
                            <div class="flex items-center gap-2">
                                <span class="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black font-outfit <%= index === 0 ? 'bg-gold-badge' : (index === 1 ? 'bg-slate-200 text-slate-700' : 'bg-orange-100 text-orange-700') %>">
                                    <%= index + 1 %>
                                </span>
                                <div>
                                    <p class="font-bold text-slate-800 text-[10px] font-outfit leading-tight"><%= emp.name %></p>
                                    <p class="text-slate-400 text-[9px] font-medium"><%= emp.position %></p>
                                </div>
                            </div>
                            <div class="text-right">
                                <p class="font-black text-[10px] text-emerald-600 font-outfit">Rp <%= emp.commission_earnings.toLocaleString('id-ID') %></p>
                                <p class="text-[8px] text-slate-400 font-bold uppercase tracking-wider">Komisi</p>
                            </div>
                        </div>
                    <% }) %>
```

- [ ] **Step 3: Verify the EJS template still compiles**

Run:
```bash
node -e "
const ejs = require('ejs');
const fs = require('fs');
try {
  ejs.compile(fs.readFileSync('views/dashboard.ejs', 'utf8'));
  console.log('OK: dashboard.ejs compiles');
} catch (e) {
  console.error('COMPILE ERROR:', e.message);
  process.exit(1);
}
"
```
Expected: `OK: dashboard.ejs compiles`.

- [ ] **Step 4: Verify the gold classes landed in the right places**

Run:
```bash
grep -n "clay-card-gold\|bg-gold-badge\|text-gold\|rank-gold-row" views/dashboard.ejs
```
Expected output: 4 matching lines — one `clay-card-gold` on the Net Profit card div, one `bg-gold-badge` on its icon span, one `text-gold` on its `<h3>`, and one `bg-gold-badge`/`rank-gold-row` pair inside the leaderboard's `sortedSales.forEach` block (the conditional `<%= index === 0 ? ... %>` expressions count as matches).

- [ ] **Step 5: Commit**

```bash
git add views/dashboard.ejs
git commit -m "feat(dashboard): apply gold headline KPI and leaderboard rank-1 accent"
```

---

### Task 3: Replace the stacked chart columns with a single tabbed chart panel

**Files:**
- Modify: `views/dashboard.ejs:172-217` (the "Chart Analytics Container" and "Expense Breakdown Chart" divs, which sit inside the "Forms & Graphs Layout" grid from Task 2's edits)

**Interfaces:**
- Consumes: `.clay-tab`, `.clay-tab-blue/amber/purple`, `.clay-tab-active`, `.dash-tab-panel`, `.dash-tab-panel-active` from Task 1.
- Produces: element IDs `tabPanelArus`, `tabPanelPengeluaran`, `tabPanelKategori`, `tradingFilterWrap` — consumed by Task 4's JS. Canvas IDs `tradingFinansialChart`, `expenseCategoryChart`, `categorySalesChart` are unchanged from the current template (Task 4's existing render functions target these same IDs).

- [ ] **Step 1: Replace the two chart column divs with one tabbed panel**

Find this block (lines 172-217, the two `<div class="lg:col-span-2 ...">` / `<div class="lg:col-span-1 clay-card ...">` chart columns that follow the Sales Leaderboard column):

```html
    <!-- Chart Analytics Container (White Clay) -->
    <div class="lg:col-span-2 clay-card p-6 flex flex-col justify-between h-full min-h-[380px]">
        <div class="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
            <div>
                <h3 class="text-xs font-bold text-slate-800 uppercase tracking-wider font-outfit">Grafik Arus Keuangan</h3>
                <p class="text-slate-400 text-[10px] font-medium mt-0.5">Perbandingan Omset Penjualan Ritel vs Pengeluaran Biaya Toko.</p>
            </div>
            
            <div class="bg-white border-2 border-slate-100 rounded-xl px-3 py-1 shadow-sm">
                <select id="timeFilterSelect" onchange="loadFilteredChart()" class="bg-transparent text-slate-600 text-xs font-bold focus:outline-none cursor-pointer">
                    <option value="daily" <%= typeof currentFilter !== 'undefined' && currentFilter == 'daily' ? 'selected' : '' %>>Filter: Harian</option>
                    <option value="monthly" <%= typeof currentFilter !== 'undefined' && currentFilter == 'monthly' ? 'selected' : '' %>>Filter: Bulanan</option>
                    <option value="yearly" <%= typeof currentFilter !== 'undefined' && currentFilter == 'yearly' ? 'selected' : '' %>>Filter: Tahunan</option>
                </select>
            </div>
        </div>

        <div class="flex-grow w-full h-[260px] relative">
            <canvas id="tradingFinansialChart"></canvas>
        </div>
    </div>

    <!-- Expense Breakdown Chart (White Clay) -->
    <div class="lg:col-span-1 clay-card p-6 flex flex-col justify-between h-full min-h-[380px]">
        <div class="border-b border-slate-100 pb-4 mb-4">
            <h3 class="text-xs font-bold text-slate-800 uppercase tracking-wider font-outfit">Alokasi Pengeluaran</h3>
            <p class="text-slate-400 text-[10px] font-medium mt-0.5">Distribusi biaya operasional berdasarkan kategori.</p>
        </div>

        <div class="flex-grow w-full h-[210px] relative flex items-center justify-center">
            <canvas id="expenseCategoryChart"></canvas>
        </div>

        <div id="expenseLegend" class="flex flex-wrap gap-2 justify-center pt-3 text-[9px] font-bold text-slate-500">
            <!-- Custom Legends populated by JS -->
        </div>

        <div class="mt-6">
            <h3 class="text-sm font-bold text-slate-700 mb-2">Kontribusi Penjualan per Kategori</h3>
            <div class="w-full h-[180px] relative">
                <canvas id="categorySalesChart"></canvas>
            </div>
            <div id="categorySalesLegend" class="mt-3 flex flex-wrap gap-2"></div>
        </div>
    </div>
```

Replace it with:

```html
    <!-- Tabbed Chart Panel: Arus Kas / Pengeluaran / Kategori (White Clay) -->
    <div class="lg:col-span-3 clay-card p-6 flex flex-col" style="min-height:460px">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 mb-4">
            <div>
                <h3 class="text-xs font-bold text-slate-800 uppercase tracking-wider font-outfit">Analitik Grafik Keuangan</h3>
                <div class="flex items-center gap-2 mt-2.5">
                    <button type="button" class="clay-tab clay-tab-blue clay-tab-active" data-tab="arus" onclick="switchDashboardTab('arus')">Arus Kas</button>
                    <button type="button" class="clay-tab clay-tab-amber" data-tab="pengeluaran" onclick="switchDashboardTab('pengeluaran')">Pengeluaran</button>
                    <button type="button" class="clay-tab clay-tab-purple" data-tab="kategori" onclick="switchDashboardTab('kategori')">Kategori</button>
                </div>
            </div>

            <div id="tradingFilterWrap" class="bg-white border-2 border-slate-100 rounded-xl px-3 py-1 shadow-sm">
                <select id="timeFilterSelect" onchange="loadFilteredChart()" class="bg-transparent text-slate-600 text-xs font-bold focus:outline-none cursor-pointer">
                    <option value="daily" <%= typeof currentFilter !== 'undefined' && currentFilter == 'daily' ? 'selected' : '' %>>Filter: Harian</option>
                    <option value="monthly" <%= typeof currentFilter !== 'undefined' && currentFilter == 'monthly' ? 'selected' : '' %>>Filter: Bulanan</option>
                    <option value="yearly" <%= typeof currentFilter !== 'undefined' && currentFilter == 'yearly' ? 'selected' : '' %>>Filter: Tahunan</option>
                </select>
            </div>
        </div>

        <div class="relative flex-grow" style="height:360px">
            <!-- Arus Kas -->
            <div id="tabPanelArus" class="dash-tab-panel dash-tab-panel-active">
                <p class="text-slate-400 text-[10px] font-medium mb-2">Perbandingan Omset Penjualan Ritel vs Pengeluaran Biaya Toko.</p>
                <div class="w-full h-[300px] relative">
                    <canvas id="tradingFinansialChart"></canvas>
                </div>
            </div>

            <!-- Alokasi Pengeluaran -->
            <div id="tabPanelPengeluaran" class="dash-tab-panel">
                <p class="text-slate-400 text-[10px] font-medium mb-2">Distribusi biaya operasional berdasarkan kategori.</p>
                <div class="w-full h-[230px] relative flex items-center justify-center">
                    <canvas id="expenseCategoryChart"></canvas>
                </div>
                <div id="expenseLegend" class="flex flex-wrap gap-2 justify-center pt-3 text-[9px] font-bold text-slate-500">
                    <!-- Custom Legends populated by JS -->
                </div>
            </div>

            <!-- Kontribusi Penjualan per Kategori -->
            <div id="tabPanelKategori" class="dash-tab-panel">
                <p class="text-slate-400 text-[10px] font-medium mb-2">Kontribusi penjualan tiap kategori produk.</p>
                <div class="w-full h-[230px] relative flex items-center justify-center">
                    <canvas id="categorySalesChart"></canvas>
                </div>
                <div id="categorySalesLegend" class="flex flex-wrap gap-2 justify-center pt-3"></div>
            </div>
        </div>
    </div>
```

- [ ] **Step 2: Verify the EJS template still compiles**

Run:
```bash
node -e "
const ejs = require('ejs');
const fs = require('fs');
try {
  ejs.compile(fs.readFileSync('views/dashboard.ejs', 'utf8'));
  console.log('OK: dashboard.ejs compiles');
} catch (e) {
  console.error('COMPILE ERROR:', e.message);
  process.exit(1);
}
"
```
Expected: `OK: dashboard.ejs compiles`.

- [ ] **Step 3: Verify exactly one grid column definition remains for the chart area, and all 3 canvases + all 3 tab buttons are present**

Run:
```bash
grep -c "lg:col-span-3 clay-card" views/dashboard.ejs
grep -c "id=\"tabPanelArus\"\|id=\"tabPanelPengeluaran\"\|id=\"tabPanelKategori\"" views/dashboard.ejs
grep -c "canvas id=\"tradingFinansialChart\"\|canvas id=\"expenseCategoryChart\"\|canvas id=\"categorySalesChart\"" views/dashboard.ejs
grep -c "onclick=\"switchDashboardTab(" views/dashboard.ejs
```
Expected: `1`, `3`, `3`, `3` respectively.

- [ ] **Step 4: Verify no `display:none`/`hidden` class was used on the new tab panels (would break Chart.js sizing)**

Run:
```bash
grep -n "tabPanelArus\|tabPanelPengeluaran\|tabPanelKategori" views/dashboard.ejs | grep -i "hidden\b"
```
Expected: no output (empty result — none of the three panel divs use the `hidden` class).

- [ ] **Step 5: Commit**

```bash
git add views/dashboard.ejs
git commit -m "feat(dashboard): replace stacked chart columns with tabbed chart panel"
```

---

### Task 4: Wire up the tab-switch behavior in JS

**Files:**
- Modify: `views/dashboard.ejs` — inside the existing `<script>` block (currently lines 221-577), add a new function and one small call inside `DOMContentLoaded`

**Interfaces:**
- Consumes: element IDs `tabPanelArus`, `tabPanelPengeluaran`, `tabPanelKategori`, `tradingFilterWrap`, and button `data-tab` attributes from Task 3.
- Produces: global function `switchDashboardTab(tab)` — bound to each tab button's `onclick` in Task 3's markup (already wired there; this task supplies the function body).

- [ ] **Step 1: Add the `switchDashboardTab` function**

Find this line inside the `<script>` block:

```javascript
    // Penutupan Welcome Modal
    function closeWelcome() {
```

Insert this new function immediately **before** that `closeWelcome` function:

```javascript
    // Perpindahan Tab Panel Grafik Dashboard (Arus Kas / Pengeluaran / Kategori)
    function switchDashboardTab(tab) {
        const panelIds = { arus: 'tabPanelArus', pengeluaran: 'tabPanelPengeluaran', kategori: 'tabPanelKategori' };
        Object.keys(panelIds).forEach(function (key) {
            const panel = document.getElementById(panelIds[key]);
            if (panel) panel.classList.toggle('dash-tab-panel-active', key === tab);
        });
        document.querySelectorAll('.clay-tab').forEach(function (btn) {
            btn.classList.toggle('clay-tab-active', btn.getAttribute('data-tab') === tab);
        });
        const filterWrap = document.getElementById('tradingFilterWrap');
        if (filterWrap) filterWrap.style.display = (tab === 'arus') ? '' : 'none';
    }

```

- [ ] **Step 2: Verify the EJS template still compiles**

Run:
```bash
node -e "
const ejs = require('ejs');
const fs = require('fs');
try {
  ejs.compile(fs.readFileSync('views/dashboard.ejs', 'utf8'));
  console.log('OK: dashboard.ejs compiles');
} catch (e) {
  console.error('COMPILE ERROR:', e.message);
  process.exit(1);
}
"
```
Expected: `OK: dashboard.ejs compiles`.

- [ ] **Step 3: Verify the function is defined exactly once and matches the calls added in Task 3**

Run:
```bash
grep -c "function switchDashboardTab(tab)" views/dashboard.ejs
grep -c "onclick=\"switchDashboardTab(" views/dashboard.ejs
```
Expected: `1` and `3`.

- [ ] **Step 4: Sanity-check the function body with a standalone Node run (DOM-free logic check)**

This confirms the panel-id mapping object has no typos against the IDs produced in Task 3.

Run:
```bash
node -e "
const fs = require('fs');
const src = fs.readFileSync('views/dashboard.ejs', 'utf8');
const match = src.match(/const panelIds = \{([^}]+)\};/);
if (!match) { console.error('panelIds map not found'); process.exit(1); }
const ids = match[1].match(/'(tabPanel\w+)'/g).map(s => s.replace(/'/g, ''));
const expected = ['tabPanelArus', 'tabPanelPengeluaran', 'tabPanelKategori'];
const missing = expected.filter(id => !ids.includes(id));
if (missing.length) { console.error('Missing IDs:', missing); process.exit(1); }
console.log('OK: panelIds map references all 3 expected panel IDs');
"
```
Expected: `OK: panelIds map references all 3 expected panel IDs`.

- [ ] **Step 5: Commit**

```bash
git add views/dashboard.ejs
git commit -m "feat(dashboard): add tab-switch JS for the chart panel"
```

---

### Task 5: Full-page regression check

**Files:**
- No new file changes — this task only verifies Tasks 1-4 together.

**Interfaces:**
- Consumes: everything produced by Tasks 1-4.

- [ ] **Step 1: Re-verify the whole file compiles cleanly end-to-end**

Run:
```bash
node -e "
const ejs = require('ejs');
const fs = require('fs');
ejs.compile(fs.readFileSync('views/dashboard.ejs', 'utf8'));
console.log('OK: dashboard.ejs compiles');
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

- [ ] **Step 2: Confirm the old stacked-column markup is fully gone (no leftover dead code)**

Run:
```bash
grep -n "Grafik Arus Keuangan\|Kontribusi Penjualan per Kategori</h3>\|lg:col-span-2 clay-card\|lg:col-span-1 clay-card p-6" views/dashboard.ejs
```
Expected: no output (empty — the old headings and old two-column chart divs no longer exist; `views/dashboard.ejs` should contain none of these strings after Task 3's replacement).

- [ ] **Step 3: Confirm the outer grid still has exactly 2 direct chart-row children (Leaderboard column + Tabbed panel column)**

Run:
```bash
grep -n "lg:col-span-1 flex flex-col gap-6\|lg:col-span-3 clay-card" views/dashboard.ejs
```
Expected: 2 matching lines — the Leaderboard's `lg:col-span-1` wrapper (unchanged from before this plan) and the Tabbed Chart Panel's `lg:col-span-3` wrapper (added in Task 3).

- [ ] **Step 4: Confirm gold accent count matches the one-headline-KPI + one-rank-1-badge rule**

Run:
```bash
grep -o "clay-card-gold" views/dashboard.ejs | wc -l
```
Expected: `1` (only the Net Profit KPI card div uses `clay-card-gold` — it must not appear anywhere else on the page).

- [ ] **Step 5: Manual visual check (requires a running dev server and a logged-in owner/manager session — not part of the automated grep checks above, note the result in the task report but do not block commit on it if credentials are unavailable in this environment)**

If the app is already running and you have a valid owner/manager login for this environment, open the dashboard in a browser and confirm:
- The 4 KPI cards render, with "Laba Bersih Akhir" visually distinct (soft gold background/border) from the other 3.
- The Leaderboard's #1 row has a soft gold background if at least one employee has `commission_earnings > 0`.
- Below the Leaderboard, one wide card shows 3 pill tabs ("Arus Kas", "Pengeluaran", "Kategori") with "Arus Kas" active by default and its line chart visible.
- Clicking "Pengeluaran" and "Kategori" swaps the visible chart with no layout jump (the card's height stays constant) and no console errors.
- The time-range filter dropdown (Harian/Bulanan/Tahunan) is visible only while the "Arus Kas" tab is active.
- Resize the browser to ~375px width — the layout stacks to one column and remains usable (no horizontal scroll).

If no login is available in this environment, skip this step and report it as unverified in the task report — do not treat it as a blocking failure of this task.

- [ ] **Step 6: No commit needed for this task** (verification-only; nothing to stage).
