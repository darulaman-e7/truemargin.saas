const { getGuideScope } = require('../config/guideContent');

exports.getPanduanPage = (req, res) => {
    const role = req.session.userRole;
    const sections = getGuideScope(role);
    res.render('panduan', { sections, tourAvailable: true });
};
