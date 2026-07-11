# Desain: Rombak Tata Letak Halaman `/finance/employees`

**Tanggal:** 2026-07-11
**Status:** Disetujui (menunggu review spec)
**Cakupan:** Penulisan ulang `views/employees.ejs` saja. Tanpa perubahan controller, route, atau database. **Tanpa perubahan warna** — hanya penataan ulang kartu & tata letak.

---

## 1. Tujuan

Membuat halaman Penggajian & Manajemen Staf (`/finance/employees`) tampil **lebih rapi, ringan, dan enak dipandang** melalui penataan ulang kartu dan tata letak. **Warna dan palet tidak diubah** — tetap memakai skema yang sudah ada di halaman ini (emerald/sky/indigo/slate). Perbaikan murni pada struktur, spasi, hierarki, dan susunan kartu.

## 2. Prinsip & Batasan

- **Hanya ubah `views/employees.ejs`.** Tidak ada perubahan pada controller (`financeController.getEmployeePage`), route, atau skema DB.
- Endpoint & fungsi yang sudah ada dipakai apa adanya:
  - `POST /finance/employees/add`
  - `POST /finance/employees/edit`
  - `GET /finance/employees/delete/:id`
  - `POST /finance/salary/pay`
  - Fungsi JS: `openPayrollModal`, `closePayrollModal`, `updatePayrollTotal`, `openEmployeeModal`, `closeEmployeeModal`
- **Gaya:** pertahankan warna & palet yang sudah ada (emerald/sky/indigo/slate, latar `slate-50`), font Outfit, kelas `clay-card`/`clay-input`. **Tidak menambah warna baru** (tidak memakai aksen emas). Perbaikan hanya pada tata letak: lebih lapang, hierarki jelas, spasi konsisten, kartu tersusun rapi.
- Interaktivitas baru (tab, filter cabang, cari nama) adalah **client-side JS murni** — tanpa reload, tanpa endpoint baru.

## 3. Data yang Tersedia (dari controller, tidak diubah)

`res.render('employees', { branches, employees, currentMonth, payrollHistory })`

- `branches[]`: `{ id, name, ... }`
- `employees[]`: `{ id, name, position, branch_id, branch_name, salary, commission_earnings, total_salary, salary_status ('Sudah Dibayar' | 'Belum Dibayar') }`
- `currentMonth`: string, mis. "Juli 2026"
- `payrollHistory[]`: `{ employee_name, employee_position, branch_name, period_month, base_salary, commission, total_amount, paid_at }`

Semua KPI dihitung inline di template dari array `employees`. Tidak ada data baru yang dibutuhkan.

## 4. Struktur Halaman (atas → bawah)

### A. Header Bar
- Badge "SDM & Payroll", judul "Penggajian & Manajemen Staf", subjudul periode `currentMonth`.
- Kanan: tombol **`+ Tambah Staf`** (warna emerald yang sudah dipakai untuk aksi utama) yang membuka **modal form tambah staf** (form dipindah dari sidebar lama ke modal).

### B. Baris KPI (4 kartu ringkasan)
Dihitung inline dari `employees`:

| Kartu | Perhitungan |
|---|---|
| Total Staf Aktif | `employees.length` |
| Total Payroll Bulan Ini | Σ `total_salary` |
| Sudah Dibayar | jumlah `salary_status === 'Sudah Dibayar'` |
| Belum Dibayar | jumlah `salary_status !== 'Sudah Dibayar'` |

Semua kartu KPI memakai `clay-card` putih yang sudah ada, dibedakan lewat ikon berwarna yang sudah dipakai di app (emerald/sky/indigo). Tanpa warna baru. Nilai uang diformat `toLocaleString('id-ID')`.

### C. Tab
Dua tab client-side: **Staf Aktif** (default aktif) dan **Riwayat Penggajian**. Klik tab menampilkan panel terkait dan menyembunyikan yang lain; tab aktif diberi gaya menonjol.

### D. Panel "Staf Aktif"
- Baris kontrol: **kotak cari nama** (kiri) + **dropdown filter cabang** (kanan, opsi diisi dari `branches`, plus opsi "Semua Cabang").
- **Grid kartu staf** lebar penuh, responsif: 1 kolom (mobile) → 2 (md) → 3 (xl).
- Tiap kartu memuat: avatar inisial, nama, jabatan, cabang, gaji pokok, komisi, **total gaji** (menonjol), badge status (LUNAS/PENDING), tombol aksi:
  - **Bayar** (hanya bila `salary_status === 'Belum Dibayar'`) → `openPayrollModal(...)`
  - **Edit** → `openEmployeeModal(...)`
  - **Hapus** → link ke `/finance/employees/delete/:id` dengan `confirm(...)`
  - Semua memakai atribut `data-*` identik dengan implementasi sekarang.
- Setiap kartu punya atribut `data-name` (huruf kecil) dan `data-branch` untuk mendukung cari & filter.
- **Cari/filter** menyembunyikan kartu yang tidak cocok via JS (`style.display`).
- **Empty state** elegan bila `employees.length === 0`.
- **No-match state:** pesan "Tidak ada staf yang cocok" muncul bila hasil filter/cari kosong.

### E. Panel "Riwayat Penggajian"
Tabel `payrollHistory` yang dipoles (kolom sama: Staf, Cabang, Periode, Gaji Pokok, Komisi, Total, Tanggal Dibayar). Disembunyikan sampai tab-nya dipilih. Empty state bila kosong.

### F. Modal
- **Modal Edit Staf** — dipertahankan apa adanya.
- **Modal Bayar Gaji** — dipertahankan apa adanya.
- **Modal Tambah Staf (baru)** — memindahkan form "Daftarkan Staf Baru" dari sidebar lama ke modal; field identik (nama, jabatan/posisi, cabang, gaji pokok, email opsional, password). Dipicu tombol `+ Tambah Staf`.

## 5. Penanganan Error / Edge Case

- **Belum ada cabang (`branches.length === 0`):** di dalam modal tambah staf tampilkan peringatan + link ke `/branches` (seperti perilaku sekarang). Tombol `+ Tambah Staf` tetap dapat diklik untuk memunculkan peringatan tersebut.
- **Belum ada staf:** empty state di grid; KPI menampilkan nol/`Rp 0`.
- **Filter/cari tanpa hasil:** tampilkan pesan "Tidak ada staf yang cocok".
- **Riwayat kosong:** empty state pada panel Riwayat.
- Semua nilai uang tetap `toLocaleString('id-ID')`.

## 6. Pengujian (manual — perubahan murni UI)

Jalankan aplikasi (`npm start`), buka `/finance/employees`, verifikasi:

1. Keempat KPI menampilkan angka yang benar sesuai data staf.
2. Beralih tab Staf Aktif ↔ Riwayat Penggajian berfungsi.
3. Kotak cari menyaring kartu berdasarkan nama.
4. Dropdown filter cabang menyaring kartu berdasarkan cabang; "Semua Cabang" menampilkan semua.
5. Tombol **Bayar** membuka modal payroll dengan data benar & submit ke `/finance/salary/pay`.
6. Tombol **Edit** membuka modal edit terisi & submit ke `/finance/employees/edit`.
7. Tombol **Hapus** memicu konfirmasi & menuju endpoint delete.
8. Tombol **+ Tambah Staf** membuka modal & submit ke `/finance/employees/add`; peringatan cabang muncul bila belum ada cabang.
9. Tampilan responsif: grid kartu 1/2/3 kolom sesuai lebar layar; header & kontrol tidak berantakan di mobile.

## 7. Di Luar Cakupan (YAGNI)

- Tidak ada perubahan backend, endpoint baru, atau paginasi server-side.
- Tidak ada perubahan pada halaman/rute lain.
- Tidak ada refactor CSS global di luar penggunaan kelas yang sudah tersedia.
- **Tidak ada perubahan warna/palet.** Hanya penataan ulang kartu, spasi, dan tata letak.
