const db = require('./config/db');
const bcrypt = require('bcryptjs');

async function tanamAkunOwner() {
    try {
        console.log('Memulai proses enkripsi kata sandi...');
        
        // Membersihkan data user lama agar tidak bentrok
        await db.query('DELETE FROM users');
        
        // Melakukan enkripsi password secara langsung di sistem backend
        const passwordMentah = 'owner123';
        const salt = await bcrypt.genSalt(10);
        const passwordTereskripsi = await bcrypt.hash(passwordMentah, salt);
        
        // Memasukkan data pemilik utama ke tabel users
        const query = `
            INSERT INTO users (name, email, password, role, branch_id) 
            VALUES ('Owner Utama TrueMargin', 'owner@iphonepro.com', ?, 'owner', NULL)
        `;
        
        await db.query(query, [passwordTereskripsi]);
        
        console.log('======================================================');
        console.log('SUKSES: Akun Owner Utama berhasil ditanam ke database!');
        console.log('Email   : owner@iphonepro.com');
        console.log('Password: owner123');
        console.log('======================================================');
        
        process.exit(0);
    } catch (error) {
        console.error('GAGAL menanam akun:', error.message);
        process.exit(1);
    }
}

tanamAkunOwner();