const Finance = require('../models/financeModel');
const Branch = require('../models/branchModel');

exports.getDashboard = async (req, res) => {
    try {
        const userRole = req.session.userRole;
        const queryString = (req.url && req.url.includes('?')) ? req.url.substring(req.url.indexOf('?')) : '';
        
        if (userRole === 'super_admin') {
            return res.redirect('/super-admin/dashboard' + queryString);
        }
        
        if (userRole === 'employee') {
            return res.redirect('/finance/cashier' + queryString);
        }

        // Owner and Manager are redirected to the main finance dashboard page
        return res.redirect('/finance/dashboard' + queryString);
    } catch (error) {
        res.status(500).send("Gagal mengalihkan rute dasbor: " + error.message);
    }
};