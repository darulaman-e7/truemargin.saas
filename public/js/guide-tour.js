function startGuideTour(role, menuItems) {
    const steps = menuItems
        .filter(item => document.querySelector(`[data-tour="${item.key}"]`))
        .map(item => {
            // Berikan ikon yang relevan di judul agar keliatan eksklusif
            let icon = '✦';
            if (item.key.includes('dashboard')) icon = '📊';
            else if (item.key.includes('cashier')) icon = '⚡';
            else if (item.key.includes('finance') || item.key.includes('product')) icon = '📦';
            else if (item.key.includes('supplier')) icon = '🤝';
            else if (item.key.includes('transfer')) icon = '🔄';
            else if (item.key.includes('return')) icon = '↩️';
            else if (item.key.includes('employee') || item.key.includes('staff')) icon = '👥';
            else if (item.key.includes('branch')) icon = '🏢';
            else if (item.key.includes('log')) icon = '📋';
            else if (item.key.includes('user')) icon = '🔐';
            else if (item.key.includes('billing')) icon = '💳';
            else if (item.key.includes('audit')) icon = '🛡️';
            else if (item.key.includes('support')) icon = '💬';

            return {
                element: `[data-tour="${item.key}"]`,
                popover: {
                    title: `<span style="font-size: 16px; margin-right: 4px;">${icon}</span> ${item.label}`,
                    description: item.tourText,
                    side: "right",
                    align: "start"
                }
            };
        });

    if (steps.length === 0) return;

    const driverObj = window.driver.js.driver({
        showProgress: true,
        animate: true,
        overlayColor: '#0f172a',
        overlayOpacity: 0.5, // Mengurangi kegelapan overlay agar lebih transparan dan bersih
        popoverClass: 'premium-tour-popover',
        stagePadding: 6, // Memberi ruang/padding manis di sekitar elemen yang disorot
        popoverOffset: 12, // Menjaga jarak popover dari elemen agar tidak menempel
        nextBtnText: 'Selanjutnya &rarr;',
        prevBtnText: '&larr; Kembali',
        doneBtnText: 'Selesai ✨',
        steps
    });

    driverObj.drive();
    return driverObj;
}

