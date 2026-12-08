const path = require("path");
const mysql = require("../backend/node_modules/mysql2/promise");
const bcrypt = require("../backend/node_modules/bcrypt");
require("../backend/node_modules/dotenv").config({ path: path.join(__dirname, "../backend/.env") });

async function fixCSE() {
    const connection = await mysql.createConnection({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME
    });

    const passHash = await bcrypt.hash("student123", 10);
    const [u] = await connection.query(
        "INSERT INTO users (name, email, password, role, is_active, phone) VALUES (?, ?, ?, 'student', 1, '9876500001')",
        ["Aarav Sharma", "cse.student1@college.edu", passHash]
    );

    const [s] = await connection.query(
        "INSERT INTO students (user_id, register_number, department_id, semester_id, section_id, academic_year, phone) VALUES (?, 'REG2026CSE001', 1, 5, 1, '2026-2027', '9876500001')",
        [u.insertId]
    );
    const sId = s.insertId;

    const [subjs] = await connection.query("SELECT id FROM subjects WHERE department_id = 1");
    const dates = [
        '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06',
        '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13',
        '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'
    ];

    for (const sub of subjs) {
        await connection.query("INSERT IGNORE INTO student_subjects (student_id, subject_id) VALUES (?, ?)", [sId, sub.id]);
        for (const d of dates) {
            await connection.query("INSERT IGNORE INTO attendance (student_id, subject_id, date, status, remarks, marked_via) VALUES (?, ?, ?, 'P', 'Regular Lecture', 'manual')", [sId, sub.id, d]);
        }
    }

    console.log("Successfully added REG2026CSE001. Checking counts:");
    const [counts] = await connection.query("SELECT d.code, COUNT(s.id) as count FROM departments d JOIN students s ON d.id = s.department_id GROUP BY d.code");
    console.table(counts);

    await connection.end();
}

fixCSE();
