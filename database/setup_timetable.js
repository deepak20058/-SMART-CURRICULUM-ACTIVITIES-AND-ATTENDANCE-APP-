const path = require("path");
const mysql = require("../backend/node_modules/mysql2/promise");
require("../backend/node_modules/dotenv").config({ path: path.join(__dirname, "../backend/.env") });

const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const slots = [
    { start: "09:00:00", end: "09:55:00" },
    { start: "10:00:00", end: "10:55:00" },
    { start: "11:10:00", end: "12:05:00" },
    { start: "12:10:00", end: "13:05:00" },
    { start: "14:00:00", end: "14:55:00" }
];

const deptRooms = {
    CSE: { theory: "LH-201", lab: "CSE Lab-1" },
    ECE: { theory: "LH-301", lab: "ECE DSP Lab" },
    MECH: { theory: "LH-401", lab: "Thermal Lab" },
    CIVIL: { theory: "LH-501", lab: "Material Lab" }
};

async function setupTimetable() {
    let connection;
    try {
        connection = await mysql.createConnection({
            host: process.env.DB_HOST || "localhost",
            user: process.env.DB_USER || "root",
            password: process.env.DB_PASSWORD || "",
            database: process.env.DB_NAME || "smartedu"
        });

        console.log("Connected to MySQL:", process.env.DB_NAME);

        // Clear existing partial timetable and rebuild cleanly with 5 subjects per day
        await connection.query("DELETE FROM timetable");

        const [depts] = await connection.query("SELECT id, code FROM departments ORDER BY id ASC");
        const [sem5] = await connection.query("SELECT id FROM semesters WHERE number = 5 LIMIT 1");
        const sem5Id = sem5[0]?.id || 5;

        const rows = [];

        for (const dept of depts) {
            const [subjs] = await connection.query(
                "SELECT id, code, name, type FROM subjects WHERE department_id = ? ORDER BY code ASC LIMIT 5",
                [dept.id]
            );
            const [facs] = await connection.query(
                "SELECT id, faculty_id_code FROM faculty WHERE department_id = ? ORDER BY faculty_id_code ASC",
                [dept.id]
            );

            if (subjs.length === 0 || facs.length === 0) continue;

            const rooms = deptRooms[dept.code] || { theory: "Room 101", lab: "Lab 1" };

            for (let dayIdx = 0; dayIdx < days.length; dayIdx++) {
                const day = days[dayIdx];

                for (let periodIdx = 0; periodIdx < 5; periodIdx++) {
                    // Rotate subjects each day so every day has all 5 subjects in varied order
                    const subjIdx = (dayIdx + periodIdx) % subjs.length;
                    const subj = subjs[subjIdx];
                    const fac = facs[subjIdx % facs.length];
                    const slot = slots[periodIdx];
                    const classroom = subj.type === "lab" ? rooms.lab : rooms.theory;

                    rows.push([
                        day,
                        subj.id,
                        fac.id,
                        dept.id,
                        sem5Id,
                        null,
                        classroom,
                        slot.start,
                        slot.end
                    ]);
                }
            }
            console.log(`✓ Prepared 5 daily subjects (Mon-Sat = 30 periods) for ${dept.code}.`);
        }

        if (rows.length > 0) {
            await connection.query(
                `INSERT INTO timetable (day_of_week, subject_id, faculty_id, department_id, semester_id, section_id, classroom, start_time, end_time) VALUES ?`,
                [rows]
            );
            console.log(`✓ Inserted ${rows.length} timetable entries across all departments.`);
        }

        // Verify counts per department & day
        const [verify] = await connection.query(`
            SELECT d.code as dept, t.day_of_week, COUNT(*) as subjects_per_day
            FROM timetable t
            JOIN departments d ON t.department_id = d.id
            GROUP BY d.code, t.day_of_week
            ORDER BY d.code, FIELD(t.day_of_week, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday')
        `);
        console.table(verify);

    } catch (err) {
        console.error("Setup Timetable Error:", err);
        process.exit(1);
    } finally {
        if (connection) await connection.end();
    }
}

setupTimetable();
