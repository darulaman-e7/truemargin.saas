// ── legalController.js ─────────────────────────────────────────
// Menangani halaman statis legal: Kebijakan Privasi, Syarat Penggunaan, Refund

const privacyContent = `
<h2>1. Pendahuluan</h2>
<p>TrueMargin Enterprise ("kami", "Platform") menghormati privasi Anda. Kebijakan Privasi ini menjelaskan bagaimana kami mengumpulkan, menggunakan, menyimpan, dan melindungi informasi yang Anda berikan saat menggunakan layanan kami di <strong>truemargin.space</strong>.</p>
<p>Dengan mendaftar atau menggunakan Platform ini, Anda menyatakan telah membaca, memahami, dan menyetujui Kebijakan Privasi ini.</p>

<h2>2. Informasi yang Kami Kumpulkan</h2>
<p>Kami mengumpulkan informasi berikut:</p>
<ul>
    <li><strong>Data Identitas:</strong> Nama lengkap, alamat email, dan nama toko/ruko yang Anda daftarkan.</li>
    <li><strong>Data Aktivitas:</strong> Log transaksi, data penjualan, inventaris, karyawan, dan pengeluaran operasional yang Anda masukkan ke dalam sistem.</li>
    <li><strong>Data Teknis:</strong> Alamat IP, jenis browser, sistem operasi, dan waktu akses -- untuk keperluan keamanan dan Audit Trail sistem.</li>
    <li><strong>Data Pembayaran:</strong> Informasi transaksi pembayaran paket berlangganan diproses melalui <strong>Midtrans</strong> (penyedia payment gateway terpercaya). Kami tidak menyimpan data kartu kredit/debit Anda secara langsung.</li>
</ul>

<h2>3. Penggunaan Informasi</h2>
<p>Informasi yang kami kumpulkan digunakan untuk:</p>
<ul>
    <li>Menyediakan, mengoperasikan, dan meningkatkan layanan Platform TrueMargin.</li>
    <li>Mengautentikasi identitas pengguna dan mencegah akses tidak sah.</li>
    <li>Memproses pembayaran berlangganan dan mengelola status paket Anda.</li>
    <li>Mengirimkan siaran sistem (broadcast) terkait pemeliharaan atau pembaruan layanan.</li>
    <li>Merespons pertanyaan, laporan bug, dan permintaan dukungan teknis.</li>
    <li>Memenuhi kewajiban hukum yang berlaku di Republik Indonesia.</li>
</ul>

<h2>4. Keamanan Data</h2>
<p>Kami menerapkan langkah-langkah keamanan teknis yang mencakup:</p>
<ul>
    <li>Enkripsi password menggunakan algoritma <strong>bcrypt</strong> dengan salt rounds.</li>
    <li>Proteksi CSRF (Cross-Site Request Forgery) pada seluruh formulir.</li>
    <li>Rate limiting untuk mencegah serangan brute force pada endpoint autentikasi.</li>
    <li>HTTP security headers melalui Helmet.js.</li>
    <li>Isolasi data per tenant -- data toko Anda tidak dapat diakses oleh toko lain.</li>
</ul>

<h2>5. Pembagian Informasi kepada Pihak Ketiga</h2>
<p>Kami <strong>tidak menjual</strong> data pribadi Anda kepada pihak ketiga. Informasi hanya dibagikan kepada:</p>
<ul>
    <li><strong>Midtrans</strong> -- untuk pemrosesan pembayaran berlangganan.</li>
    <li><strong>Pihak berwajib</strong> -- jika diwajibkan oleh hukum atau perintah pengadilan yang sah di Indonesia.</li>
</ul>

<h2>6. Retensi Data</h2>
<p>Data akun dan transaksi Anda disimpan selama akun aktif dan hingga 90 (sembilan puluh) hari setelah penutupan atau penghapusan akun, kecuali diwajibkan disimpan lebih lama oleh hukum yang berlaku.</p>

<h2>7. Hak Pengguna</h2>
<p>Anda berhak untuk:</p>
<ul>
    <li>Mengakses data pribadi yang kami simpan tentang Anda.</li>
    <li>Meminta koreksi atas data yang tidak akurat.</li>
    <li>Meminta penghapusan data (right to erasure) dengan menghubungi kami.</li>
    <li>Mencabut persetujuan terhadap pemrosesan data kapan saja.</li>
</ul>

<h2>8. Cookie</h2>
<p>Platform menggunakan <strong>session cookie</strong> yang diperlukan untuk mempertahankan sesi login Anda. Cookie ini bersifat teknis dan tidak digunakan untuk pelacakan iklan atau analitik pihak ketiga.</p>

<h2>9. Perubahan Kebijakan</h2>
<p>Kami berhak mengubah Kebijakan Privasi ini sewaktu-waktu. Perubahan material akan diberitahukan melalui siaran sistem di Platform atau melalui email yang terdaftar. Penggunaan Platform setelah pembaruan berlaku berarti Anda menyetujui kebijakan yang diperbarui.</p>

<h2>10. Hukum yang Berlaku</h2>
<p>Kebijakan Privasi ini diatur oleh dan ditafsirkan berdasarkan hukum Republik Indonesia, termasuk UU No. 11 Tahun 2008 tentang Informasi dan Transaksi Elektronik (ITE) dan Peraturan Pemerintah terkait perlindungan data pribadi.</p>
`;

const termsContent = `
<h2>1. Penerimaan Syarat</h2>
<p>Dengan mengakses atau menggunakan Platform TrueMargin Enterprise, Anda menyatakan bahwa Anda telah membaca, memahami, dan setuju untuk terikat oleh Syarat Penggunaan ini. Jika Anda tidak menyetujui syarat ini, harap tidak menggunakan Platform.</p>

<h2>2. Deskripsi Layanan</h2>
<p>TrueMargin adalah platform SaaS (Software as a Service) berbasis web untuk manajemen keuangan, inventaris, dan operasional jaringan ritel Apple Store. Layanan mencakup:</p>
<ul>
    <li>Manajemen multi-cabang dan inventaris iPhone</li>
    <li>Sistem kasir POS (Point of Sale)</li>
    <li>Laporan keuangan dan jurnal transaksi</li>
    <li>Manajemen karyawan dan payroll</li>
    <li>Manajemen supplier dan purchase order</li>
    <li>Audit trail keamanan sistem</li>
</ul>

<h2>3. Akun & Keamanan</h2>
<p>Anda bertanggung jawab penuh atas:</p>
<ul>
    <li>Kerahasiaan kredensial login (email dan password) akun Anda.</li>
    <li>Seluruh aktivitas yang terjadi di bawah akun Anda.</li>
    <li>Memberikan informasi yang akurat dan lengkap saat pendaftaran.</li>
    <li>Segera memberitahu kami jika terjadi akses tidak sah ke akun Anda.</li>
</ul>
<p>Kami berhak menangguhkan atau menghapus akun yang terbukti melanggar syarat ini atau melakukan aktivitas berbahaya.</p>

<h2>4. Paket Berlangganan & Pembayaran</h2>
<p>TrueMargin menawarkan beberapa paket berlangganan berbayar. Dengan berlangganan:</p>
<ul>
    <li>Pembayaran diproses melalui Midtrans dan bersifat final kecuali ditentukan lain dalam Kebijakan Refund.</li>
    <li>Paket aktif berlaku untuk periode yang tercantum dan akan berakhir jika tidak diperpanjang.</li>
    <li>Setelah masa berlaku paket berakhir, akun akan kembali ke status Paket Percobaan (Trial) dengan pembatasan fitur.</li>
    <li>Kami berhak mengubah harga paket dengan pemberitahuan minimal 30 hari sebelumnya.</li>
</ul>

<h2>5. Batasan Penggunaan</h2>
<p>Anda dilarang untuk:</p>
<ul>
    <li>Menggunakan Platform untuk tujuan ilegal atau yang melanggar hukum Indonesia.</li>
    <li>Mencoba membobol, meretas, atau mengganggu keamanan sistem.</li>
    <li>Menyalahgunakan fitur rate limiting atau mencoba melakukan serangan DoS/DDoS.</li>
    <li>Menyalin, mendistribusikan, atau menjual ulang Platform tanpa izin tertulis.</li>
    <li>Memasukkan data palsu, tidak akurat, atau menyesatkan ke dalam sistem.</li>
    <li>Menggunakan satu akun untuk beberapa bisnis tanpa izin.</li>
</ul>

<h2>6. Ketersediaan Layanan (SLA)</h2>
<p>Kami berkomitmen untuk menjaga ketersediaan Platform semaksimal mungkin. Namun, kami tidak menjamin ketersediaan 100% dan tidak bertanggung jawab atas kerugian yang disebabkan oleh:</p>
<ul>
    <li>Pemeliharaan terjadwal yang telah diberitahukan sebelumnya.</li>
    <li>Gangguan infrastruktur pihak ketiga (hosting, internet, DNS).</li>
    <li>Keadaan kahar (force majeure) di luar kendali kami.</li>
</ul>

<h2>7. Kepemilikan Intelektual</h2>
<p>Seluruh elemen Platform -- termasuk kode sumber, desain, logo, nama "TrueMargin", dan konten -- adalah milik eksklusif TrueMargin Enterprise dan dilindungi oleh hukum hak cipta Indonesia. Anda diberikan lisensi terbatas, non-eksklusif, dan tidak dapat dipindahtangankan untuk menggunakan Platform sesuai syarat ini.</p>

<h2>8. Data Pengguna</h2>
<p>Anda memiliki seluruh data bisnis yang Anda masukkan ke Platform. Kami tidak mengklaim kepemilikan atas data Anda. Lihat Kebijakan Privasi untuk detail pengelolaan data.</p>

<h2>9. Pembatasan Tanggung Jawab</h2>
<p>Sejauh diizinkan hukum yang berlaku, TrueMargin Enterprise tidak bertanggung jawab atas kerugian tidak langsung, insidental, khusus, atau konsekuensial yang timbul dari penggunaan atau ketidakmampuan menggunakan Platform, termasuk kehilangan data, kehilangan pendapatan, atau gangguan bisnis.</p>

<h2>10. Penghentian Layanan</h2>
<p>Kami berhak menghentikan atau menangguhkan akses Anda ke Platform, dengan atau tanpa pemberitahuan, jika Anda melanggar syarat ini. Anda juga dapat menghentikan penggunaan kapan saja dengan menghubungi kami.</p>

<h2>11. Perubahan Syarat</h2>
<p>Kami dapat memperbarui Syarat Penggunaan ini sewaktu-waktu. Versi terbaru akan selalu tersedia di halaman ini dengan tanggal pembaruan yang tercantum. Penggunaan Platform setelah pembaruan berarti Anda menerima syarat yang baru.</p>

<h2>12. Hukum yang Berlaku & Penyelesaian Sengketa</h2>
<p>Syarat Penggunaan ini diatur oleh hukum Republik Indonesia. Sengketa yang timbul akan diselesaikan secara musyawarah terlebih dahulu. Jika tidak tercapai kesepakatan, sengketa diselesaikan melalui pengadilan yang berwenang di Indonesia.</p>
`;

const refundContent = `
<h2>1. Komitmen Kepuasan Pengguna</h2>
<p>TrueMargin Enterprise berkomitmen memberikan layanan terbaik kepada seluruh pengguna. Kebijakan Refund ini menjelaskan kondisi di mana pengembalian dana dapat dipertimbangkan.</p>

<h2>2. Masa Garansi Uang Kembali</h2>
<p>Kami menawarkan <strong>garansi uang kembali 7 (tujuh) hari</strong> untuk pembelian paket baru dengan ketentuan berikut:</p>
<ul>
    <li>Permintaan refund diajukan dalam 7 hari kalender sejak tanggal pembayaran.</li>
    <li>Pengguna belum menggunakan fitur premium secara signifikan (tidak lebih dari 10 transaksi tercatat).</li>
    <li>Alasan refund adalah ketidaksesuaian fitur yang dijanjikan dengan yang tersedia.</li>
</ul>

<h2>3. Kondisi yang Tidak Memenuhi Syarat Refund</h2>
<p>Refund <strong>tidak dapat diproses</strong> dalam kondisi berikut:</p>
<ul>
    <li>Permintaan diajukan setelah 7 hari kalender dari tanggal pembayaran.</li>
    <li>Akun terbukti melanggar Syarat Penggunaan (penyalahgunaan, peretasan, dll).</li>
    <li>Perpanjangan paket yang sudah aktif dan sudah digunakan.</li>
    <li>Alasan yang bersifat subjektif (tidak suka desain, berubah pikiran, dll).</li>
    <li>Gangguan layanan akibat pemeliharaan terjadwal yang sudah diberitahukan.</li>
</ul>

<h2>4. Proses Pengajuan Refund</h2>
<p>Untuk mengajukan refund, ikuti langkah berikut:</p>
<ul>
    <li>Hubungi tim kami melalui WhatsApp ke <strong>085600841078</strong> dengan format pesan: <em>"Refund [Nama Toko] [Nomor Order Midtrans]"</em>.</li>
    <li>Sertakan alasan refund yang jelas dan bukti pembayaran (screenshot/order ID).</li>
    <li>Tim kami akan merespons dalam 1x24 jam kerja.</li>
    <li>Jika disetujui, proses pengembalian dana memakan waktu 7-14 hari kerja tergantung metode pembayaran asal.</li>
</ul>

<h2>5. Metode Pengembalian Dana</h2>
<p>Pengembalian dana dilakukan ke rekening atau metode pembayaran yang sama dengan yang digunakan saat pembelian:</p>
<ul>
    <li>Transfer Bank: 3-7 hari kerja</li>
    <li>E-Wallet (GoPay, OVO, DANA): 1-3 hari kerja</li>
    <li>Kartu Kredit/Debit: 7-14 hari kerja (tergantung kebijakan bank penerbit)</li>
</ul>

<h2>6. Biaya Administrasi</h2>
<p>Refund yang disetujui akan dikurangi biaya administrasi payment gateway sebesar <strong>2% dari total pembayaran</strong> atau maksimal Rp 10.000, mana yang lebih kecil. Biaya ini merupakan biaya yang dibebankan oleh penyedia payment gateway (Midtrans) yang tidak dapat dikembalikan.</p>

<h2>7. Kompensasi Non-Tunai</h2>
<p>Sebagai alternatif refund tunai, kami dapat menawarkan <strong>perpanjangan masa berlangganan gratis</strong> atau <strong>upgrade paket</strong> sebagai bentuk kompensasi atas gangguan layanan yang disebabkan oleh pihak kami.</p>

<h2>8. Hubungi Kami</h2>
<p>Untuk pertanyaan tentang kebijakan refund atau pengajuan klaim, hubungi kami melalui:</p>
<ul>
    <li><strong>WhatsApp:</strong> <a href="https://wa.me/6285600841078" style="color:#4ade80;">085600841078</a></li>
    <li><strong>Jam Operasional:</strong> Senin - Jumat, 08.00 - 17.00 WIB</li>
</ul>
`;

exports.getPrivacy = (req, res) => {
    res.render('legal', {
        title: 'Kebijakan Privasi',
        content: privacyContent
    });
};

exports.getTerms = (req, res) => {
    res.render('legal', {
        title: 'Syarat & Ketentuan Penggunaan',
        content: termsContent
    });
};

exports.getRefund = (req, res) => {
    res.render('legal', {
        title: 'Kebijakan Pengembalian Dana (Refund)',
        content: refundContent
    });
};
