const path = require("path");
const mysql = require("../backend/node_modules/mysql2/promise");
const bcrypt = require("../backend/node_modules/bcrypt");
require("../backend/node_modules/dotenv").config({ path: path.join(__dirname, "../backend/.env") });

async function updateCounts() {
    let connection;
    try {
        connection = await mysql.createConnection({
            host: process.env.DB_HOST || "localhost",
            user: process.env.DB_USER || "root",
            password: process.env.DB_PASSWORD || "",
            database: process.env.DB_NAME || "smartedu"
        });

        console.log("Connected to MySQL:", process.env.DB_NAME);

        // 1. Trim students to exactly 20 per department
        const [depts] = await connection.query("SELECT id, code, name FROM departments ORDER BY id ASC");

        for (const dept of depts) {
            let keepUserIds = [];

            if (dept.code === "CSE") {
                // Keep Suman (suman@gmail.com) + first 19 CSE students by register_number
                const [suman] = await connection.query(
                    "SELECT s.user_id FROM students s JOIN users u ON s.user_id = u.id WHERE u.email = 'suman@gmail.com' AND s.department_id = ?",
                    [dept.id]
                );
                if (suman.length > 0) keepUserIds.push(suman[0].user_id);

                const [others] = await connection.query(
                    `SELECT s.user_id FROM students s 
                     JOIN users u ON s.user_id = u.id 
                     WHERE s.department_id = ? AND u.email != 'suman@gmail.com' 
                     ORDER BY s.register_number ASC LIMIT ?`,
                    [dept.id, 20 - keepUserIds.length]
                );
                keepUserIds.push(...others.map(r => r.user_id));
            } else {
                const [first20] = await connection.query(
                    "SELECT user_id FROM students WHERE department_id = ? ORDER BY register_number ASC LIMIT 20",
                    [dept.id]
                );
                keepUserIds = first20.map(r => r.user_id);
            }

            if (keepUserIds.length > 0) {
                const placeholders = keepUserIds.map(() => "?").join(",");
                const [toDelete] = await connection.query(
                    `SELECT user_id FROM students WHERE department_id = ? AND user_id NOT IN (${placeholders})`,
                    [dept.id, ...keepUserIds]
                );
                if (toDelete.length > 0) {
                    const delIds = toDelete.map(r => r.user_id);
                    const delPlaceholders = delIds.map(() => "?").join(",");
                    await connection.query(`DELETE FROM users WHERE id IN (${delPlaceholders})`, delIds);
                    console.log(`✓ Removed ${delIds.length} extra students from ${dept.code} (kept ${keepUserIds.length}).`);
                } else {
                    console.log(`✓ ${dept.code} already has ${keepUserIds.length} students.`);
                }
            }
        }

        // 2. Add 2 more faculty per department so each has 5 faculty
        const facultyPassHash = await bcrypt.hash("faculty123", 10);
        const additionalFaculty = [
            // CSE (currently has FAC-CSE-001, 002, 003)
            { name: "Prof. Sneha Nair", email: "sneha.cse@college.edu", code: "FAC-CSE-004", dept: "CSE", desig: "Assistant Professor", qual: "M.Tech CSE" },
            { name: "Dr. Arvind Krishnan", email: "arvind.cse@college.edu", code: "FAC-CSE-005", dept: "CSE", desig: "Associate Professor", qual: "Ph.D Cybersecurity" },
            // ECE (currently has FAC-ECE-001, 002, 003)
            { name: "Prof. Meenakshi Rao", email: "meenakshi.ece@college.edu", code: "FAC-ECE-004", dept: "ECE", desig: "Assistant Professor", qual: "M.Tech Communication" },
            { name: "Dr. Harish Kulkarni", email: "harish.ece@college.edu", code: "FAC-ECE-005", dept: "ECE", desig: "Associate Professor", qual: "Ph.D Signal Processing" },
            // MECH (currently has FAC-ME-001, 002, 003)
            { name: "Prof. Deepak Verma", email: "deepak.mech@college.edu", code: "FAC-ME-004", dept: "MECH", desig: "Assistant Professor", qual: "M.Tech Robotics" },
            { name: "Dr. Nandini Menon", email: "nandini.mech@college.edu", code: "FAC-ME-005", dept: "MECH", desig: "Associate Professor", qual: "Ph.D Metallurgy" },
            // CIVIL (currently has FAC-CE-001, 002, 003)
            { name: "Prof. Vignesh Bhat", email: "vignesh.civil@college.edu", code: "FAC-CE-004", dept: "CIVIL", desig: "Assistant Professor", qual: "M.Tech Transportation" },
            { name: "Dr. Kavita Deshmukh", email: "kavita.civil@college.edu", code: "FAC-CE-005", dept: "CIVIL", desig: "Associate Professor", qual: "Ph.D Hydrology" }
        ];

        const deptMap = {};
        for (const d of depts) deptMap[d.code] = d.id;

        for (const fac of additionalFaculty) {
            const deptId = deptMap[fac.dept];
            let userId;

            const [existU] = await connection.query("SELECT id FROM users WHERE email = ?", [fac.email]);
            if (existU.length === 0) {
                const [uRes] = await connection.query(
                    "INSERT INTO users (name, email, password, role, is_active, phone) VALUES (?, ?, ?, 'faculty', 1, '9876543210')",
                    [fac.name, fac.email, facultyPassHash]
                );
                userId = uRes.insertId;
            } else {
                userId = existU[0].id;
            }

            let facultyId;
            const [existF] = await connection.query("SELECT id FROM faculty WHERE faculty_id_code = ?", [fac.code]);
            if (existF.length === 0) {
                const [fRes] = await connection.query(
                    "INSERT INTO faculty (user_id, faculty_id_code, department_id, designation, qualification, phone) VALUES (?, ?, ?, ?, ?, '9876543210')",
                    [userId, fac.code, deptId, fac.desig, fac.qual]
                );
                facultyId = fRes.insertId;
            } else {
                facultyId = existF[0].id;
            }

            // Get Section A for this department
            const [secRows] = await connection.query(
                "SELECT id FROM sections WHERE department_id = ? AND name = 'A' LIMIT 1",
                [deptId]
            );
            const secAId = secRows[0]?.id || null;

            // Assign subjects of this department to the new faculty
            const [subjs] = await connection.query("SELECT id FROM subjects WHERE department_id = ?", [deptId]);
            for (const s of subjs) {
                const [existFS] = await connection.query(
                    "SELECT id FROM faculty_subjects WHERE faculty_id = ? AND subject_id = ?",
                    [facultyId, s.id]
                );
                if (existFS.length === 0) {
                    await connection.query(
                        "INSERT INTO faculty_subjects (faculty_id, subject_id, section_id, academic_year) VALUES (?, ?, ?, '2026-2027')",
                        [facultyId, s.id, secAId]
                    );
                }
            }
        }
        console.log("✓ Added 2 faculty per department (now 5 per department) and mapped subjects.");

        // 3. Ensure December 2026 attendance dates also exist for remaining 20 students per dept
        const decDates = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07"];
        const [remainingStudents] = await connection.query(`
            SELECT s.id as student_id, s.register_number, s.department_id,
                   ROUND((SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0)) * 100, 1) as current_pct
            FROM students s
            LEFT JOIN attendance a ON s.id = a.student_id
            GROUP BY s.id, s.register_number, s.department_id
        `);

        const [allSubjs] = await connection.query("SELECT id, department_id FROM subjects");
        const subjsByDept = {};
        for (const sub of allSubjs) {
            if (!subjsByDept[sub.department_id]) subjsByDept[sub.department_id] = [];
            subjsByDept[sub.department_id].push(sub.id);
        }

        const decValues = [];
        for (const st of remainingStudents) {
            const isShortage = (st.current_pct !== null && st.current_pct < 75.0);
            const subjs = subjsByDept[st.department_id] || [];
            for (const subjId of subjs) {
                for (let idx = 0; idx < decDates.length; idx++) {
                    let status = "P";
                    if (isShortage) {
                        status = (idx % 2 === 0) ? "A" : "P"; // keeps shortage < 75%
                    } else {
                        status = (idx === 3 && st.student_id % 6 === 0) ? "L" : "P"; // keeps eligible >= 75%
                    }
                    decValues.push([st.student_id, subjId, decDates[idx], status, "Regular Lecture Session", "manual"]);
                }
            }
        }

        if (decValues.length > 0) {
            await connection.query(
                `INSERT INTO attendance (student_id, subject_id, date, status, remarks, marked_via)
                 VALUES ?
                 ON DUPLICATE KEY UPDATE status = VALUES(status), remarks = VALUES(remarks)`,
                [decValues]
            );
            console.log(`✓ Added/updated ${decValues.length} December 2026 attendance records.`);
        }

        // 4. Print final verification tables
        const [finalStudents] = await connection.query(`
            SELECT d.code, COUNT(s.id) as total_students
            FROM departments d
            LEFT JOIN students s ON d.id = s.department_id
            GROUP BY d.id, d.code
            ORDER BY d.id ASC
        `);
        console.log("\nFinal Student Counts Per Department:");
        console.table(finalStudents);

        const [finalFaculty] = await connection.query(`
            SELECT d.code, COUNT(f.id) as total_faculty
            FROM departments d
            LEFT JOIN faculty f ON d.id = f.department_id
            GROUP BY d.id, d.code
            ORDER BY d.id ASC
        `);
        console.log("Final Faculty Counts Per Department:");
        console.table(finalFaculty);

        const [eligibility] = await connection.query(`
            SELECT d.code,
                   COUNT(DISTINCT s.id) as total_students,
                   SUM(CASE WHEN att.pct >= 75.0 THEN 1 ELSE 0 END) as eligible_75_plus,
                   SUM(CASE WHEN att.pct < 75.0 THEN 1 ELSE 0 END) as ineligible_below_75
            FROM departments d
            JOIN students s ON d.id = s.department_id
            JOIN (
                SELECT student_id, ROUND((SUM(CASE WHEN status IN ('P', 'L') THEN 1 ELSE 0 END) / COUNT(*)) * 100, 1) as pct
                FROM attendance
                GROUP BY student_id
            ) att ON s.id = att.student_id
            GROUP BY d.id, d.code
            ORDER BY d.id ASC
        `);
        console.log("Final Eligibility Summary:");
        console.table(eligibility);

    } catch (err) {
        console.error("Error updating counts:", err);
        process.exit(1);
    } finally {
        if (connection) await connection.end();
    }
}

updateCounts();
