const express = require("express");
const bcrypt = require("bcrypt");
const db = require("../db");
const { authenticate, authorize } = require("../middleware/auth");
const { uploadExcel } = require("../middleware/upload");
const ExcelJS = require("exceljs");
const { getAttendanceThreshold, setAttendanceThreshold } = require("../utils/settings");

const router = express.Router();

// Enforce admin privileges on all admin routes
router.use(authenticate, authorize("admin"));

// Helper to log administrative actions
async function logAdminAction(adminId, action, details, ip) {
    try {
        await db.execute(
            "INSERT INTO activity_logs (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)",
            [adminId, action, details || "", ip || "127.0.0.1"]
        );
    } catch (e) {
        console.error("Log error:", e.message);
    }
}

// ==========================================
// A. DASHBOARD ANALYTICS & OVERVIEW
// ==========================================
router.get("/dashboard-stats", async (req, res) => {
    try {
        // Total counts
        const [[{ totalStudents }]] = await db.query("SELECT COUNT(*) as totalStudents FROM students s JOIN users u ON s.user_id = u.id WHERE u.is_active = 1");
        const [[{ totalFaculty }]] = await db.query("SELECT COUNT(*) as totalFaculty FROM faculty f JOIN users u ON f.user_id = u.id WHERE u.is_active = 1");
        const [[{ totalDepartments }]] = await db.query("SELECT COUNT(*) as totalDepartments FROM departments");
        const [[{ totalSubjects }]] = await db.query("SELECT COUNT(*) as totalSubjects FROM subjects");

        // Overall Attendance Percentage
        const [[attStats]] = await db.query(`
            SELECT 
                COUNT(*) as totalClasses,
                SUM(CASE WHEN status IN ('P', 'L') THEN 1 ELSE 0 END) as attendedClasses
            FROM attendance
        `);
        const overallAttendance = attStats.totalClasses > 0
            ? Math.round((attStats.attendedClasses / attStats.totalClasses) * 100)
            : 0;

        // Students with attendance below configured eligibility threshold
        const eligibilityThreshold = await getAttendanceThreshold();
        const [lowAttendanceRows] = await db.query(`
            SELECT 
                s.id as student_id,
                u.name as student_name,
                s.register_number,
                d.name as department_name,
                COUNT(a.id) as total_marked,
                SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) as attended_count,
                ROUND((SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) / COUNT(a.id)) * 100, 1) as percentage
            FROM students s
            JOIN users u ON s.user_id = u.id
            LEFT JOIN departments d ON s.department_id = d.id
            JOIN attendance a ON s.id = a.student_id
            GROUP BY s.id, u.name, s.register_number, d.name
            HAVING percentage < ?
        `, [eligibilityThreshold]);

        // Department-wise distribution
        const [deptStats] = await db.query(`
            SELECT 
                d.name as department_name,
                d.code as department_code,
                COUNT(DISTINCT s.id) as student_count,
                COUNT(DISTINCT f.id) as faculty_count,
                COUNT(DISTINCT sub.id) as subject_count
            FROM departments d
            LEFT JOIN students s ON d.id = s.department_id
            LEFT JOIN faculty f ON d.id = f.department_id
            LEFT JOIN subjects sub ON d.id = sub.department_id
            GROUP BY d.id, d.name, d.code
        `);

        // Monthly attendance chart trend (last 6 months)
        const [monthlyTrends] = await db.query(`
            SELECT 
                DATE_FORMAT(date, '%b %Y') as month_label,
                COUNT(*) as total_records,
                ROUND((SUM(CASE WHEN status IN ('P', 'L') THEN 1 ELSE 0 END) / COUNT(*)) * 100, 1) as rate
            FROM attendance
            WHERE date >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH)
            GROUP BY month_label, YEAR(date), MONTH(date)
            ORDER BY YEAR(date) ASC, MONTH(date) ASC
        `);

        // Recent System Activities
        const [recentLogs] = await db.query(`
            SELECT l.id, l.action, l.details, l.created_at, u.name as user_name, u.role
            FROM activity_logs l
            LEFT JOIN users u ON l.user_id = u.id
            ORDER BY l.created_at DESC
            LIMIT 10
        `);

        res.json({
            success: true,
            stats: {
                totalStudents,
                totalFaculty,
                totalDepartments,
                totalSubjects,
                overallAttendance,
                eligibilityThreshold,
                lowAttendanceCount: lowAttendanceRows.length,
                lowAttendanceStudents: lowAttendanceRows
            },
            deptStats,
            monthlyTrends,
            recentLogs
        });
    } catch (error) {
        console.error("Dashboard stats error:", error);
        res.status(500).json({ success: false, message: "Failed to load dashboard statistics." });
    }
});

// ==========================================
// B. STUDENT MANAGEMENT
// ==========================================
// Get all students with search and filters
router.get("/students", async (req, res) => {
    try {
        const { search, department_id, semester_id, section_id } = req.query;

        let query = `
            SELECT 
                s.id as student_id,
                u.id as user_id,
                u.name,
                u.email,
                u.is_active,
                u.phone,
                s.register_number,
                s.academic_year,
                s.department_id,
                s.semester_id,
                s.section_id,
                s.parent_name,
                s.parent_relation,
                s.parent_phone,
                s.parent_email,
                d.name as department_name,
                d.code as department_code,
                sem.name as semester_name,
                sec.name as section_name,
                ma.faculty_id as mentor_faculty_id,
                f.faculty_id_code as mentor_code,
                mu.name as mentor_name,
                s.created_at
            FROM students s
            JOIN users u ON s.user_id = u.id
            LEFT JOIN departments d ON s.department_id = d.id
            LEFT JOIN semesters sem ON s.semester_id = sem.id
            LEFT JOIN sections sec ON s.section_id = sec.id
            LEFT JOIN mentor_assignments ma ON s.id = ma.student_id
            LEFT JOIN faculty f ON ma.faculty_id = f.id
            LEFT JOIN users mu ON f.user_id = mu.id
            WHERE 1=1
        `;

        const params = [];

        if (search) {
            query += " AND (u.name LIKE ? OR u.email LIKE ? OR s.register_number LIKE ?)";
            const s = `%${search.trim()}%`;
            params.push(s, s, s);
        }
        if (department_id) {
            query += " AND s.department_id = ?";
            params.push(department_id);
        }
        if (semester_id) {
            query += " AND s.semester_id = ?";
            params.push(semester_id);
        }
        if (section_id) {
            query += " AND s.section_id = ?";
            params.push(section_id);
        }

        query += " ORDER BY s.created_at DESC";

        const [students] = await db.query(query, params);
        res.json({ success: true, students });
    } catch (error) {
        console.error("Fetch students error:", error);
        res.status(500).json({ success: false, message: "Failed to retrieve student records." });
    }
});

// Create single student
router.post("/students", async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const {
            name, email, password, phone, register_number,
            department_id, semester_id, section_id, academic_year,
            parent_name, parent_relation, parent_phone, parent_email
        } = req.body;

        if (!name || !email || !password || !register_number || !department_id) {
            await connection.rollback();
            return res.status(400).json({ success: false, message: "Name, email, password, register number, and department are required." });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const regNo = register_number.trim().toUpperCase();

        // Check duplicate email
        const [dupEmail] = await connection.execute("SELECT id FROM users WHERE email = ?", [normalizedEmail]);
        if (dupEmail.length > 0) {
            await connection.rollback();
            return res.status(409).json({ success: false, message: "Email is already registered." });
        }

        // Check duplicate register number
        const [dupReg] = await connection.execute("SELECT id FROM students WHERE register_number = ?", [regNo]);
        if (dupReg.length > 0) {
            await connection.rollback();
            return res.status(409).json({ success: false, message: "Register number is already in use." });
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        // 1. Insert user
        const [userResult] = await connection.execute(
            "INSERT INTO users (name, email, password, role, phone, is_active) VALUES (?, ?, ?, 'student', ?, 1)",
            [name.trim(), normalizedEmail, hashedPassword, phone || null]
        );
        const userId = userResult.insertId;

        // 2. Insert student profile
        const [studentResult] = await connection.execute(
            `INSERT INTO students (user_id, register_number, department_id, semester_id, section_id, academic_year, phone, parent_name, parent_relation, parent_phone, parent_email)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                userId, regNo, department_id, semester_id || null, section_id || null,
                academic_year || "2026-2027", phone || null,
                parent_name || null, parent_relation || "Father", parent_phone || null, parent_email || null
            ]
        );
        const studentId = studentResult.insertId;

        // 3. Automatically enroll in subjects for this department & semester
        if (department_id && semester_id) {
            const [subjs] = await connection.execute(
                "SELECT id FROM subjects WHERE department_id = ? AND semester_id = ?",
                [department_id, semester_id]
            );
            for (const subj of subjs) {
                await connection.execute(
                    "INSERT IGNORE INTO student_subjects (student_id, subject_id) VALUES (?, ?)",
                    [studentId, subj.id]
                );
            }
        }

        await connection.commit();

        await logAdminAction(req.user.id, "CREATE_STUDENT", `Created student account ${name} (${regNo})`, req.ip);

        res.status(201).json({
            success: true,
            message: "Student account created successfully!",
            studentId
        });
    } catch (error) {
        await connection.rollback();
        console.error("Create student error:", error);
        res.status(500).json({ success: false, message: "Failed to create student account." });
    } finally {
        connection.release();
    }
});

// Update student profile
router.put("/students/:id", async (req, res) => {
    try {
        const studentId = req.params.id;
        const { name, phone, department_id, semester_id, section_id, academic_year, is_active } = req.body;

        const [studRows] = await db.execute("SELECT user_id FROM students WHERE id = ?", [studentId]);
        if (studRows.length === 0) {
            return res.status(404).json({ success: false, message: "Student record not found." });
        }
        const userId = studRows[0].user_id;

        // Update user
        if (name || phone || is_active !== undefined) {
            let userUpdateSql = "UPDATE users SET ";
            const updates = [];
            const params = [];
            if (name) { updates.push("name = ?"); params.push(name.trim()); }
            if (phone) { updates.push("phone = ?"); params.push(phone.trim()); }
            if (is_active !== undefined) { updates.push("is_active = ?"); params.push(is_active ? 1 : 0); }
            userUpdateSql += updates.join(", ") + " WHERE id = ?";
            params.push(userId);
            await db.execute(userUpdateSql, params);
        }

        // Update student profile
        await db.execute(
            `UPDATE students 
             SET department_id = COALESCE(?, department_id),
                 semester_id = COALESCE(?, semester_id),
                 section_id = COALESCE(?, section_id),
                 academic_year = COALESCE(?, academic_year)
             WHERE id = ?`,
            [department_id || null, semester_id || null, section_id || null, academic_year || null, studentId]
        );

        await logAdminAction(req.user.id, "UPDATE_STUDENT", `Updated student ID ${studentId}`, req.ip);

        res.json({ success: true, message: "Student updated successfully!" });
    } catch (error) {
        console.error("Update student error:", error);
        res.status(500).json({ success: false, message: "Failed to update student." });
    }
});

// Deactivate or toggle student status
router.patch("/students/:id/status", async (req, res) => {
    try {
        const studentId = req.params.id;
        const { is_active } = req.body;

        const [studRows] = await db.execute("SELECT user_id FROM students WHERE id = ?", [studentId]);
        if (studRows.length === 0) return res.status(404).json({ success: false, message: "Student not found." });

        await db.execute("UPDATE users SET is_active = ? WHERE id = ?", [is_active ? 1 : 0, studRows[0].user_id]);
        res.json({ success: true, message: `Student account ${is_active ? 'activated' : 'deactivated'} successfully.` });
    } catch (error) {
        console.error("Toggle student status error:", error);
        res.status(500).json({ success: false, message: "Failed to update account status." });
    }
});

// Delete student account
router.delete("/students/:id", async (req, res) => {
    try {
        const studentId = req.params.id;
        const [studRows] = await db.execute("SELECT user_id FROM students WHERE id = ?", [studentId]);
        if (studRows.length === 0) return res.status(404).json({ success: false, message: "Student not found." });

        await db.execute("DELETE FROM users WHERE id = ?", [studRows[0].user_id]);
        await logAdminAction(req.user.id, "DELETE_STUDENT", `Deleted student ID ${studentId}`, req.ip);

        res.json({ success: true, message: "Student and associated account deleted successfully." });
    } catch (error) {
        console.error("Delete student error:", error);
        res.status(500).json({ success: false, message: "Failed to delete student." });
    }
});

// Bulk Import Students via Excel
router.post("/students/bulk-import", uploadExcel.single("file"), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, message: "Please upload an Excel (.xlsx) file." });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(req.file.buffer);
        const worksheet = workbook.worksheets[0];

        let importedCount = 0;
        let skippedCount = 0;
        const errors = [];

        // Expect columns: Name, Email, Password, RegisterNumber, DepartmentCode, SemesterNumber, SectionName
        const headerRow = worksheet.getRow(1);
        const colMap = {};
        headerRow.eachCell((cell, colNumber) => {
            const val = String(cell.value || "").trim().toLowerCase();
            if (val.includes("name") && !val.includes("section")) colMap.name = colNumber;
            else if (val.includes("email")) colMap.email = colNumber;
            else if (val.includes("password")) colMap.password = colNumber;
            else if (val.includes("reg") || val.includes("roll")) colMap.reg = colNumber;
            else if (val.includes("dept") || val.includes("department")) colMap.dept = colNumber;
            else if (val.includes("sem")) colMap.sem = colNumber;
            else if (val.includes("sec")) colMap.sec = colNumber;
        });

        // Default password if not provided
        const defaultHash = await bcrypt.hash("SmartEdu@123", 12);

        for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber++) {
            const row = worksheet.getRow(rowNumber);
            const name = String(row.getCell(colMap.name || 1).value || "").trim();
            const email = String(row.getCell(colMap.email || 2).value || "").trim().toLowerCase();
            const regNo = String(row.getCell(colMap.reg || 4).value || "").trim().toUpperCase();
            const deptCode = String(row.getCell(colMap.dept || 5).value || "").trim().toUpperCase();
            const semNum = parseInt(row.getCell(colMap.sem || 6).value) || 1;
            const secName = String(row.getCell(colMap.sec || 7).value || "A").trim().toUpperCase();

            if (!name || !email || !regNo) {
                skippedCount++;
                continue;
            }

            // Check duplicate
            const [existUser] = await connection.execute("SELECT id FROM users WHERE email = ?", [email]);
            const [existReg] = await connection.execute("SELECT id FROM students WHERE register_number = ?", [regNo]);

            if (existUser.length > 0 || existReg.length > 0) {
                skippedCount++;
                continue;
            }

            // Lookup department
            const [deptRows] = await connection.execute("SELECT id FROM departments WHERE code = ?", [deptCode]);
            const deptId = deptRows[0]?.id || 1;

            // Lookup semester
            const [semRows] = await connection.execute("SELECT id FROM semesters WHERE number = ?", [semNum]);
            const semId = semRows[0]?.id || 1;

            // Lookup section
            const [secRows] = await connection.execute("SELECT id FROM sections WHERE department_id = ? AND semester_id = ? AND name = ?", [deptId, semId, secName]);
            const secId = secRows[0]?.id || null;

            // Insert User
            const [uRes] = await connection.execute(
                "INSERT INTO users (name, email, password, role, is_active) VALUES (?, ?, ?, 'student', 1)",
                [name, email, defaultHash]
            );

            // Insert Student
            const [sRes] = await connection.execute(
                "INSERT INTO students (user_id, register_number, department_id, semester_id, section_id) VALUES (?, ?, ?, ?, ?)",
                [uRes.insertId, regNo, deptId, semId, secId]
            );

            // Enroll in subjects
            const [subjs] = await connection.execute("SELECT id FROM subjects WHERE department_id = ? AND semester_id = ?", [deptId, semId]);
            for (const sub of subjs) {
                await connection.execute("INSERT IGNORE INTO student_subjects (student_id, subject_id) VALUES (?, ?)", [sRes.insertId, sub.id]);
            }

            importedCount++;
        }

        await connection.commit();
        await logAdminAction(req.user.id, "BULK_IMPORT_STUDENTS", `Imported ${importedCount} students (Skipped ${skippedCount})`, req.ip);

        res.json({
            success: true,
            message: `Successfully imported ${importedCount} students. (${skippedCount} duplicates/invalid skipped)`
        });
    } catch (error) {
        await connection.rollback();
        console.error("Bulk import error:", error);
        res.status(500).json({ success: false, message: "Failed to process bulk import Excel file." });
    } finally {
        connection.release();
    }
});

// ==========================================
// C. FACULTY MANAGEMENT
// ==========================================
router.get("/faculty", async (req, res) => {
    try {
        const { search, department_id } = req.query;

        let query = `
            SELECT 
                f.id as faculty_id,
                u.id as user_id,
                u.name,
                u.email,
                u.phone,
                u.is_active,
                f.faculty_id_code,
                f.designation,
                f.qualification,
                f.department_id,
                d.name as department_name,
                d.code as department_code,
                f.created_at,
                COUNT(DISTINCT fs.subject_id) as assigned_subjects_count
            FROM faculty f
            JOIN users u ON f.user_id = u.id
            LEFT JOIN departments d ON f.department_id = d.id
            LEFT JOIN faculty_subjects fs ON f.id = fs.faculty_id
            WHERE 1=1
        `;

        const params = [];
        if (search) {
            query += " AND (u.name LIKE ? OR u.email LIKE ? OR f.faculty_id_code LIKE ?)";
            const s = `%${search.trim()}%`;
            params.push(s, s, s);
        }
        if (department_id) {
            query += " AND f.department_id = ?";
            params.push(department_id);
        }

        query += " GROUP BY f.id, u.id, u.name, u.email, u.phone, u.is_active, f.faculty_id_code, f.designation, f.qualification, f.department_id, d.name, d.code, f.created_at ORDER BY f.created_at DESC";

        const [faculty] = await db.query(query, params);
        res.json({ success: true, faculty });
    } catch (error) {
        console.error("Fetch faculty error:", error);
        res.status(500).json({ success: false, message: "Failed to retrieve faculty records." });
    }
});

router.post("/faculty", async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { name, email, password, phone, faculty_id_code, department_id, designation, qualification } = req.body;

        if (!name || !email || !password || !faculty_id_code || !department_id) {
            await connection.rollback();
            return res.status(400).json({ success: false, message: "Name, email, password, faculty ID code, and department are required." });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const code = faculty_id_code.trim().toUpperCase();

        const [dupEmail] = await connection.execute("SELECT id FROM users WHERE email = ?", [normalizedEmail]);
        if (dupEmail.length > 0) {
            await connection.rollback();
            return res.status(409).json({ success: false, message: "Email is already registered." });
        }

        const [dupCode] = await connection.execute("SELECT id FROM faculty WHERE faculty_id_code = ?", [code]);
        if (dupCode.length > 0) {
            await connection.rollback();
            return res.status(409).json({ success: false, message: "Faculty ID code already in use." });
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        const [uRes] = await connection.execute(
            "INSERT INTO users (name, email, password, role, phone, is_active) VALUES (?, ?, ?, 'faculty', ?, 1)",
            [name.trim(), normalizedEmail, hashedPassword, phone || null]
        );

        const [fRes] = await connection.execute(
            `INSERT INTO faculty (user_id, faculty_id_code, department_id, designation, qualification, phone)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [uRes.insertId, code, department_id, designation || "Assistant Professor", qualification || "M.Tech", phone || null]
        );

        await connection.commit();
        await logAdminAction(req.user.id, "CREATE_FACULTY", `Created faculty account ${name} (${code})`, req.ip);

        res.status(201).json({ success: true, message: "Faculty account created successfully!", facultyId: fRes.insertId });
    } catch (error) {
        await connection.rollback();
        console.error("Create faculty error:", error);
        res.status(500).json({ success: false, message: "Failed to create faculty account." });
    } finally {
        connection.release();
    }
});

router.put("/faculty/:id", async (req, res) => {
    try {
        const facultyId = req.params.id;
        const { name, phone, department_id, designation, qualification, is_active } = req.body;

        const [facRows] = await db.execute("SELECT user_id FROM faculty WHERE id = ?", [facultyId]);
        if (facRows.length === 0) return res.status(404).json({ success: false, message: "Faculty not found." });

        const userId = facRows[0].user_id;

        if (name || phone || is_active !== undefined) {
            const updates = [];
            const params = [];
            if (name) { updates.push("name = ?"); params.push(name.trim()); }
            if (phone) { updates.push("phone = ?"); params.push(phone.trim()); }
            if (is_active !== undefined) { updates.push("is_active = ?"); params.push(is_active ? 1 : 0); }
            params.push(userId);
            await db.execute(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`, params);
        }

        await db.execute(
            `UPDATE faculty 
             SET department_id = COALESCE(?, department_id),
                 designation = COALESCE(?, designation),
                 qualification = COALESCE(?, qualification),
                 phone = COALESCE(?, phone)
             WHERE id = ?`,
            [department_id || null, designation || null, qualification || null, phone || null, facultyId]
        );

        res.json({ success: true, message: "Faculty updated successfully!" });
    } catch (error) {
        console.error("Update faculty error:", error);
        res.status(500).json({ success: false, message: "Failed to update faculty." });
    }
});

// Assign subjects to faculty
router.post("/faculty/:id/assign-subjects", async (req, res) => {
    try {
        const facultyId = req.params.id;
        const { subject_ids, section_id } = req.body; // array of subject IDs

        if (!Array.isArray(subject_ids)) {
            return res.status(400).json({ success: false, message: "subject_ids array required." });
        }

        for (const subjId of subject_ids) {
            await db.execute(
                "INSERT IGNORE INTO faculty_subjects (faculty_id, subject_id, section_id) VALUES (?, ?, ?)",
                [facultyId, subjId, section_id || null]
            );
        }

        res.json({ success: true, message: "Subjects assigned to faculty successfully." });
    } catch (error) {
        console.error("Assign subjects error:", error);
        res.status(500).json({ success: false, message: "Failed to assign subjects." });
    }
});

// ==========================================
// D. DEPARTMENT MANAGEMENT
// ==========================================
router.get("/departments", async (req, res) => {
    try {
        const [departments] = await db.query(`
            SELECT 
                d.id, d.code, d.name, d.description, d.created_at,
                COUNT(DISTINCT s.id) as student_count,
                COUNT(DISTINCT f.id) as faculty_count
            FROM departments d
            LEFT JOIN students s ON d.id = s.department_id
            LEFT JOIN faculty f ON d.id = f.department_id
            GROUP BY d.id, d.code, d.name, d.description, d.created_at
            ORDER BY d.name ASC
        `);
        res.json({ success: true, departments });
    } catch (error) {
        console.error("Fetch departments error:", error);
        res.status(500).json({ success: false, message: "Failed to retrieve departments." });
    }
});

router.post("/departments", async (req, res) => {
    try {
        const { code, name, description } = req.body;
        if (!code || !name) {
            return res.status(400).json({ success: false, message: "Department code and name are required." });
        }

        const normalizedCode = code.trim().toUpperCase();
        const [existing] = await db.execute("SELECT id FROM departments WHERE code = ?", [normalizedCode]);
        if (existing.length > 0) {
            return res.status(409).json({ success: false, message: "Department code already exists." });
        }

        const [result] = await db.execute(
            "INSERT INTO departments (code, name, description) VALUES (?, ?, ?)",
            [normalizedCode, name.trim(), description || ""]
        );

        res.status(201).json({
            success: true,
            message: "Department created successfully!",
            department: { id: result.insertId, code: normalizedCode, name: name.trim() }
        });
    } catch (error) {
        console.error("Create department error:", error);
        res.status(500).json({ success: false, message: "Failed to create department." });
    }
});

router.put("/departments/:id", async (req, res) => {
    try {
        const deptId = req.params.id;
        const { code, name, description } = req.body;

        await db.execute(
            "UPDATE departments SET code = COALESCE(?, code), name = COALESCE(?, name), description = COALESCE(?, description) WHERE id = ?",
            [code ? code.trim().toUpperCase() : null, name ? name.trim() : null, description || null, deptId]
        );

        res.json({ success: true, message: "Department updated successfully!" });
    } catch (error) {
        console.error("Update department error:", error);
        res.status(500).json({ success: false, message: "Failed to update department." });
    }
});

router.delete("/departments/:id", async (req, res) => {
    try {
        const deptId = req.params.id;
        await db.execute("DELETE FROM departments WHERE id = ?", [deptId]);
        res.json({ success: true, message: "Department deleted successfully." });
    } catch (error) {
        console.error("Delete department error:", error);
        res.status(500).json({ success: false, message: "Failed to delete department." });
    }
});

// ==========================================
// E. SUBJECT MANAGEMENT
// ==========================================
router.get("/subjects", async (req, res) => {
    try {
        const { department_id, semester_id } = req.query;

        let query = `
            SELECT 
                sub.id, sub.code, sub.name, sub.credits, sub.type, sub.syllabus,
                sub.department_id, sub.semester_id,
                d.name as department_name, d.code as department_code,
                sem.name as semester_name, sem.number as semester_number,
                GROUP_CONCAT(DISTINCT u.name SEPARATOR ', ') as assigned_faculty_names
            FROM subjects sub
            LEFT JOIN departments d ON sub.department_id = d.id
            LEFT JOIN semesters sem ON sub.semester_id = sem.id
            LEFT JOIN faculty_subjects fs ON sub.id = fs.subject_id
            LEFT JOIN faculty f ON fs.faculty_id = f.id
            LEFT JOIN users u ON f.user_id = u.id
            WHERE 1=1
        `;

        const params = [];
        if (department_id) { query += " AND sub.department_id = ?"; params.push(department_id); }
        if (semester_id) { query += " AND sub.semester_id = ?"; params.push(semester_id); }

        query += " GROUP BY sub.id, sub.code, sub.name, sub.credits, sub.type, sub.syllabus, sub.department_id, sub.semester_id, d.name, d.code, sem.name, sem.number ORDER BY sub.code ASC";

        const [subjects] = await db.query(query, params);
        res.json({ success: true, subjects });
    } catch (error) {
        console.error("Fetch subjects error:", error);
        res.status(500).json({ success: false, message: "Failed to retrieve subjects." });
    }
});

router.post("/subjects", async (req, res) => {
    try {
        const { code, name, department_id, semester_id, credits, type, syllabus } = req.body;
        if (!code || !name || !department_id || !semester_id) {
            return res.status(400).json({ success: false, message: "Subject code, name, department, and semester are required." });
        }

        const subCode = code.trim().toUpperCase();
        const [existing] = await db.execute("SELECT id FROM subjects WHERE code = ?", [subCode]);
        if (existing.length > 0) {
            return res.status(409).json({ success: false, message: "Subject code already exists." });
        }

        const [result] = await db.execute(
            "INSERT INTO subjects (code, name, department_id, semester_id, credits, type, syllabus) VALUES (?, ?, ?, ?, ?, ?, ?)",
            [subCode, name.trim(), department_id, semester_id, credits || 3, type || "theory", syllabus || ""]
        );

        res.status(201).json({
            success: true,
            message: "Subject created successfully!",
            subjectId: result.insertId
        });
    } catch (error) {
        console.error("Create subject error:", error);
        res.status(500).json({ success: false, message: "Failed to create subject." });
    }
});

router.put("/subjects/:id", async (req, res) => {
    try {
        const subjId = req.params.id;
        const { code, name, department_id, semester_id, credits, type, syllabus } = req.body;

        await db.execute(
            `UPDATE subjects 
             SET code = COALESCE(?, code),
                 name = COALESCE(?, name),
                 department_id = COALESCE(?, department_id),
                 semester_id = COALESCE(?, semester_id),
                 credits = COALESCE(?, credits),
                 type = COALESCE(?, type),
                 syllabus = COALESCE(?, syllabus)
             WHERE id = ?`,
            [code ? code.trim().toUpperCase() : null, name ? name.trim() : null, department_id || null, semester_id || null, credits || null, type || null, syllabus || null, subjId]
        );

        res.json({ success: true, message: "Subject updated successfully!" });
    } catch (error) {
        console.error("Update subject error:", error);
        res.status(500).json({ success: false, message: "Failed to update subject." });
    }
});

router.delete("/subjects/:id", async (req, res) => {
    try {
        const subjId = req.params.id;
        await db.execute("DELETE FROM subjects WHERE id = ?", [subjId]);
        res.json({ success: true, message: "Subject deleted successfully." });
    } catch (error) {
        console.error("Delete subject error:", error);
        res.status(500).json({ success: false, message: "Failed to delete subject." });
    }
});

// ==========================================
// F. INSTITUTION ATTENDANCE MONITORING
// ==========================================
router.get("/attendance/overview", async (req, res) => {
    try {
        const { department_id, subject_id, date_from, date_to } = req.query;

        let filterSql = " WHERE 1=1 ";
        const params = [];

        if (department_id) { filterSql += " AND sub.department_id = ?"; params.push(department_id); }
        if (subject_id) { filterSql += " AND a.subject_id = ?"; params.push(subject_id); }
        if (date_from) { filterSql += " AND a.date >= ?"; params.push(date_from); }
        if (date_to) { filterSql += " AND a.date <= ?"; params.push(date_to); }

        const [attendanceSummary] = await db.query(`
            SELECT 
                s.id as student_id,
                u.name as student_name,
                s.register_number,
                d.name as department_name,
                d.code as department_code,
                COUNT(a.id) as total_conducted,
                SUM(CASE WHEN a.status = 'P' THEN 1 ELSE 0 END) as present_count,
                SUM(CASE WHEN a.status = 'L' THEN 1 ELSE 0 END) as late_count,
                SUM(CASE WHEN a.status = 'A' THEN 1 ELSE 0 END) as absent_count,
                ROUND((SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) / COUNT(a.id)) * 100, 1) as percentage
            FROM attendance a
            JOIN students s ON a.student_id = s.id
            JOIN users u ON s.user_id = u.id
            JOIN subjects sub ON a.subject_id = sub.id
            LEFT JOIN departments d ON s.department_id = d.id
            ${filterSql}
            GROUP BY s.id, u.name, s.register_number, d.name, d.code
            ORDER BY percentage ASC
        `, params);

        const eligibilityThreshold = await getAttendanceThreshold();
        res.json({ success: true, eligibilityThreshold, records: attendanceSummary });
    } catch (error) {
        console.error("Attendance monitoring error:", error);
        res.status(500).json({ success: false, message: "Failed to monitor attendance." });
    }
});

// Get & Update Attendance Eligibility Threshold
router.get("/settings/attendance-eligibility", async (req, res) => {
    try {
        const threshold = await getAttendanceThreshold();
        res.json({ success: true, threshold });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to load eligibility setting." });
    }
});

router.put("/settings/attendance-eligibility", async (req, res) => {
    try {
        const { threshold } = req.body;
        const num = Number(threshold);
        if (!Number.isFinite(num) || num < 1 || num > 100) {
            return res.status(400).json({
                success: false,
                message: "Eligibility percentage must be between 1% and 100%."
            });
        }

        const savedThreshold = await setAttendanceThreshold(num, req.user.id);
        await logAdminAction(
            req.user.id,
            "UPDATE_ATTENDANCE_ELIGIBILITY",
            `Updated minimum attendance eligibility threshold to ${savedThreshold}%`,
            req.ip
        );

        res.json({
            success: true,
            threshold: savedThreshold,
            message: `Minimum attendance eligibility updated to ${savedThreshold}%!`
        });
    } catch (error) {
        console.error("Update attendance eligibility error:", error);
        res.status(500).json({ success: false, message: error.message || "Failed to update eligibility percentage." });
    }
});

// ==========================================
// G. ACADEMIC CALENDAR & EVENTS
// ==========================================
router.get("/calendar", async (req, res) => {
    try {
        const [events] = await db.query("SELECT * FROM academic_calendar ORDER BY start_date ASC");
        res.json({ success: true, events });
    } catch (error) {
        console.error("Fetch calendar error:", error);
        res.status(500).json({ success: false, message: "Failed to fetch calendar." });
    }
});

router.post("/calendar", async (req, res) => {
    try {
        const { title, event_type, start_date, end_date, description } = req.body;
        if (!title || !event_type || !start_date || !end_date) {
            return res.status(400).json({ success: false, message: "Title, event type, start and end dates are required." });
        }

        const [reslt] = await db.execute(
            "INSERT INTO academic_calendar (title, event_type, start_date, end_date, description) VALUES (?, ?, ?, ?, ?)",
            [title.trim(), event_type, start_date, end_date, description || ""]
        );

        res.status(201).json({ success: true, message: "Event added to academic calendar!", eventId: reslt.insertId });
    } catch (error) {
        console.error("Create calendar event error:", error);
        res.status(500).json({ success: false, message: "Failed to add calendar event." });
    }
});

router.delete("/calendar/:id", async (req, res) => {
    try {
        await db.execute("DELETE FROM academic_calendar WHERE id = ?", [req.params.id]);
        res.json({ success: true, message: "Calendar event removed." });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to delete event." });
    }
});

// ==========================================
// H. SEMESTERS & SECTIONS METADATA
// ==========================================
router.get("/metadata", async (req, res) => {
    try {
        const [departments] = await db.query("SELECT id, code, name FROM departments ORDER BY name ASC");
        const [semesters] = await db.query("SELECT id, number, name, is_current FROM semesters ORDER BY number ASC");
        const [sections] = await db.query("SELECT id, name, department_id, semester_id FROM sections ORDER BY name ASC");

        res.json({
            success: true,
            departments,
            semesters,
            sections
        });
    } catch (error) {
        console.error("Fetch metadata error:", error);
        res.status(500).json({ success: false, message: "Failed to fetch metadata." });
    }
});

// ==========================================
// I. ANNOUNCEMENTS
// ==========================================
router.get("/announcements", async (req, res) => {
    try {
        const [announcements] = await db.query(`
            SELECT a.*, u.name as author_name, d.name as department_name
            FROM announcements a
            JOIN users u ON a.author_id = u.id
            LEFT JOIN departments d ON a.department_id = d.id
            ORDER BY a.created_at DESC
        `);
        res.json({ success: true, announcements });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to fetch announcements." });
    }
});

router.post("/announcements", async (req, res) => {
    try {
        const { title, content, target_role, department_id } = req.body;
        if (!title || !content) {
            return res.status(400).json({ success: false, message: "Title and content are required." });
        }

        const [reslt] = await db.execute(
            "INSERT INTO announcements (title, content, target_role, author_id, department_id) VALUES (?, ?, ?, ?, ?)",
            [title.trim(), content.trim(), target_role || "all", req.user.id, department_id || null]
        );

        // Also create notifications for all target users
        let userQuery = "SELECT id FROM users WHERE is_active = 1";
        const params = [];
        if (target_role && target_role !== "all") {
            userQuery += " AND role = ?";
            params.push(target_role);
        }
        const [targets] = await db.query(userQuery, params);
        for (const t of targets) {
            await db.execute(
                "INSERT INTO notifications (user_id, title, message, type, link) VALUES (?, ?, ?, 'announcement', '/announcements')",
                [t.id, `Announcement: ${title.trim()}`, content.trim().substring(0, 100)]
            );
        }

        res.status(201).json({ success: true, message: "Announcement published and broadcasted!", id: reslt.insertId });
    } catch (error) {
        console.error("Publish announcement error:", error);
        res.status(500).json({ success: false, message: "Failed to publish announcement." });
    }
});

// ==========================================
// J. MENTOR ASSIGNMENTS (ADMIN ASSIGNS STUDENTS TO FACULTY)
// ==========================================
router.get("/mentors", async (req, res) => {
    try {
        const { department_id, faculty_id } = req.query;

        let query = `
            SELECT 
                s.id as student_id,
                s.register_number,
                u.name as student_name,
                u.email as student_email,
                d.id as department_id,
                d.code as department_code,
                d.name as department_name,
                sec.name as section_name,
                ma.id as assignment_id,
                ma.faculty_id,
                ma.assigned_at,
                ma.notes,
                f.faculty_id_code,
                fu.name as faculty_name,
                fu.email as faculty_email
            FROM students s
            JOIN users u ON s.user_id = u.id
            LEFT JOIN departments d ON s.department_id = d.id
            LEFT JOIN sections sec ON s.section_id = sec.id
            LEFT JOIN mentor_assignments ma ON s.id = ma.student_id
            LEFT JOIN faculty f ON ma.faculty_id = f.id
            LEFT JOIN users fu ON f.user_id = fu.id
            WHERE u.is_active = 1
        `;
        const params = [];

        if (department_id) {
            query += " AND s.department_id = ?";
            params.push(department_id);
        }
        if (faculty_id) {
            query += " AND ma.faculty_id = ?";
            params.push(faculty_id);
        }

        query += " ORDER BY d.code ASC, s.register_number ASC";
        const [assignments] = await db.query(query, params);

        const [facultyWorkload] = await db.query(`
            SELECT 
                f.id as faculty_id,
                f.faculty_id_code,
                u.name as faculty_name,
                f.department_id,
                d.code as department_code,
                COUNT(ma.student_id) as mentee_count
            FROM faculty f
            JOIN users u ON f.user_id = u.id
            LEFT JOIN departments d ON f.department_id = d.id
            LEFT JOIN mentor_assignments ma ON f.id = ma.faculty_id
            WHERE u.is_active = 1
            GROUP BY f.id, f.faculty_id_code, u.name, f.department_id, d.code
            ORDER BY d.code ASC, f.faculty_id_code ASC
        `);

        res.json({ success: true, assignments, facultyWorkload });
    } catch (error) {
        console.error("Fetch mentor assignments error:", error);
        res.status(500).json({ success: false, message: "Failed to retrieve mentor assignments." });
    }
});

router.post("/mentors/assign", async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { faculty_id, student_id, student_ids, notes } = req.body;
        const targetStudentIds = Array.isArray(student_ids) && student_ids.length > 0
            ? student_ids
            : (student_id ? [student_id] : []);

        if (!faculty_id || targetStudentIds.length === 0) {
            await connection.rollback();
            return res.status(400).json({
                success: false,
                message: "Please select a faculty mentor and at least one student."
            });
        }

        // Verify faculty exists
        const [facRows] = await connection.execute(
            "SELECT f.id, f.user_id, f.department_id, u.name FROM faculty f JOIN users u ON f.user_id = u.id WHERE f.id = ?",
            [faculty_id]
        );
        if (facRows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: "Selected faculty member not found." });
        }
        const faculty = facRows[0];

        let assignedCount = 0;
        for (const sId of targetStudentIds) {
            const [studRows] = await connection.execute(
                "SELECT s.id, s.user_id, s.register_number, u.name FROM students s JOIN users u ON s.user_id = u.id WHERE s.id = ?",
                [sId]
            );
            if (studRows.length === 0) continue;

            const student = studRows[0];

            await connection.execute(`
                INSERT INTO mentor_assignments (faculty_id, student_id, assigned_by, notes, assigned_at)
                VALUES (?, ?, ?, ?, NOW())
                ON DUPLICATE KEY UPDATE
                    faculty_id = VALUES(faculty_id),
                    assigned_by = VALUES(assigned_by),
                    notes = VALUES(notes),
                    assigned_at = NOW()
            `, [faculty.id, student.id, req.user.id, notes || "Assigned by Admin"]);

            // Notify student
            await connection.execute(
                "INSERT INTO notifications (user_id, title, message, type, link) VALUES (?, ?, ?, 'system', '/student-dashboard.html#profile')",
                [student.user_id, "Faculty Mentor Assigned", `${faculty.name} has been assigned as your academic mentor.`]
            );

            assignedCount++;
        }

        // Notify faculty mentor
        if (assignedCount > 0) {
            await connection.execute(
                "INSERT INTO notifications (user_id, title, message, type, link) VALUES (?, ?, ?, 'system', '/faculty-dashboard.html#mentees')",
                [faculty.user_id, "New Mentee Assignment", `${assignedCount} student${assignedCount > 1 ? 's have' : ' has'} been assigned to your mentorship.`]
            );
        }

        await connection.commit();
        await logAdminAction(req.user.id, "ASSIGN_MENTOR", `Assigned ${assignedCount} student(s) to faculty ${faculty.name}`, req.ip);

        res.json({
            success: true,
            message: `Successfully assigned ${assignedCount} student${assignedCount > 1 ? 's' : ''} to ${faculty.name}!`
        });
    } catch (error) {
        await connection.rollback();
        console.error("Assign mentor error:", error);
        res.status(500).json({ success: false, message: "Failed to assign student to faculty mentor." });
    } finally {
        connection.release();
    }
});

router.delete("/mentors/:studentId", async (req, res) => {
    try {
        const studentId = req.params.studentId;
        const [result] = await db.execute("DELETE FROM mentor_assignments WHERE student_id = ?", [studentId]);
        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, message: "Mentor assignment not found for this student." });
        }
        await logAdminAction(req.user.id, "UNASSIGN_MENTOR", `Removed mentor assignment for student ID ${studentId}`, req.ip);
        res.json({ success: true, message: "Student unassigned from mentor successfully." });
    } catch (error) {
        console.error("Unassign mentor error:", error);
        res.status(500).json({ success: false, message: "Failed to remove mentor assignment." });
    }
});

module.exports = router;
