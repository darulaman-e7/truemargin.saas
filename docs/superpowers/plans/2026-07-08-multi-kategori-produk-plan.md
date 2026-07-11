# Multi-Kategori Produk & Pelacakan IMEI per Produk Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let iFinance Pro sell any product category (not just iPhones) by adding `category`, `tracks_imei`, and `min_stock` columns to `products`, making `variant` optional, gating IMEI tracking to Enterprise plan, and wiring category filters, IMEI logic, and low-stock alerts through the product form, restock form, POS kasir, and dashboard.

**Architecture:** Additive schema change via the existing self-migration IIFE in `app.js` (no `schema.sql`-only edit, since `CREATE TABLE IF NOT EXISTS` doesn't alter production tables). Server-side validation and Enterprise-gating in `financeController.js`/`supplierController.js`. Client-side JS on `finance.ejs`/`suppliers.ejs`/`cashier.ejs` reacts to per-product `tracks_imei`/`category` data embedded in `<option data-*>` attributes, mirroring the existing `dbImeis` pattern in `cashier.ejs`. Dashboard gets a new doughnut chart mirroring the existing `renderDoughnutChartInstance` expense-breakdown chart.

**Tech Stack:** Node.js, Express, EJS, MySQL (`mysql2` pool via `config/db.js` multi-tenant proxy), vanilla client-side JS, Chart.js (already loaded for existing dashboard charts).

## Global Constraints

- **TIDAK BOLEH push ke GitHub** sampai user secara eksplisit menyatakan fitur sudah matang/siap dan menyetujui push-nya. Commit lokal saja untuk setiap task di bawah — jangan pernah jalankan `git push` untuk fitur ini tanpa izin eksplisit terbaru dari user.
- `tracks_imei` hanya boleh bernilai `1`/`true` jika `company.plan_tier === 'enterprise'` ATAU `req.session.userRole === 'super_admin'` (pola yang sama persis dengan `isEnterprise` check yang sudah ada di `supplierController.js`). Permintaan set `tracks_imei = true` dari luar kondisi ini harus ditolak dengan **error eksplisit**, bukan silent-clear.
- Validasi Enterprise-only IMEI di `supplierController.js`'s `processRestock` (baris 114-134) **tidak boleh diubah perilakunya** — hanya kondisi tampil UI yang jadi per-produk.
- Kategori kosong saat submit form produk → default ke `'Handphone'` di server.
- Varian wajib diisi hanya jika `category === 'Handphone'` (perbandingan case-insensitive/trim setelah trim); untuk kategori lain, varian boleh kosong (`NULL`).
- Tidak ada test suite otomatis di proyek ini (`package.json` tidak punya script `test`) — setiap task diverifikasi manual, bukan lewat automated TDD steps.
- Tidak ada upload foto produk, tidak ada perubahan skema `product_items`, tidak ada perubahan struktur role/permission RBAC.

---

### Task 1: Self-migration kolom baru di `products` (app.js)

**Files:**
- Modify: `app.js:251-258` (insert new migration blocks between block 3 and the closing `} catch` of the self-migration IIFE)

**Interfaces:**
- Produces: DB columns `products.category` (VARCHAR(100) DEFAULT 'Handphone'), `products.tracks_imei` (TINYINT(1) DEFAULT 0), `products.min_stock` (INT DEFAULT 0), and `products.variant` changed to nullable. All later tasks depend on these columns existing.

- [ ] **Step 1: Add migration blocks 4, 5, 6, 7 to the self-migration IIFE**

Insert immediately after the existing block 3 (which ends at `app.js:258` with `console.log('✅ [DB Migration] Status enum di tabel product_items berhasil diperbarui.');`) and before the `} catch (err) {` on line 259:

```js
        // 4. Add category column to products table
        const [columnsProductCategory] = await db.query("SHOW COLUMNS FROM products LIKE 'category'");
        if (columnsProductCategory.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom category ke tabel products...');
            await db.query("ALTER TABLE products ADD COLUMN category VARCHAR(100) NOT NULL DEFAULT 'Handphone'");
            console.log('✅ [DB Migration] Kolom category berhasil ditambahkan ke products.');
        }

        // 5. Add tracks_imei column to products table (with backfill for existing IMEI-tracked products)
        const [columnsProductTracksImei] = await db.query("SHOW COLUMNS FROM products LIKE 'tracks_imei'");
        if (columnsProductTracksImei.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom tracks_imei ke tabel products...');
            await db.query("ALTER TABLE products ADD COLUMN tracks_imei TINYINT(1) NOT NULL DEFAULT 0");
            await db.query(`
                UPDATE products
                SET tracks_imei = 1
                WHERE id IN (SELECT DISTINCT product_id FROM product_items)
            `);
            console.log('✅ [DB Migration] Kolom tracks_imei berhasil ditambahkan dan di-backfill ke products.');
        }

        // 6. Add min_stock column to products table
        const [columnsProductMinStock] = await db.query("SHOW COLUMNS FROM products LIKE 'min_stock'");
        if (columnsProductMinStock.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom min_stock ke tabel products...');
            await db.query("ALTER TABLE products ADD COLUMN min_stock INT NOT NULL DEFAULT 0");
            console.log('✅ [DB Migration] Kolom min_stock berhasil ditambahkan ke products.');
        }

        // 7. Make variant column nullable in products table (non-Handphone products may lack a variant)
        console.log('📦 [DB Migration] Mengubah kolom variant di tabel products menjadi nullable...');
        await db.query('ALTER TABLE products MODIFY COLUMN variant VARCHAR(255) NULL');
        console.log('✅ [DB Migration] Kolom variant di tabel products berhasil diubah menjadi nullable.');
```

Block 7 runs unconditionally on every boot (same pattern as existing block 3), since `MODIFY COLUMN` is idempotent and cheap.

- [ ] **Step 2: Manual verification**

Restart the server (`npm start` or however it's normally run) and check the console output for:
```
📦 [DB Migration] Menambahkan kolom category ke tabel products...
✅ [DB Migration] Kolom category berhasil ditambahkan ke products.
📦 [DB Migration] Menambahkan kolom tracks_imei ke tabel products...
✅ [DB Migration] Kolom tracks_imei berhasil ditambahkan dan di-backfill ke products.
📦 [DB Migration] Menambahkan kolom min_stock ke tabel products...
✅ [DB Migration] Kolom min_stock berhasil ditambahkan ke products.
📦 [DB Migration] Mengubah kolom variant di tabel products menjadi nullable...
✅ [DB Migration] Kolom variant di tabel products berhasil diubah menjadi nullable.
```
Then run `SHOW COLUMNS FROM products;` on the database directly (or via a one-off script) and confirm `category`, `tracks_imei`, `min_stock` exist with correct types/defaults, and `variant` is `YES` under `Null`. Restart the server a second time and confirm none of the `ADD COLUMN` blocks re-run (no duplicate-column errors), while block 7's `MODIFY COLUMN` log lines still print cleanly every time.

- [ ] **Step 3: Commit (local only, do NOT push)**

```bash
git add app.js
git commit -m "feat: add category, tracks_imei, min_stock columns to products via self-migration"
```

---

### Task 2: `financeModel.js` — extend `addProduct`/`updateProduct` signatures

**Files:**
- Modify: `models/financeModel.js:78-90` (`addProduct`)
- Modify: `models/financeModel.js:233-239` (`updateProduct`)

**Interfaces:**
- Consumes: nothing new from earlier tasks (Task 1's columns must exist in DB).
- Produces: `Finance.addProduct(companyId, branchId, modelName, variant, costPrice, sellingPrice, stock, category, tracksImei, minStock, connection = null)` returns `insertId` (number). `Finance.updateProduct(companyId, id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock, connection = null)` returns the query result. Task 3 (`financeController.js`) calls these with this exact new parameter order and names.

- [ ] **Step 1: Replace `addProduct`**

Replace the current `addProduct` (`models/financeModel.js:78-90`) with:

```js
    addProduct: async (companyId, branchId, modelName, variant, costPrice, sellingPrice, stock, category, tracksImei, minStock, connection = null) => {
        const executor = connection || db;
        const [result] = await executor.query(
            'INSERT INTO products (company_id, branch_id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [companyId, branchId, modelName, variant, costPrice, sellingPrice, stock, category, tracksImei ? 1 : 0, minStock]
        );
        const totalCostValue = parseFloat(costPrice) * parseInt(stock);
        await executor.query(
            'INSERT INTO capitals (company_id, branch_id, amount, description) VALUES (?, ?, ?, ?)',
            [companyId, branchId, totalCostValue, `Kapitalisasi modal awal otomatis untuk stok barang: ${modelName} ${variant || ''} (${stock} unit)`]
        );
        return result.insertId;
    },
```

- [ ] **Step 2: Replace `updateProduct`**

Replace the current `updateProduct` (`models/financeModel.js:233-239`) with:

```js
    updateProduct: async (companyId, id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock, connection = null) => {
        const executor = connection || db;
        return await executor.query(
            'UPDATE products SET model_name = ?, variant = ?, cost_price = ?, selling_price = ?, stock = ?, category = ?, tracks_imei = ?, min_stock = ? WHERE id = ? AND company_id = ?',
            [model_name, variant, cost_price, selling_price, stock, category, tracks_imei ? 1 : 0, min_stock, id, companyId]
        );
    },
```

- [ ] **Step 3: Manual verification**

There's no test runner. Instead, sanity-check with `node -e`:
```bash
node -e "require('./models/financeModel.js'); console.log('financeModel loads without syntax errors');"
```
Expected: `financeModel loads without syntax errors` printed, no exceptions. Task 3 will exercise these functions end-to-end via the running app.

- [ ] **Step 4: Commit**

```bash
git add models/financeModel.js
git commit -m "feat: extend addProduct/updateProduct with category, tracks_imei, min_stock"
```

---

### Task 3: `financeController.js` — validation, Enterprise gating, audit log for create/edit product

**Files:**
- Modify: `controllers/financeController.js:195-232` (`createProduct`)
- Modify: `controllers/financeController.js:477-531` (`editProduct`)
- Modify: `controllers/financeController.js:168-190` (`getFinancePage`) — add category datalist query
- Modify: `controllers/financeController.js:12-163` (`getDashboardPage`) — covered separately in Task 5, not here

**Interfaces:**
- Consumes: `Finance.addProduct(companyId, branchId, modelName, variant, costPrice, sellingPrice, stock, category, tracksImei, minStock, connection)` and `Finance.updateProduct(companyId, id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock, connection)` from Task 2.
- Produces: `res.render('finance', { ..., categoryList })` where `categoryList` is an array of distinct category strings for the datalist — Task 4 (`finance.ejs`) consumes this exact variable name.

- [ ] **Step 1: Add category list query to `getFinancePage`**

In `controllers/financeController.js`, find `getFinancePage` (lines 168-190). Read it first to get the exact current render call, then add a query for distinct categories and pass it to the view. The render object gains one key: `categoryList`. Fetch it with:

```js
const [categoryRows] = await db.query('SELECT DISTINCT category FROM products WHERE company_id = ? ORDER BY category ASC', [companyId]);
const categoryList = categoryRows.map(r => r.category);
```

Add this query right before the existing `res.render('finance', { ... })` call in `getFinancePage`, and add `categoryList` as a new key in that render's data object (keep every existing key unchanged).

- [ ] **Step 2: Replace `createProduct`**

Replace `controllers/financeController.js:195-232` with:

```js
exports.createProduct = async (req, res) => {
    try {
        let { branch_id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock } = req.body;
        const companyId = req.session.companyId;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            branch_id = effectiveBranchId;
        }

        // Validasi Margin Laba Negatif
        if (parseFloat(selling_price) < parseFloat(cost_price)) {
            return res.status(400).send('Gagal: Harga jual toko tidak boleh lebih rendah dari harga modal beli.');
        }

        // Security check: Verify branch belongs to the company
        if (!(await assertBranchOwnership(db, branch_id, companyId))) {
            return res.status(403).send('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }

        // Kategori: default ke 'Handphone' jika kosong
        category = (category || '').trim() || 'Handphone';

        // Varian wajib diisi hanya untuk kategori Handphone
        const isHandphoneCategory = category.trim().toLowerCase() === 'handphone';
        if (isHandphoneCategory && !(variant || '').trim()) {
            return res.status(400).send('Gagal: Varian wajib diisi untuk kategori Handphone.');
        }
        if (!isHandphoneCategory) {
            variant = (variant || '').trim() || null;
        }

        // Lacak IMEI: hanya boleh true untuk plan Enterprise (atau super_admin)
        const [[company]] = await db.query('SELECT plan_tier FROM companies WHERE id = ?', [companyId]);
        const planTier = company ? company.plan_tier : 'trial';
        const isEnterprise = req.session.userRole === 'super_admin' || planTier === 'enterprise';
        const wantsTracksImei = tracks_imei === 'on' || tracks_imei === '1' || tracks_imei === true;
        if (wantsTracksImei && !isEnterprise) {
            return res.status(403).send('Gagal: Pelacakan IMEI per unit hanya tersedia untuk plan Enterprise.');
        }
        const tracksImeiValue = wantsTracksImei && isEnterprise;

        const minStockValue = parseInt(min_stock) || 0;

        await Finance.addProduct(companyId, branch_id, model_name, variant, cost_price, selling_price, stock, category, tracksImeiValue, minStockValue);

        // Audit Log
        AuditLog.log(
            req.session.userId, req.session.userName, req.session.userRole,
            'Product Created',
            `Menambahkan produk baru: ${model_name} ${variant || ''} kategori ${category} (${stock} unit) dengan harga modal Rp ${parseFloat(cost_price).toLocaleString('id-ID')} dan harga jual Rp ${parseFloat(selling_price).toLocaleString('id-ID')}`,
            req.ip, companyId
        );

        res.redirect('/finance');
    } catch (error) { 
        res.status(500).send("Gagal menambah data produk gudang: " + error.message); 
    }
};
```

- [ ] **Step 3: Replace `editProduct`**

Replace `controllers/financeController.js:477-531` with:

```js
exports.editProduct = async (req, res) => {
    try {
        let { id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock } = req.body;
        const companyId = req.session.companyId;
        
        const [prodRows] = await db.query('SELECT branch_id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock FROM products WHERE id = ? AND company_id = ?', [id, companyId]);
        if (prodRows.length === 0) {
            return res.status(404).send('Produk tidak ditemukan.');
        }
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && prodRows[0].branch_id !== effectiveBranchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk mengedit produk cabang lain.');
        }

        if (parseFloat(selling_price) < parseFloat(cost_price)) {
            return res.status(400).send('Gagal: Harga jual toko tidak boleh lebih rendah dari harga modal beli.');
        }

        const oldProd = prodRows[0];

        // Kategori: default ke 'Handphone' jika kosong
        category = (category || '').trim() || 'Handphone';

        // Varian wajib diisi hanya untuk kategori Handphone
        const isHandphoneCategory = category.trim().toLowerCase() === 'handphone';
        if (isHandphoneCategory && !(variant || '').trim()) {
            return res.status(400).send('Gagal: Varian wajib diisi untuk kategori Handphone.');
        }
        if (!isHandphoneCategory) {
            variant = (variant || '').trim() || null;
        }

        // Lacak IMEI: hanya boleh true untuk plan Enterprise (atau super_admin)
        const [[company]] = await db.query('SELECT plan_tier FROM companies WHERE id = ?', [companyId]);
        const planTier = company ? company.plan_tier : 'trial';
        const isEnterprise = req.session.userRole === 'super_admin' || planTier === 'enterprise';
        const wantsTracksImei = tracks_imei === 'on' || tracks_imei === '1' || tracks_imei === true;
        if (wantsTracksImei && !isEnterprise) {
            return res.status(403).send('Gagal: Pelacakan IMEI per unit hanya tersedia untuk plan Enterprise.');
        }
        const tracksImeiValue = wantsTracksImei && isEnterprise;

        const minStockValue = parseInt(min_stock) || 0;

        await Finance.updateProduct(companyId, id, model_name, variant, cost_price, selling_price, stock, category, tracksImeiValue, minStockValue);

        const changes = {};
        if (oldProd.model_name !== model_name) changes.model_name = { old: oldProd.model_name, new: model_name };
        if (oldProd.variant !== variant) changes.variant = { old: oldProd.variant, new: variant };
        if (parseFloat(oldProd.cost_price) !== parseFloat(cost_price)) changes.cost_price = { old: parseFloat(oldProd.cost_price), new: parseFloat(cost_price) };
        if (parseFloat(oldProd.selling_price) !== parseFloat(selling_price)) changes.selling_price = { old: parseFloat(oldProd.selling_price), new: parseFloat(selling_price) };
        if (parseInt(oldProd.stock) !== parseInt(stock)) changes.stock = { old: parseInt(oldProd.stock), new: parseInt(stock) };
        if (oldProd.category !== category) changes.category = { old: oldProd.category, new: category };
        if (!!oldProd.tracks_imei !== tracksImeiValue) changes.tracks_imei = { old: !!oldProd.tracks_imei, new: tracksImeiValue };
        if (parseInt(oldProd.min_stock) !== minStockValue) changes.min_stock = { old: parseInt(oldProd.min_stock), new: minStockValue };

        const detailsObj = {
            action: 'UPDATE_PRODUCT', target_table: 'products', record_id: parseInt(id), changes: changes
        };

        AuditLog.log(
            req.session.userId, req.session.userName, req.session.userRole,
            'Product Updated', JSON.stringify(detailsObj), req.ip, companyId
        );

        res.redirect('/finance');
    } catch (error) { 
        res.status(500).send("Gagal memperbarui data produk: " + error.message); 
    }
};
```

- [ ] **Step 4: Manual verification**

```bash
node -e "require('./controllers/financeController.js'); console.log('financeController loads without syntax errors');"
```
Expected: no exceptions. Full behavioral verification happens after Task 4 wires up the form (can't submit a real form until the view has the new fields).

- [ ] **Step 5: Commit**

```bash
git add controllers/financeController.js
git commit -m "feat: validate category/variant/tracks_imei/min_stock in createProduct and editProduct"
```

---

### Task 4: `finance.ejs` — form, table, and modal for category/variant/min_stock/tracks_imei

**Files:**
- Modify: `views/finance.ejs:33-70` (add-product form)
- Modify: `views/finance.ejs:128-178` (inventory table)
- Modify: `views/finance.ejs:224-257` (edit modal)
- Modify: `views/finance.ejs:291-309` (`openProductModal`/`closeProductModal` JS)

**Interfaces:**
- Consumes: `categoryList` (array of strings) and `planTier` (string, already passed to this view per existing pattern in `suppliers.ejs`) from `financeController.js`'s `getFinancePage`. `planTier` must be added to `getFinancePage`'s render call the same way it's fetched in `getSuppliersPage` (`controllers/supplierController.js:29-30`) if not already present — check `getFinancePage`'s current render object first; if `planTier` isn't already passed, add the same `SELECT plan_tier FROM companies WHERE id = ?` query and pass it.
- Produces: form fields named `category`, `variant`, `min_stock`, `tracks_imei` posted to `POST /finance/products` (create) and `POST /finance/products/edit` (edit) — consumed by Task 3's `createProduct`/`editProduct`.

- [ ] **Step 1: Read the file fresh to get exact current line numbers**

Before editing, re-read `views/finance.ejs` in full — line numbers may have shifted slightly if `getFinancePage` render changes affected nothing in the view itself (they didn't), but always re-read before an EJS edit to match exact whitespace/indentation.

- [ ] **Step 2: Add Kategori, Stok Minimum, Lacak IMEI fields to the add-product form**

In the add-product form block (originally `views/finance.ejs:33-70`), after the `variant` input (originally lines 51-54) and before `cost_price` (originally line 55), insert a Kategori input with datalist:

```html
                    <div>
                        <label class="block text-xs font-semibold text-slate-500 mb-1">Kategori</label>
                        <input type="text" name="category" list="category-list" placeholder="Handphone" value="Handphone" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                        <datalist id="category-list">
                            <% categoryList.forEach(cat => { %>
                                <option value="<%= cat %>">
                            <% }) %>
                        </datalist>
                    </div>
```

Remove `required` from the existing `variant` input's attributes (keep everything else about that input unchanged).

After the existing `stock` input block (originally lines 65-68) and before the submit button (originally line 69), insert:

```html
                    <div>
                        <label class="block text-xs font-semibold text-slate-500 mb-1">Stok Minimum</label>
                        <input type="number" name="min_stock" min="0" value="0" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                    </div>
                    <div class="flex items-center gap-2">
                        <% if (planTier === 'enterprise') { %>
                            <input type="checkbox" name="tracks_imei" id="tracks_imei_add" class="rounded border-slate-300">
                            <label for="tracks_imei_add" class="text-xs font-semibold text-slate-500">Lacak per Unit dengan IMEI</label>
                        <% } else { %>
                            <input type="checkbox" disabled class="rounded border-slate-300">
                            <label class="text-xs font-semibold text-slate-400">Lacak per Unit dengan IMEI (Upgrade ke Enterprise)</label>
                        <% } %>
                    </div>
```

- [ ] **Step 3: Add Kategori column and Stok Menipis badge to the inventory table**

In the table header (originally around line 128-140), add a `<th>Kategori</th>` header between the "Model iPhone" and "Varian & Warna" headers (or immediately after "Model iPhone" — match the existing header cell markup style for indentation/classes).

Replace the stock badge cell (originally `views/finance.ejs:160`):
```html
<span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold tracking-wider <%= prod.stock <= 2 ? 'bg-red-500/10 text-red-600 border border-red-500/20' : 'bg-blue-500/10 text-blue-600 border border-blue-500/20' %>"> <%= prod.stock %> Unit </span>
```
with:
```html
<span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold tracking-wider <%= (prod.min_stock > 0 && prod.stock <= prod.min_stock) ? 'bg-red-500/10 text-red-600 border border-red-500/20' : 'bg-blue-500/10 text-blue-600 border border-blue-500/20' %>"> <%= prod.stock %> Unit </span>
<% if (prod.min_stock > 0 && prod.stock <= prod.min_stock) { %>
    <span class="block mt-1 inline-block px-2 py-0.5 rounded-lg text-[8px] font-bold tracking-wider bg-red-600 text-white">Stok Menipis</span>
<% } %>
```

Add a `<td><%= prod.category %></td>` cell in the row markup, positioned to match the new `<th>Kategori</th>` header's column position.

- [ ] **Step 4: Add `data-*` attributes to the edit button**

Update the edit button (originally `views/finance.ejs:167`) to add three new data attributes alongside the existing `data-id/data-model/data-variant/data-cost/data-sell/data-stock`:
```html
data-category="<%= prod.category %>" data-tracks-imei="<%= prod.tracks_imei ? '1' : '0' %>" data-min-stock="<%= prod.min_stock %>"
```

- [ ] **Step 5: Add fields to the edit modal**

In the edit modal (originally `views/finance.ejs:224-257`), after the `variant` field (originally line 235, remove its `required` attribute) add the same three fields as Step 2 but with `_edit` suffixed ids and a datalist reusing `category-list`:

```html
                    <div>
                        <label class="block text-xs font-semibold text-slate-500 mb-1">Kategori</label>
                        <input type="text" name="category" id="edit_category" list="category-list" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                    </div>
```

After the `stock` field (originally line 249):
```html
                    <div>
                        <label class="block text-xs font-semibold text-slate-500 mb-1">Stok Minimum</label>
                        <input type="number" name="min_stock" id="edit_min_stock" min="0" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                    </div>
                    <div class="flex items-center gap-2">
                        <% if (planTier === 'enterprise') { %>
                            <input type="checkbox" name="tracks_imei" id="edit_tracks_imei" class="rounded border-slate-300">
                            <label for="edit_tracks_imei" class="text-xs font-semibold text-slate-500">Lacak per Unit dengan IMEI</label>
                        <% } else { %>
                            <input type="checkbox" disabled class="rounded border-slate-300">
                            <label class="text-xs font-semibold text-slate-400">Lacak per Unit dengan IMEI (Upgrade ke Enterprise)</label>
                        <% } %>
                    </div>
```

- [ ] **Step 6: Extend `openProductModal`/`closeProductModal` JS**

Read the exact current JS (originally `views/finance.ejs:291-309`) before editing. Add these lines inside `openProductModal(btn)`, alongside the existing `document.getElementById('edit_...').value = btn.dataset....` assignments:

```js
    document.getElementById('edit_category').value = btn.dataset.category;
    document.getElementById('edit_min_stock').value = btn.dataset.minStock;
    const editTracksImeiEl = document.getElementById('edit_tracks_imei');
    if (editTracksImeiEl) {
        editTracksImeiEl.checked = btn.dataset.tracksImei === '1';
    }
```

Place this after the existing lines that set `edit_stock` (or wherever the last existing field assignment is), inside the same function body, before its closing brace.

- [ ] **Step 7: Manual verification**

Start the server, log in as a non-Enterprise trial user, go to `/finance`:
- Confirm the add-product form shows Kategori (with datalist), Varian (no longer required), Stok Minimum, and a disabled "Lacak per Unit dengan IMEI (Upgrade ke Enterprise)" checkbox.
- Add a product with category "Aksesoris", no variant, min_stock 5, stock 3 → confirm it saves, appears in the table with category "Aksesoris" and a "Stok Menipis" badge (since 3 <= 5).
- Add a product with category "Handphone" and no variant → confirm rejected with the "Varian wajib diisi untuk kategori Handphone" error.
- Click Edit on a product → confirm the modal pre-fills Kategori, Stok Minimum, and (if Enterprise) the IMEI checkbox correctly from `data-*` attributes.
- Switch to an Enterprise-tier company (or a super_admin session) and confirm the "Lacak per Unit dengan IMEI" checkbox becomes enabled and checkable, and that checking it + saving persists `tracks_imei = 1` (verify via `SELECT tracks_imei FROM products WHERE id = ?`).

- [ ] **Step 8: Commit**

```bash
git add views/finance.ejs
git commit -m "feat: add category/variant/min_stock/tracks_imei fields to product form, table, and edit modal"
```

---

### Task 5: Dashboard — category-sales chart and min_stock-based low-stock banner

**Files:**
- Modify: `controllers/financeController.js:12-163` (`getDashboardPage`)
- Modify: `views/dashboard.ejs:46-68` (low-stock banner)
- Modify: `views/dashboard.ejs:190-207` (add new canvas + legend near existing chart markup)
- Modify: `views/dashboard.ejs:240-259` (`loadFilteredChart`)
- Modify: `views/dashboard.ejs:365-460` (mirror `renderDoughnutChartInstance` for the new chart)

**Interfaces:**
- Consumes: nothing new from earlier tasks besides the DB columns from Task 1 (this task's queries are independent of Tasks 2-4's code paths, but depends on `products.category`/`min_stock` existing).
- Produces: `res.render`/`res.json` payload gains two new keys: `categoryBreakdown` (array of `{ category, total_selling_price, total_profit }`) and `lowStockCount` (integer). Both are added alongside the existing `chartData`/`expenseBreakdown` keys in the exact same response object, for both the SSR render and the `req.xhr` JSON branch.

- [ ] **Step 1: Read `getDashboardPage` fresh and add the two new queries**

Re-read `controllers/financeController.js` lines 12-163 before editing (do not rely on memorized line numbers — the file may have shifted slightly after Task 3's edits, though those edits were in `createProduct`/`editProduct`, not `getDashboardPage`, so shift is unlikely but confirm).

Add these two queries near the existing `breakdownRows` category-expense query (originally lines 133-138), using the same `companyId`/`branchId` scoping pattern already used there:

```js
        const categoryBreakdownQuery = `
            SELECT p.category, SUM(i.total_selling_price) as total_selling_price, SUM(i.profit) as total_profit
            FROM incomes i
            JOIN products p ON i.product_id = p.id
            WHERE i.company_id = ? AND i.status = 'Completed'${branchId ? ' AND i.branch_id = ?' : ''}
            GROUP BY p.category
            ORDER BY total_selling_price DESC
        `;
        const categoryBreakdownParams = branchId ? [companyId, branchId] : [companyId];
        const [categoryBreakdown] = await db.query(categoryBreakdownQuery, categoryBreakdownParams);

        const lowStockCountQuery = `
            SELECT COUNT(*) as cnt FROM products
            WHERE company_id = ? AND min_stock > 0 AND stock <= min_stock${branchId ? ' AND branch_id = ?' : ''}
        `;
        const lowStockCountParams = branchId ? [companyId, branchId] : [companyId];
        const [[lowStockRow]] = await db.query(lowStockCountQuery, lowStockCountParams);
        const lowStockCount = lowStockRow ? lowStockRow.cnt : 0;
```

Match this to whatever variable name is already in scope for `branchId` in that function (confirm exact variable name via the fresh read — it's used throughout the existing `breakdownRows` query construction).

- [ ] **Step 2: Add both keys to both response branches**

In the existing `if (req.xhr) { return res.json({ chartData, expenseBreakdown }); }` (originally line 145-147), change to:
```js
        if (req.xhr) {
            return res.json({ chartData, expenseBreakdown, categoryBreakdown, lowStockCount });
        }
```

In the final `res.render(...)` call (originally lines 149-159), add `categoryBreakdown` and `lowStockCount` as new keys alongside the existing ones (keep every existing key unchanged).

- [ ] **Step 3: Manual verification of the controller change**

```bash
node -e "require('./controllers/financeController.js'); console.log('financeController loads without syntax errors');"
```

- [ ] **Step 4: Update the low-stock banner in `dashboard.ejs`**

Re-read `views/dashboard.ejs` lines 46-68 fresh. Replace:
```js
const lowStockProducts = products.filter(p => p.stock <= 2);
```
with:
```js
const lowStockProducts = products.filter(p => p.min_stock > 0 && p.stock <= p.min_stock);
```
Keep the rest of the banner markup (the `lowStockProducts.length` count display and the link to `/finance/suppliers`) unchanged — it already reads from `lowStockProducts`, so no further edits needed in that block.

- [ ] **Step 5: Add new canvas + legend markup for the category chart**

Near the existing `expenseCategoryChart` canvas + `expenseLegend` div (originally lines 202-207), add a sibling block with a new id, matching the existing surrounding container markup exactly (copy the existing chart's wrapping `<div>` structure, just swap ids/title):

```html
                <div class="mt-6">
                    <h3 class="text-sm font-bold text-slate-700 mb-2">Kontribusi Penjualan per Kategori</h3>
                    <canvas id="categorySalesChart"></canvas>
                    <div id="categorySalesLegend" class="mt-3 flex flex-wrap gap-2"></div>
                </div>
```

- [ ] **Step 6: Extend `loadFilteredChart()` to render the new chart**

Re-read `views/dashboard.ejs` lines 240-259 fresh. The existing function fetches `{ chartData, expenseBreakdown }` from the JSON response and calls the existing render functions. Add handling for `categoryBreakdown` and `lowStockCount` in the same `.then(data => { ... })` block, calling a new `renderCategorySalesChart(data.categoryBreakdown)` function (defined in Step 7) right alongside the existing `renderDoughnutChartInstance(data.expenseBreakdown)` call. If the banner's low-stock count is rendered via a DOM element (check the banner markup from Step 4 for whether it's static SSR-only or updates on AJAX filter) update it with `data.lowStockCount` too if the existing pattern already updates other DOM text on filter change; otherwise leave the banner SSR-only, consistent with existing behavior for other SSR-only dashboard sections.

- [ ] **Step 7: Add `renderCategorySalesChart` function**

Re-read `views/dashboard.ejs` lines 365-460 (`renderDoughnutChartInstance`) fresh, then write a new function immediately after it that mirrors its exact structure (same 6-color palette, same "Belum Ada Biaya"-style fallback text but reworded to "Belum Ada Penjualan", same custom legend rendering pattern), targeting `categorySalesChart` canvas and `categorySalesLegend` div, and reading `category`/`total_selling_price` as the label/value fields (instead of `expenseBreakdown`'s category/amount fields — confirm exact field names from the fresh read of `renderDoughnutChartInstance` and adapt accordingly, keeping variable names analogous, e.g. `renderCategorySalesChart(categoryData)`).

Call `renderCategorySalesChart(<%- JSON.stringify(categoryBreakdown) %>);` at page load (mirroring wherever `renderDoughnutChartInstance` is first invoked on initial SSR page load, not just inside `loadFilteredChart`).

- [ ] **Step 8: Manual verification**

Start the server, log in, go to `/finance/dashboard`:
- Confirm the low-stock banner count reflects only products where `min_stock > 0 AND stock <= min_stock` (create/edit a test product to trigger this and confirm the banner updates on reload).
- Confirm a new "Kontribusi Penjualan per Kategori" doughnut chart renders below/near the existing expense chart, with a custom legend.
- Record a sale (income) for products in two different categories, reload the dashboard, and confirm both categories appear as separate chart segments with correct proportions.
- Use the existing period/branch filter dropdown (whatever triggers `loadFilteredChart()`) and confirm the category chart updates via AJAX without a full page reload.
- With zero sales recorded for a fresh company, confirm the chart shows the "Belum Ada Penjualan" fallback instead of an empty/broken canvas.

- [ ] **Step 9: Commit**

```bash
git add controllers/financeController.js views/dashboard.ejs
git commit -m "feat: add category-sales dashboard chart and min_stock-based low-stock banner"
```

---

### Task 6: `cashier.ejs` — category tabs and `tracks_imei`-based IMEI logic

**Files:**
- Modify: `views/cashier.ejs:32-39` (`posProductSelect` options — add `data-category`/`data-tracks-imei`)
- Modify: `views/cashier.ejs` (add category tab filter UI, new addition near the product select)
- Modify: `views/cashier.ejs:211-236` (`updateImeiOptions()`)
- Modify: `views/cashier.ejs:239-301` (`addToCart()`)

**Interfaces:**
- Consumes: `prod.category` and `prod.tracks_imei` fields on each `products` row already passed to this view via `Finance.getProductsByBranch` (Task 1's columns flow through automatically since that query uses `SELECT p.*`). Also consumes `productItems` (existing `product_items` Available-status query, unchanged).
- Produces: nothing consumed by later tasks — this is the last cashier-facing task.

- [ ] **Step 1: Re-read `views/cashier.ejs` in full fresh**

Confirm exact current line numbers and markup before editing — this file has the most JS logic to adapt.

- [ ] **Step 2: Add `data-category`/`data-tracks-imei` to product options**

Update the `<option>` markup in `posProductSelect` (originally lines 32-39) to add two new data attributes alongside the existing `data-name/data-variant/data-price/data-stock`:
```html
data-category="<%= prod.category %>" data-tracks-imei="<%= prod.tracks_imei ? '1' : '0' %>"
```

- [ ] **Step 3: Add category tab filter UI**

Immediately above the `posProductSelect` element (or in whatever container the existing product picker lives in — confirm from the fresh read), add a tab bar built from the distinct categories present in `products`:

```html
                <div id="posCategoryTabs" class="flex flex-wrap gap-2 mb-3">
                    <button type="button" class="pos-category-tab px-3 py-1.5 rounded-full text-xs font-semibold border border-blue-500 bg-blue-500 text-white" data-category="Semua">Semua</button>
                    <% const uniqueCategories = [...new Set(products.map(p => p.category))]; %>
                    <% uniqueCategories.forEach(cat => { %>
                        <button type="button" class="pos-category-tab px-3 py-1.5 rounded-full text-xs font-semibold border border-slate-300 text-slate-600" data-category="<%= cat %>"><%= cat %></button>
                    <% }) %>
                </div>
```

Add a click handler and filter function in the existing `<script>` block (near where `updateImeiOptions`/`addToCart` are defined):

```js
    document.querySelectorAll('.pos-category-tab').forEach(tab => {
        tab.addEventListener('click', function() {
            document.querySelectorAll('.pos-category-tab').forEach(t => {
                t.classList.remove('bg-blue-500', 'text-white', 'border-blue-500');
                t.classList.add('border-slate-300', 'text-slate-600');
            });
            this.classList.add('bg-blue-500', 'text-white', 'border-blue-500');
            this.classList.remove('border-slate-300', 'text-slate-600');

            const selectedCategory = this.dataset.category;
            const productSelect = document.getElementById('posProductSelect');
            Array.from(productSelect.options).forEach(opt => {
                if (!opt.value) return; // skip placeholder option
                const matches = selectedCategory === 'Semua' || opt.dataset.category === selectedCategory;
                opt.hidden = !matches;
            });
        });
    });
```

Confirm the exact id of the product `<select>` element from the fresh read (assumed `posProductSelect` per prior summary) and adjust `getElementById('posProductSelect')` if it differs.

- [ ] **Step 4: Rewrite `updateImeiOptions()` to use `tracks_imei`**

Re-read the exact current `updateImeiOptions()` (originally lines 211-236) fresh, then replace its IMEI-detection logic. Where it currently does:
```js
const filteredImeis = dbImeis.filter(item => item.product_id === productId && !addedImeis.includes(item.imei));
```
keep that line (still needed to populate the actual IMEI `<select>`/list), but gate the surrounding show/hide logic on the selected option's `data-tracks-imei` attribute instead of on `filteredImeis.length > 0` alone. Add near the top of the function:
```js
    const selectedOption = productSelect.options[productSelect.selectedIndex];
    const productTracksImei = selectedOption && selectedOption.dataset.tracksImei === '1';
```
(confirm `productSelect` is the correct existing variable name for the product `<select>` element reference already in scope in this function from the fresh read — reuse it, don't redeclare).

Then wherever the function currently shows/hides `imeiGroup` (the div at originally line 43-49) and populates the dropdown, change the condition to:
```js
    if (productTracksImei) {
        imeiGroup.classList.remove('hidden');
        if (filteredImeis.length === 0) {
            // stok IMEI habis fallback
            imeiSelectEl.innerHTML = '<option value="">-- Stok IMEI Habis --</option>';
            imeiSelectEl.disabled = true;
        } else {
            imeiSelectEl.disabled = false;
            imeiSelectEl.innerHTML = '<option value="">-- Pilih IMEI --</option>' +
                filteredImeis.map(item => `<option value="${item.imei}">${item.imei}</option>`).join('');
        }
    } else {
        imeiGroup.classList.add('hidden');
    }
```
Adapt variable names (`imeiGroup`, `imeiSelectEl`) to match whatever the fresh read shows as the actual existing DOM references in this function — the structural change is: branch on `productTracksImei` instead of `filteredImeis.length > 0` for the show/hide decision, and add a new "Stok IMEI Habis" branch when `tracks_imei` is true but no available units exist.

- [ ] **Step 5: Rewrite the IMEI-requirement check in `addToCart()`**

Re-read the exact current `addToCart()` (originally lines 239-301, specifically 264-275) fresh. Where it currently does:
```js
const filteredImeis = dbImeis.filter(item => item.product_id === productId);
if (filteredImeis.length > 0) {
    if (!imei) { alert(...); return; }
    if (qty !== 1) { alert(...); return; }
}
```
change the outer condition from `filteredImeis.length > 0` to checking the selected option's `data-tracks-imei` flag (same pattern as Step 4):
```js
const selectedOption = productSelect.options[productSelect.selectedIndex];
const productTracksImei = selectedOption && selectedOption.dataset.tracksImei === '1';
if (productTracksImei) {
    const filteredImeis = dbImeis.filter(item => item.product_id === productId && !addedImeis.includes(item.imei));
    if (filteredImeis.length === 0) {
        alert('Stok IMEI untuk produk ini habis. Tidak bisa menjual tanpa mencatat IMEI.');
        return;
    }
    if (!imei) { alert('Pilih IMEI untuk produk ini.'); return; }
    if (qty !== 1) { alert('Produk dengan pelacakan IMEI hanya bisa dijual 1 unit per baris keranjang.'); return; }
}
```
Keep the exact existing alert message text from the original code for the `!imei`/`qty !== 1` branches (re-read to confirm verbatim wording before replacing — don't invent new copy where the original already has established wording).

- [ ] **Step 6: Manual verification**

Start the server, log in as cashier role, go to `/cashier`:
- Confirm category tabs render (one per distinct category among branch products, plus "Semua"), and clicking a tab filters the product dropdown's visible options.
- Select a non-`tracks_imei` product (e.g. an "Aksesoris" item) → confirm the IMEI field stays hidden and the product can be added to cart without an IMEI.
- Select a `tracks_imei` product with available IMEI stock → confirm the IMEI dropdown appears, populated with Available units, and is required before adding to cart.
- Select a `tracks_imei` product with zero Available units in `product_items` → confirm the "Stok IMEI Habis" message appears and the item cannot be added to cart.
- Confirm existing checkout/cart-rendering flow (`removeFromCart`, `renderCart`, `prepareSubmit`) still works unmodified, e2e-testing an actual sale for both an IMEI and non-IMEI product in the same transaction.

- [ ] **Step 7: Commit**

```bash
git add views/cashier.ejs
git commit -m "feat: add category tabs and tracks_imei-based IMEI logic to POS kasir"
```

---

### Task 7: `suppliers.ejs` + `supplierController.js` — per-product IMEI toggle in restock form

**Files:**
- Modify: `controllers/supplierController.js:7-38` (`getSuppliersPage`) — no structural change needed (already fetches `products` with `Finance.getProductsByBranch(companyId, branchId, true)`, which will include `category`/`tracks_imei` automatically after Task 1); confirm no change required, or add a comment-free pass-through if verification shows a need.
- Modify: `views/suppliers.ejs:101-111` (product dropdown — add `data-tracks-imei`)
- Modify: `views/suppliers.ejs:113-124` (IMEI textarea block — add client-side per-product toggle)
- Modify: `views/suppliers.ejs:263-280` (`validateRestockForm`)

**Interfaces:**
- Consumes: `prod.tracks_imei` (from `products` rows already passed as `products` to this view — flows through automatically from Task 1's schema change, no controller change needed since `getSuppliersPage` already does `SELECT p.*` via `Finance.getProductsByBranch`).
- Produces: nothing consumed by later tasks — this is the final feature task. `supplierController.js`'s `processRestock` (lines 114-134) remains completely unchanged per the Global Constraints.

- [ ] **Step 1: Confirm `getSuppliersPage` needs no change**

Re-read `controllers/supplierController.js:7-38` fresh (already captured verbatim in the plan's ground-truth research — matches exactly). Since `Finance.getProductsByBranch(companyId, branchId, true)` does `SELECT p.*, b.name as branch_name FROM products p JOIN branches b ...`, the new `category`/`tracks_imei`/`min_stock` columns are automatically included in each `products` row passed to the view. No code change needed in this function. Skip to Step 2.

- [ ] **Step 2: Add `data-tracks-imei` to the product dropdown**

Re-read `views/suppliers.ejs:101-111` fresh. Replace the current option markup:
```html
<option value="<%= prod.id %>"> <%= prod.model_name %> -- <%= prod.variant %> · Cabang: <%= prod.branch_name || 'Aktif' %> </option>
```
with:
```html
<option value="<%= prod.id %>" data-tracks-imei="<%= prod.tracks_imei ? '1' : '0' %>"> <%= prod.model_name %> -- <%= prod.variant || '-' %> · Cabang: <%= prod.branch_name || 'Aktif' %> </option>
```

- [ ] **Step 3: Add client-side JS to toggle the IMEI textarea per-product**

Re-read `views/suppliers.ejs:113-124` fresh (the existing server-side EJS conditional on `planTier === 'enterprise'` alone). Keep that outer server-side gate exactly as-is (it still controls whether the Enterprise UI exists at all vs. the disabled upgrade-prompt version) — but inside the `planTier === 'enterprise'` branch, add an `id` to the textarea if it doesn't already have one (e.g. `id="restock_imeis"`), and add a `<script>` block (or extend the existing one near `validateRestockForm`) with:

```js
    (function() {
        const productSelect = document.querySelector('select[name="product_id"]');
        const imeisTextarea = document.getElementById('restock_imeis');
        if (!productSelect || !imeisTextarea) return;

        function toggleImeiRequirement() {
            const selectedOption = productSelect.options[productSelect.selectedIndex];
            const productTracksImei = selectedOption && selectedOption.dataset.tracksImei === '1';
            const wrapper = imeisTextarea.closest('div');
            if (productTracksImei) {
                if (wrapper) wrapper.classList.remove('hidden');
                imeisTextarea.required = true;
            } else {
                if (wrapper) wrapper.classList.add('hidden');
                imeisTextarea.required = false;
            }
        }

        productSelect.addEventListener('change', toggleImeiRequirement);
        toggleImeiRequirement();
    })();
```

Confirm the exact `name` attribute of the product `<select>` (assumed `product_id` per the restock form's field naming convention — verify from the fresh read) and the wrapping element structure around the textarea (assumed a `<div>` wrapper, matching the pattern used elsewhere in this same form for conditional field groups) before finalizing selectors.

- [ ] **Step 4: Update `validateRestockForm` to check per-product `tracks_imei`**

Re-read `views/suppliers.ejs:263-280` fresh. Replace:
```js
function validateRestockForm(form) {
    const planTier = '<%= planTier %>';
    if (planTier !== 'enterprise') {
        return true;
    }
    const qty = parseInt(form.quantity.value) || 0;
    const imeisVal = form.imeis ? form.imeis.value.trim() : '';
    const imeiList = imeisVal.split(',').map(i => i.trim()).filter(i => i.length > 0);
    if (imeiList.length !== qty) {
        alert(`Gagal memproses PO: Jumlah IMEI yang diinput (${imeiList.length}) harus tepat sama dengan Jumlah Qty (${qty}).\nHarap periksa kembali.`);
        return false;
    }
    return true;
}
```
with:
```js
function validateRestockForm(form) {
    const planTier = '<%= planTier %>';
    if (planTier !== 'enterprise') {
        return true;
    }
    const productSelect = form.product_id;
    const selectedOption = productSelect ? productSelect.options[productSelect.selectedIndex] : null;
    const productTracksImei = selectedOption && selectedOption.dataset.tracksImei === '1';
    if (!productTracksImei) {
        return true;
    }
    const qty = parseInt(form.quantity.value) || 0;
    const imeisVal = form.imeis ? form.imeis.value.trim() : '';
    const imeiList = imeisVal.split(',').map(i => i.trim()).filter(i => i.length > 0);
    if (imeiList.length !== qty) {
        alert(`Gagal memproses PO: Jumlah IMEI yang diinput (${imeiList.length}) harus tepat sama dengan Jumlah Qty (${qty}).\nHarap periksa kembali.`);
        return false;
    }
    return true;
}
```

- [ ] **Step 5: Manual verification**

Start the server, log in as Enterprise-plan owner, go to `/finance/suppliers`:
- Select a product with `tracks_imei = false` (e.g. an accessory) in the restock form → confirm the IMEI textarea hides and is not required; submit a restock without IMEI → succeeds.
- Select a product with `tracks_imei = true` → confirm the IMEI textarea shows and becomes required; submit with mismatched IMEI count vs quantity → confirm the existing alert still fires and blocks submission; submit with matching count → succeeds.
- Switch to a non-Enterprise (trial) company → confirm the entire IMEI UI still shows the existing disabled upgrade-prompt state (unchanged from before this task), regardless of which product is selected.
- Directly test `processRestock` server-side enforcement by crafting a request that bypasses the client-side gate (e.g. via curl/Postman with a non-Enterprise session posting `imeis`) → confirm the server still force-clears `imeis` exactly as before (verify `controllers/supplierController.js:114-134` truly untouched via `git diff` showing zero changes in that function).

- [ ] **Step 6: Commit**

```bash
git add views/suppliers.ejs
git commit -m "feat: gate restock IMEI textarea per-product via tracks_imei instead of plan-wide"
```

---

## Final Note

**Do NOT run `git push` for any commit in this plan.** Every task above ends with a local commit only. Wait for the user's explicit statement that the feature is mature/ready and their explicit approval before pushing anything to GitHub.
