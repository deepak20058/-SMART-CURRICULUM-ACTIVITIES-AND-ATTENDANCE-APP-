const db = require("../db");

let tableEnsured = false;

async function ensureSettingsTable() {
    if (tableEnsured) return;
    await db.query(`
        CREATE TABLE IF NOT EXISTS system_settings (
            setting_key VARCHAR(64) PRIMARY KEY,
            setting_value VARCHAR(255) NOT NULL,
            updated_by INT DEFAULT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
    `);
    await db.query(`
        INSERT IGNORE INTO system_settings (setting_key, setting_value)
        VALUES ('attendance_threshold', '75')
    `);
    tableEnsured = true;
}

async function getAttendanceThreshold() {
    try {
        await ensureSettingsTable();
        const [rows] = await db.execute(
            "SELECT setting_value FROM system_settings WHERE setting_key = 'attendance_threshold' LIMIT 1"
        );
        if (rows.length > 0) {
            const val = Number(rows[0].setting_value);
            if (Number.isFinite(val) && val >= 1 && val <= 100) {
                return Math.round(val * 10) / 10;
            }
        }
    } catch (err) {
        console.error("Failed to fetch attendance threshold:", err.message);
    }
    return 75;
}

async function setAttendanceThreshold(newThreshold, adminUserId = null) {
    await ensureSettingsTable();
    const num = Math.round(Number(newThreshold) * 10) / 10;
    if (!Number.isFinite(num) || num < 1 || num > 100) {
        throw new Error("Attendance eligibility percentage must be between 1 and 100.");
    }

    await db.execute(
        `INSERT INTO system_settings (setting_key, setting_value, updated_by)
         VALUES ('attendance_threshold', ?, ?)
         ON DUPLICATE KEY UPDATE
            setting_value = VALUES(setting_value),
            updated_by = VALUES(updated_by)`,
        [String(num), adminUserId]
    );
    return num;
}

module.exports = {
    getAttendanceThreshold,
    setAttendanceThreshold
};
