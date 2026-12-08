const express = require("express");
const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");
const db = require("../db");
const { authenticate, authorize } = require("../middleware/auth");
const { getAttendanceThreshold } = require("../utils/settings");

const router = express.Router();

router.use(authenticate, authorize("admin", "faculty"));

// ==========================================
// 1. ATTENDANCE REPORT (EXCEL & PDF)
// ==========================================
router.get("/attendance/excel", async (req, res) => {
    try {
        const { department_id, subject_id } = req.query;

        let query = `
            SELECT 
                s.register_number,
                u.name as student_name,
                d.name as department_name,
                sub.name as subject_name,
                sub.code as subject_code,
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
            WHERE 1=1
        `;
        const params = [];
        if (department_id) { query += " AND s.department_id = ?"; params.push(department_id); }
        if (subject_id) { query += " AND a.subject_id = ?"; params.push(subject_id); }

        query += " GROUP BY s.register_number, u.name, d.name, sub.name, sub.code ORDER BY s.register_number ASC";

        const [rows] = await db.query(query, params);

        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet("Attendance Report");

        // Styling headers
        worksheet.columns = [
            { header: "Register No", key: "register_number", width: 20 },
            { header: "Student Name", key: "student_name", width: 25 },
            { header: "Department", key: "department_name", width: 25 },
            { header: "Subject", key: "subject_name", width: 30 },
            { header: "Total Classes", key: "total_conducted", width: 15 },
            { header: "Present", key: "present_count", width: 12 },
            { header: "Late", key: "late_count", width: 12 },
            { header: "Absent", key: "absent_count", width: 12 },
            { header: "Percentage (%)", key: "percentage", width: 16 }
        ];

        worksheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        worksheet.getRow(1).fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FF1E3A8A" }
        };

        rows.forEach(r => worksheet.addRow(r));

        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename=SmartEdu_Attendance_${Date.now()}.xlsx`);

        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error("Export Excel error:", error);
        res.status(500).json({ success: false, message: "Failed to generate Excel report." });
    }
});

router.get("/attendance/pdf", async (req, res) => {
    try {
        const { department_id, subject_id } = req.query;

        let query = `
            SELECT 
                s.register_number,
                u.name as student_name,
                sub.code as subject_code,
                COUNT(a.id) as total_conducted,
                SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) as attended,
                ROUND((SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) / COUNT(a.id)) * 100, 1) as percentage
            FROM attendance a
            JOIN students s ON a.student_id = s.id
            JOIN users u ON s.user_id = u.id
            JOIN subjects sub ON a.subject_id = sub.id
            WHERE 1=1
        `;
        const params = [];
        if (department_id) { query += " AND s.department_id = ?"; params.push(department_id); }
        if (subject_id) { query += " AND a.subject_id = ?"; params.push(subject_id); }

        query += " GROUP BY s.register_number, u.name, sub.code ORDER BY s.register_number ASC";

        const [rows] = await db.query(query, params);

        const doc = new PDFDocument({ margin: 40, size: "A4" });
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename=SmartEdu_Attendance_${Date.now()}.pdf`);

        doc.pipe(res);

        // Header Title
        doc.fillColor("#1e3a8a").fontSize(20).text("SmartEdu - Official Attendance Report", { align: "center" });
        doc.fillColor("#64748b").fontSize(10).text(`Generated on: ${new Date().toLocaleString()}`, { align: "center" });
        doc.moveDown(1.5);

        // Table Header
        doc.fillColor("#0f172a").fontSize(11).font("Helvetica-Bold");
        let y = doc.y;
        doc.text("Register No", 40, y);
        doc.text("Student Name", 160, y);
        doc.text("Subject", 320, y);
        doc.text("Classes", 400, y);
        doc.text("Attended", 460, y);
        doc.text("Rate (%)", 520, y);

        doc.moveTo(40, y + 16).lineTo(560, y + 16).strokeColor("#cbd5e1").stroke();
        doc.font("Helvetica").fontSize(10);
        y += 24;

        const eligibilityThreshold = await getAttendanceThreshold();
        rows.forEach(r => {
            if (y > 750) {
                doc.addPage();
                y = 40;
            }
            const pct = r.percentage || 0;
            doc.fillColor(pct < eligibilityThreshold ? "#b91c1c" : "#0f172a");

            doc.text(r.register_number || "-", 40, y);
            doc.text(r.student_name || "-", 160, y);
            doc.text(r.subject_code || "-", 320, y);
            doc.text(String(r.total_conducted || 0), 400, y);
            doc.text(String(r.attended || 0), 460, y);
            doc.text(`${pct}%`, 520, y);

            y += 20;
        });

        doc.end();
    } catch (error) {
        console.error("Export PDF error:", error);
        res.status(500).json({ success: false, message: "Failed to generate PDF report." });
    }
});

// ==========================================
// 2. STUDENTS LIST REPORT (EXCEL)
// ==========================================
router.get("/students/excel", async (req, res) => {
    try {
        const [students] = await db.query(`
            SELECT 
                s.register_number, u.name, u.email, u.phone,
                d.name as department, sem.name as semester, sec.name as section, s.academic_year
            FROM students s
            JOIN users u ON s.user_id = u.id
            LEFT JOIN departments d ON s.department_id = d.id
            LEFT JOIN semesters sem ON s.semester_id = sem.id
            LEFT JOIN sections sec ON s.section_id = sec.id
            ORDER BY s.register_number ASC
        `);

        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet("Students Directory");

        sheet.columns = [
            { header: "Register No", key: "register_number", width: 20 },
            { header: "Full Name", key: "name", width: 25 },
            { header: "Email Address", key: "email", width: 28 },
            { header: "Phone", key: "phone", width: 16 },
            { header: "Department", key: "department", width: 25 },
            { header: "Semester", key: "semester", width: 15 },
            { header: "Section", key: "section", width: 12 },
            { header: "Academic Year", key: "academic_year", width: 16 }
        ];

        sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };

        students.forEach(st => sheet.addRow(st));

        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename=SmartEdu_Students_${Date.now()}.xlsx`);

        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to export students list." });
    }
});

module.exports = router;
