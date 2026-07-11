const GUIDE_SECTIONS = {
    super_admin: {
        roleLabel: 'Super Admin',
        menuItems: [
            {
                key: 'super_admin_dashboard',
                label: 'Platform Dashboard',
                route: '/super-admin/dashboard',
                tourText: 'Ringkasan seluruh tenant, MRR, dan kesehatan sistem.',
                fullDesc: 'Ringkasan seluruh tenant yang terdaftar di platform, termasuk status langganan dan kesehatan database.',
                functions: [
                    'Melihat ringkasan jumlah tenant aktif',
                    'Approve / reject invoice pembayaran manual tenant',
                    'Mengirim email test konfigurasi Resend'
                ],
                constraints: ['Tidak menampilkan data transaksi internal tenant manapun']
            },
            {
                key: 'super_admin_companies',
                label: 'Tenant & Lisensi',
                route: '/super-admin/companies',
                tourText: 'Kelola pendaftaran tenant, perpanjang atau suspend lisensi.',
                fullDesc: 'Kelola seluruh perusahaan (tenant) yang terdaftar: perpanjang masa aktif, suspend, atau aktifkan kembali.',
                functions: ['Extend masa langganan tenant', 'Suspend / unsuspend tenant', 'Melihat detail invoice tenant'],
                constraints: ['Perubahan di sini langsung memengaruhi akses login seluruh user tenant terkait']
            },
            {
                key: 'super_admin_broadcasts',
                label: 'Siaran Global',
                route: '/super-admin/broadcasts',
                tourText: 'Kirim pengumuman yang tampil ke semua tenant.',
                fullDesc: 'Membuat pengumuman yang akan tampil sebagai banner di seluruh tenant aktif.',
                functions: ['Tambah siaran baru', 'Aktifkan / nonaktifkan siaran'],
                constraints: ['Hanya satu siaran aktif yang ditampilkan pada satu waktu']
            },
            {
                key: 'super_admin_tickets',
                label: 'Tiket Dukungan',
                route: '/super-admin/tickets',
                tourText: 'Balas tiket dukungan yang dikirim owner/manager tenant.',
                fullDesc: 'Membalas tiket bantuan yang dikirim oleh owner atau manager tenant lewat menu Hubungi Dukungan.',
                functions: ['Membalas tiket'],
                constraints: []
            },
            {
                key: 'super_admin_audit',
                label: 'Audit Log Sistem',
                route: '/super-admin/audit-logs',
                tourText: 'Lihat jejak aktivitas seluruh tenant di platform.',
                fullDesc: 'Jejak aktivitas (login, perubahan data) di seluruh tenant platform, terpisah dari audit log masing-masing tenant.',
                functions: ['Melihat daftar aktivitas platform-wide'],
                constraints: []
            }
        ],
        globalConstraints: [
            'Super Admin tidak memiliki permission tenant apapun secara langsung (finance, branches, users, billing, audit tenant) — untuk mengelola data tenant harus melalui fitur Impersonate pada halaman Tenant & Lisensi.',
            'Saat impersonate, sesi berjalan sebagai role Owner tenant tersebut sampai impersonate dihentikan.'
        ]
    },
    owner: {
        roleLabel: 'Owner',
        menuItems: [
            { key: 'dashboard', label: 'Dasbor Analitik', route: '/', tourText: 'Ringkasan performa seluruh cabang.', fullDesc: 'Ringkasan grafik penjualan, pengeluaran, dan performa seluruh cabang milik tenant.', functions: ['Melihat grafik & ringkasan finansial'], constraints: [] },
            { key: 'cashier', label: 'Kasir POS', route: '/finance/cashier', tourText: 'Catat penjualan dan kelola pembatalan transaksi.', fullDesc: 'Mencatat transaksi penjualan langsung ke pelanggan.', functions: ['Catat penjualan baru', 'Batalkan penjualan dalam 15 menit setelah dibuat (jika belum diretur)'], constraints: ['Pembatalan hanya berlaku 15 menit sejak transaksi dibuat'] },
            { key: 'finance', label: 'Gudang & Produk', route: '/finance', tourText: 'Kelola daftar produk dan stok.', fullDesc: 'Mengelola daftar produk, harga, dan stok per cabang.', functions: ['Tambah produk', 'Edit produk', 'Hapus produk'], constraints: [] },
            { key: 'suppliers', label: 'Supplier & Restok', route: '/finance/suppliers', tourText: 'Kelola data supplier dan proses restok.', fullDesc: 'Mengelola data supplier dan mencatat proses restok barang.', functions: ['Tambah / edit / hapus supplier', 'Restock produk'], constraints: [] },
            { key: 'transfers', label: 'Transfer Stok', route: '/finance/transfers', tourText: 'Pindahkan stok antar cabang.', fullDesc: 'Memindahkan stok produk dari satu cabang ke cabang lain.', functions: ['Buat transfer', 'Setujui transfer', 'Batalkan transfer', 'Tolak transfer'], constraints: [] },
            { key: 'returns', label: 'Retur Unit', route: '/finance/returns', tourText: 'Proses retur unit dari pelanggan.', fullDesc: 'Memproses pengembalian unit dari transaksi penjualan sebelumnya.', functions: ['Proses retur'], constraints: [] },
            { key: 'employees', label: 'Payroll & Staf', route: '/finance/employees', tourText: 'Kelola data karyawan dan penggajian.', fullDesc: 'Mengelola data karyawan dan proses penggajian.', functions: ['Tambah / edit / hapus data karyawan', 'Bayar gaji'], constraints: [] },
            { key: 'branches', label: 'Cabang Ritel', route: '/branches', tourText: 'Kelola daftar cabang toko.', fullDesc: 'Mengelola daftar cabang toko milik tenant.', functions: ['Tambah cabang', 'Edit cabang', 'Hapus cabang'], constraints: ['Hanya Owner yang bisa menambah/mengubah/menghapus cabang'] },
            { key: 'logs', label: 'Jurnal Transaksi', route: '/finance/logs', tourText: 'Lihat riwayat transaksi dan export Excel.', fullDesc: 'Riwayat lengkap transaksi keuangan, bisa diekspor ke Excel.', functions: ['Filter riwayat transaksi', 'Export ke Excel'], constraints: [] },
            { key: 'users', label: 'Manajemen Akun', route: '/auth/users', tourText: 'Kelola akun manager dan kasir.', fullDesc: 'Mendaftarkan dan mengelola akun manager/karyawan.', functions: ['Tambah akun', 'Edit akun', 'Reset password', 'Hapus akun'], constraints: ['Hanya Owner yang memiliki menu ini'] },
            { key: 'billing', label: 'Billing & Langganan', route: '/finance/billing', tourText: 'Kelola paket langganan dan pembayaran.', fullDesc: 'Mengelola paket langganan aktif dan status pembayaran.', functions: ['Pilih/upgrade paket', 'Lihat status pembayaran'], constraints: ['Hanya Owner yang memiliki menu ini'] },
            { key: 'audit', label: 'Audit Logs', route: '/auth/audit-logs', tourText: 'Lihat jejak aktivitas akun tenant ini.', fullDesc: 'Jejak aktivitas login dan perubahan data di tenant ini.', functions: ['Melihat daftar aktivitas'], constraints: ['Hanya Owner yang memiliki menu ini'] },
            { key: 'support', label: 'Hubungi Dukungan', route: '/finance/support', tourText: 'Kirim pertanyaan ke tim dukungan platform.', fullDesc: 'Mengirim tiket bantuan ke tim dukungan platform.', functions: ['Kirim tiket dukungan'], constraints: [] }
        ],
        globalConstraints: []
    },
    manager: {
        roleLabel: 'Manager',
        menuItems: [
            { key: 'dashboard', label: 'Dasbor Analitik', route: '/', tourText: 'Ringkasan performa cabang Anda.', fullDesc: 'Ringkasan grafik penjualan dan pengeluaran cabang Anda.', functions: ['Melihat grafik & ringkasan finansial'], constraints: [] },
            { key: 'cashier', label: 'Kasir POS', route: '/finance/cashier', tourText: 'Catat penjualan dan kelola pembatalan transaksi.', fullDesc: 'Mencatat transaksi penjualan langsung ke pelanggan.', functions: ['Catat penjualan baru', 'Batalkan penjualan dalam 15 menit setelah dibuat (jika belum diretur)'], constraints: ['Pembatalan hanya berlaku 15 menit sejak transaksi dibuat'] },
            { key: 'finance', label: 'Gudang & Produk', route: '/finance', tourText: 'Kelola daftar produk dan stok cabang Anda.', fullDesc: 'Mengelola daftar produk, harga, dan stok cabang Anda.', functions: ['Tambah produk', 'Edit produk', 'Hapus produk'], constraints: ['Hanya berlaku untuk produk milik cabang Anda sendiri'] },
            { key: 'suppliers', label: 'Supplier & Restok', route: '/finance/suppliers', tourText: 'Kelola data supplier dan proses restok.', fullDesc: 'Mengelola data supplier dan mencatat proses restok barang.', functions: ['Tambah / edit / hapus supplier', 'Restock produk'], constraints: [] },
            { key: 'transfers', label: 'Transfer Stok', route: '/finance/transfers', tourText: 'Pindahkan stok antar cabang.', fullDesc: 'Memindahkan stok produk dari/ke cabang Anda.', functions: ['Buat transfer', 'Setujui transfer', 'Batalkan transfer', 'Tolak transfer'], constraints: [] },
            { key: 'returns', label: 'Retur Unit', route: '/finance/returns', tourText: 'Proses retur unit dari pelanggan.', fullDesc: 'Memproses pengembalian unit dari transaksi penjualan sebelumnya.', functions: ['Proses retur'], constraints: [] },
            { key: 'employees', label: 'Payroll & Staf', route: '/finance/employees', tourText: 'Kelola data karyawan dan penggajian.', fullDesc: 'Mengelola data karyawan dan proses penggajian.', functions: ['Tambah / edit / hapus data karyawan', 'Bayar gaji'], constraints: [] },
            { key: 'branches', label: 'Cabang Ritel', route: '/branches', tourText: 'Lihat daftar cabang toko.', fullDesc: 'Melihat daftar cabang toko milik tenant.', functions: ['Melihat daftar cabang'], constraints: ['Manager hanya bisa melihat, tidak bisa menambah/mengubah/menghapus cabang'] },
            { key: 'logs', label: 'Jurnal Transaksi', route: '/finance/logs', tourText: 'Lihat riwayat transaksi dan export Excel.', fullDesc: 'Riwayat lengkap transaksi keuangan, bisa diekspor ke Excel.', functions: ['Filter riwayat transaksi', 'Export ke Excel'], constraints: [] },
            { key: 'support', label: 'Hubungi Dukungan', route: '/finance/support', tourText: 'Kirim pertanyaan ke tim dukungan platform.', fullDesc: 'Mengirim tiket bantuan ke tim dukungan platform.', functions: ['Kirim tiket dukungan'], constraints: [] }
        ],
        globalConstraints: [
            'Manager tidak memiliki menu Manajemen Akun, Billing & Langganan, atau Audit Logs — menu-menu ini hanya dimiliki Owner.',
            'Semua aksi kelola data (produk, transfer) dibatasi ke cabang tempat Manager ditugaskan.'
        ]
    },
    employee: {
        roleLabel: 'Karyawan / Kasir',
        menuItems: [
            { key: 'dashboard', label: 'Dasbor', route: '/', tourText: 'Ringkasan singkat aktivitas Anda.', fullDesc: 'Halaman ringkasan setelah login.', functions: ['Melihat ringkasan'], constraints: [] },
            { key: 'cashier', label: 'Kasir POS', route: '/finance/cashier', tourText: 'Catat penjualan dan batalkan transaksi Anda sendiri.', fullDesc: 'Mencatat transaksi penjualan langsung ke pelanggan.', functions: ['Catat penjualan baru', 'Batalkan penjualan sendiri dalam 15 menit setelah dibuat (jika belum diretur)'], constraints: ['Hanya bisa membatalkan transaksi milik sendiri', 'Pembatalan hanya berlaku 15 menit sejak transaksi dibuat'] }
        ],
        globalConstraints: [
            'Karyawan/Kasir hanya memiliki akses ke Dasbor dan Kasir POS — seluruh menu lain (produk, supplier, transfer, retur, payroll, cabang, akun, billing, audit) tidak terlihat dan akan ditolak (403) bila diakses langsung.'
        ]
    }
};

function getGuideScope(role) {
    const order = {
        super_admin: ['super_admin', 'owner', 'manager', 'employee'],
        owner: ['owner', 'manager', 'employee'],
        manager: ['manager', 'employee'],
        employee: ['employee']
    };
    return (order[role] || []).map(key => ({ key, ...GUIDE_SECTIONS[key] }));
}

module.exports = { GUIDE_SECTIONS, getGuideScope };
