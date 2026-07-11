const mysql = require('mysql2');
require('dotenv').config();

// Main DB Connection Pool (default)
const mainPool = mysql.createPool({
    host:               process.env.DB_HOST || '127.0.0.1',
    port:               process.env.DB_PORT || 3306,
    user:               process.env.DB_USER || 'root',
    password:           process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : '',
    database:           process.env.DB_DATABASE || 'iphone_finance_db',
    waitForConnections: true,
    connectionLimit:    10,
    queueLimit:         0
});

const mainPromisePool = mainPool.promise();

// Cache for tenant connection pools & DB configurations to prevent repeated lookups
// tenantPools stores: companyId -> { pool, lastAccessed }
const tenantPools = new Map();
const tenantConfigs = new Map();

// Periodic connection pool reaper to prevent memory leaks and database connection exhaustion (Industrial Scale)
setInterval(async () => {
    const now = Date.now();
    const idleTimeout = 15 * 60 * 1000; // 15 menit idle
    for (const [companyId, entry] of tenantPools.entries()) {
        if (now - entry.lastAccessed > idleTimeout) {
            console.log(`🔌 [Multi-DB Manager] Closing idle connection pool for Company ID ${companyId}`);
            try {
                await entry.pool.end();
            } catch (err) {
                console.error(`❌ [Multi-DB Manager] Error closing pool for Company ID ${companyId}:`, err.message);
            }
            tenantPools.delete(companyId);
            tenantConfigs.delete(companyId);
        }
    }
}, 5 * 60 * 1000); // Menjalankan pembersihan setiap 5 menit

/**
 * Resolves the appropriate database connection pool based on companyId.
 * If the company has custom DB settings, returns a dedicated tenant connection pool.
 * Otherwise, falls back to the main DB promise pool.
 */
async function getPool(companyId) {
    if (!companyId) return mainPromisePool;

    // Check pool cache first
    if (tenantPools.has(companyId)) {
        const entry = tenantPools.get(companyId);
        entry.lastAccessed = Date.now();
        return entry.pool;
    }

    // Check if configuration lookup was already performed and resolved to main DB
    if (tenantConfigs.has(companyId) && !tenantConfigs.get(companyId)) {
        return mainPromisePool;
    }

    try {
        // Query database configuration using main DB pool
        const [rows] = await mainPromisePool.query(
            'SELECT db_host, db_port, db_user, db_password, db_name FROM companies WHERE id = ?',
            [companyId]
        );

        if (rows.length > 0 && rows[0].db_host && rows[0].db_name) {
            const config = rows[0];
            console.log(`🔌 [Multi-DB Manager] Creating connection pool for Company ID ${companyId} (${config.db_name} @ ${config.db_host})`);
            
            const newPool = mysql.createPool({
                host:               config.db_host,
                port:               config.db_port || 3306,
                user:               config.db_user,
                password:           config.db_password || '',
                database:           config.db_name,
                waitForConnections: true,
                connectionLimit:    5,
                queueLimit:         0,
                connectTimeout:     5000,   // 5 detik batas waktu koneksi
                acquireTimeout:     5000    // 5 detik batas waktu penarikan pool
            }).promise();

            tenantPools.set(companyId, { pool: newPool, lastAccessed: Date.now() });
            tenantConfigs.set(companyId, config);
            return newPool;
        } else {
            // No custom database, flag as using main DB
            tenantConfigs.set(companyId, null);
            return mainPromisePool;
        }
    } catch (err) {
        console.error(`❌ [Multi-DB Manager] Error loading database config for Company ID ${companyId}:`, err.message);
        return mainPromisePool; // Fallback to main DB pool on error
    }
}

// Proxy object wrapping the main DB pool. Intercepts calls to retrieve/execute
// queries on the correct physical database for the current request context.
const dbProxy = new Proxy(mainPromisePool, {
    get(target, prop, receiver) {
        // Determine company ID from current request context via AsyncLocalStorage
        const store = global.asyncLocalStorage ? global.asyncLocalStorage.getStore() : null;
        const companyId = store && store.session ? store.session.companyId : null;

        if (typeof target[prop] === 'function') {
            return async function (...args) {
                // Determine if this query targets global master tables (must run on main DB)
                let useMainDb = false;
                const queryStr = typeof args[0] === 'string' ? args[0].toLowerCase() : '';
                
                const masterTables = ['companies', 'invoices', 'users', 'saas_settings', 'promo_codes', 'support_tickets', 'system_broadcasts'];
                if (masterTables.some(table => queryStr.includes(table))) {
                    useMainDb = true;
                }

                const activePool = useMainDb ? mainPromisePool : await getPool(companyId);
                return activePool[prop](...args);
            };
        }
        return Reflect.get(target, prop, receiver);
    }
});

module.exports = dbProxy;