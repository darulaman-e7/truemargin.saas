// ============================================================
// scope.js — Helper Pembatasan Data Berdasarkan Cabang (Branch Scoping)
// ============================================================
// Owner (dan super_admin saat impersonasi belum aktif) melihat SEMUA
// cabang di perusahaannya. Manager dan karyawan dibatasi hanya pada
// cabang tempat mereka ditugaskan (req.session.branchId).

/**
 * getEffectiveBranchId — Menentukan cabang efektif untuk query data.
 * @param {object} req - Express request (harus punya req.session)
 * @returns {number|null} null berarti tidak dibatasi (lihat semua cabang)
 */
function getEffectiveBranchId(req) {
    const role = req.session.userRole;
    if (role === 'owner' || role === 'super_admin') {
        return null;
    }
    return req.session.branchId;
}

/**
 * assertBranchOwnership — Memastikan sebuah cabang benar terdaftar
 * di bawah perusahaan (company) yang bersangkutan. Mencegah serangan
 * lintas-tenant (cross-tenant) di mana ID cabang milik perusahaan lain
 * dipaksakan lewat form/body request.
 * @param {object} db - pool atau connection dengan method .query()
 * @param {number} branchId
 * @param {number} companyId
 * @returns {Promise<boolean>}
 */
async function assertBranchOwnership(db, branchId, companyId) {
    const [rows] = await db.query(
        'SELECT id FROM branches WHERE id = ? AND company_id = ?',
        [branchId, companyId]
    );
    return rows.length > 0;
}

module.exports = { getEffectiveBranchId, assertBranchOwnership };
