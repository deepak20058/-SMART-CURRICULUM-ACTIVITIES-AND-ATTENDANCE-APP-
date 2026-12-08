const express = require("express");
const crypto = require("crypto");
const QRCode = require("qrcode");
const db = require("../db");
const { authenticate, authorize } = require("../middleware/auth");
const { uploadDoc } = require("../middleware/upload");
const { getAttendanceThreshold } = require("../utils/settings");

const router = express.Router();

// Enforce faculty privileges
router.use(authenticate, authorize("faculty", "admin"));

// Helper: Ensure faculty profile ID is resolved
async function getFacultyProfileId(userId) {
    const [rows] = await db.execute("SELECT id FROM faculty WHERE user_id = ?", [userId]);
    return rows.length > 0 ? rows[0].id : null;
}

// ==========================================
// A. FACULTY DASHBOARD OVERVIEW
// ==========================================
router.get("/dashboard-stats", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        if (!facultyId) {
            return res.status(404).json({ success: false, message: "Faculty profile not linked to user account." });
        }

        // 1. Assigned subjects count
        const [[{ totalSubjects }]] = await db.execute(
            "SELECT COUNT(DISTINCT subject_id) as totalSubjects FROM faculty_subjects WHERE faculty_id = ?",
            [facultyId]
        );

        // 2. Total students enrolled across assigned subjects
        const [[{ totalStudents }]] = await db.execute(`
            SELECT COUNT(DISTINCT ss.student_id) as totalStudents
            FROM student_subjects ss
            JOIN faculty_subjects fs ON ss.subject_id = fs.subject_id
            WHERE fs.faculty_id = ?
        `, [facultyId]);

        // 3. Today's classes from Timetable
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const todayDay = days[new Date().getDay()];

        const [todayClasses] = await db.execute(`
            SELECT t.id, t.start_time, t.end_time, t.classroom,
                   s.name as subject_name, s.code as subject_code,
                   d.name as department_name, sec.name as section_name
            FROM timetable t
            JOIN subjects s ON t.subject_id = s.id
            LEFT JOIN departments d ON t.department_id = d.id
            LEFT JOIN sections sec ON t.section_id = sec.id
            WHERE t.faculty_id = ? AND t.day_of_week = ?
            ORDER BY t.start_time ASC
        `, [facultyId, todayDay]);

        // 4. Pending assignments to evaluate
        const [[{ pendingEvaluations }]] = await db.execute(`
            SELECT COUNT(sub.id) as pendingEvaluations
            FROM assignment_submissions sub
            JOIN assignments a ON sub.assignment_id = a.id
            WHERE a.faculty_id = ? AND sub.status = 'submitted'
        `, [facultyId]);

        // 5. Pending Attendance Correction Requests
        const [[{ pendingCorrections }]] = await db.execute(`
            SELECT COUNT(cr.id) as pendingCorrections
            FROM attendance_correction_requests cr
            JOIN faculty_subjects fs ON cr.subject_id = fs.subject_id
            WHERE fs.faculty_id = ? AND cr.status = 'pending'
        `, [facultyId]);

        // 6. Mentee count assigned to this faculty
        const [[{ menteesCount }]] = await db.execute(
            "SELECT COUNT(*) as menteesCount FROM mentor_assignments WHERE faculty_id = ?",
            [facultyId]
        );

        // 7. Recent notifications
        const [notifications] = await db.execute(`
            SELECT id, title, message, type, is_read, created_at
            FROM notifications
            WHERE user_id = ?
            ORDER BY created_at DESC
            LIMIT 5
        `, [req.user.id]);

        res.json({
            success: true,
            stats: {
                totalSubjects,
                totalStudents,
                todayClassesCount: todayClasses.length,
                pendingEvaluations,
                pendingCorrections,
                menteesCount
            },
            todayClasses,
            notifications
        });
    } catch (error) {
        console.error("Faculty dashboard stats error:", error);
        res.status(500).json({ success: false, message: "Failed to load faculty dashboard statistics." });
    }
});

// ==========================================
// B. MY ASSIGNED SUBJECTS & ENROLLED STUDENTS
// ==========================================
router.get("/my-subjects", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);

        const [subjects] = await db.execute(`
            SELECT DISTINCT
                s.id, s.code, s.name, s.credits, s.type, s.syllabus,
                d.name as department_name, d.code as department_code,
                sem.name as semester_name, sem.number as semester_number,
                sec.name as section_name, sec.id as section_id,
                COUNT(DISTINCT ss.student_id) as enrolled_students_count
            FROM faculty_subjects fs
            JOIN subjects s ON fs.subject_id = s.id
            LEFT JOIN departments d ON s.department_id = d.id
            LEFT JOIN semesters sem ON s.semester_id = sem.id
            LEFT JOIN sections sec ON fs.section_id = sec.id
            LEFT JOIN student_subjects ss ON s.id = ss.subject_id
            WHERE fs.faculty_id = ?
            GROUP BY s.id, s.code, s.name, s.credits, s.type, s.syllabus, d.name, d.code, sem.name, sem.number, sec.name, sec.id
            ORDER BY s.code ASC
        `, [facultyId]);

        res.json({ success: true, subjects });
    } catch (error) {
        console.error("My subjects error:", error);
        res.status(500).json({ success: false, message: "Failed to retrieve assigned subjects." });
    }
});

// Get enrolled students for a specific assigned subject
router.get("/subjects/:subjectId/students", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        const subjectId = req.params.subjectId;

        // Verify assignment
        const [authCheck] = await db.execute(
            "SELECT id FROM faculty_subjects WHERE faculty_id = ? AND subject_id = ?",
            [facultyId, subjectId]
        );
        if (authCheck.length === 0 && req.user.role !== "admin") {
            return res.status(403).json({ success: false, message: "You are not assigned to this subject." });
        }

        const [students] = await db.execute(`
            SELECT 
                s.id as student_id,
                u.name as student_name,
                u.email,
                s.register_number,
                sec.name as section_name,
                d.name as department_name,
                COUNT(a.id) as total_classes,
                SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) as attended_classes,
                ROUND((SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0)) * 100, 1) as attendance_percentage
            FROM student_subjects ss
            JOIN students s ON ss.student_id = s.id
            JOIN users u ON s.user_id = u.id
            LEFT JOIN sections sec ON s.section_id = sec.id
            LEFT JOIN departments d ON s.department_id = d.id
            LEFT JOIN attendance a ON s.id = a.student_id AND a.subject_id = ?
            WHERE ss.subject_id = ? AND u.is_active = 1
            GROUP BY s.id, u.name, u.email, s.register_number, sec.name, d.name
            ORDER BY s.register_number ASC
        `, [subjectId, subjectId]);

        const eligibilityThreshold = await getAttendanceThreshold();
        res.json({ success: true, eligibilityThreshold, students });
    } catch (error) {
        console.error("Fetch subject students error:", error);
        res.status(500).json({ success: false, message: "Failed to fetch enrolled students." });
    }
});

// ==========================================
// C. ATTENDANCE MANAGEMENT (MANUAL P/L/A)
// ==========================================
// Get attendance history for a subject
router.get("/attendance/history", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        const { subject_id, date } = req.query;

        if (!subject_id) {
            return res.status(400).json({ success: false, message: "subject_id is required." });
        }

        let query = `
            SELECT 
                a.id as attendance_id,
                a.date,
                a.status,
                a.remarks,
                a.marked_via,
                s.id as student_id,
                u.name as student_name,
                s.register_number,
                sub.name as subject_name,
                sub.code as subject_code
            FROM attendance a
            JOIN students s ON a.student_id = s.id
            JOIN users u ON s.user_id = u.id
            JOIN subjects sub ON a.subject_id = sub.id
            WHERE a.subject_id = ?
        `;
        const params = [subject_id];

        if (date) {
            query += " AND a.date = ?";
            params.push(date);
        }

        query += " ORDER BY a.date DESC, s.register_number ASC";

        const [history] = await db.query(query, params);
        res.json({ success: true, history });
    } catch (error) {
        console.error("Attendance history error:", error);
        res.status(500).json({ success: false, message: "Failed to fetch attendance history." });
    }
});

// Save or Update Attendance Records
router.post("/attendance/save", async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        const { subject_id, date, records } = req.body;
        // records: [ { student_id: 1, status: 'P'|'L'|'A', remarks: '' } ]

        if (!subject_id || !date || !Array.isArray(records) || records.length === 0) {
            await connection.rollback();
            return res.status(400).json({ success: false, message: "Subject, date, and student attendance records are required." });
        }

        // Verify assignment
        const [authCheck] = await connection.execute(
            "SELECT id FROM faculty_subjects WHERE faculty_id = ? AND subject_id = ?",
            [facultyId, subject_id]
        );
        if (authCheck.length === 0 && req.user.role !== "admin") {
            await connection.rollback();
            return res.status(403).json({ success: false, message: "You are not assigned to mark attendance for this subject." });
        }

        for (const record of records) {
            const { student_id, status, remarks } = record;
            if (!['P', 'L', 'A'].includes(status)) continue;

            await connection.execute(`
                INSERT INTO attendance (student_id, subject_id, date, status, remarks, marked_via)
                VALUES (?, ?, ?, ?, ?, 'manual')
                ON DUPLICATE KEY UPDATE
                    status = VALUES(status),
                    remarks = VALUES(remarks),
                    marked_via = 'manual'
            `, [student_id, subject_id, date, status, remarks || null]);
        }

        await connection.commit();

        res.json({
            success: true,
            message: `Attendance for ${records.length} students saved successfully for ${date}!`
        });
    } catch (error) {
        await connection.rollback();
        console.error("Save attendance error:", error);
        res.status(500).json({ success: false, message: "Failed to save attendance." });
    } finally {
        connection.release();
    }
});

// ==========================================
// D. QR CODE ATTENDANCE SESSIONS
// ==========================================
// 1. Generate QR Attendance Session
router.post("/attendance/qr/create-session", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        const { subject_id, section_id, duration_minutes = 10 } = req.body;

        if (!subject_id) {
            return res.status(400).json({ success: false, message: "subject_id is required." });
        }

        // Close any prior active sessions by this faculty for this subject
        await db.execute(
            "UPDATE attendance_sessions SET is_active = 0 WHERE faculty_id = ? AND subject_id = ? AND is_active = 1",
            [facultyId, subject_id]
        );

        // Generate a random session code and secure token
        const sessionCode = "SES-" + crypto.randomBytes(3).toString("hex").toUpperCase();
        const qrToken = crypto.randomBytes(24).toString("hex");

        const expiresAt = new Date(Date.now() + duration_minutes * 60 * 1000);
        const todayDate = new Date().toISOString().split("T")[0];

        const [result] = await db.execute(`
            INSERT INTO attendance_sessions (subject_id, faculty_id, section_id, session_date, start_time, session_code, qr_token, qr_expires_at, is_active)
            VALUES (?, ?, ?, ?, CURTIME(), ?, ?, ?, 1)
        `, [subject_id, facultyId, section_id || null, todayDate, sessionCode, qrToken, expiresAt]);

        const sessionId = result.insertId;

        // Payload encoded inside QR code
        const qrPayload = JSON.stringify({
            sessionId,
            subjectId: subject_id,
            qrToken,
            code: sessionCode
        });

        // Generate Base64 Data URL for QR Code image
        const qrDataUrl = await QRCode.toDataURL(qrPayload, {
            width: 320,
            margin: 2,
            color: { dark: "#0f172a", light: "#ffffff" }
        });

        res.json({
            success: true,
            message: "QR Code Attendance session created successfully!",
            session: {
                id: sessionId,
                sessionCode,
                qrToken,
                qrDataUrl,
                expiresAt,
                durationMinutes: duration_minutes
            }
        });
    } catch (error) {
        console.error("Create QR session error:", error);
        res.status(500).json({ success: false, message: "Failed to generate QR attendance session." });
    }
});

// 2. View Live Scans for Active QR Session
router.get("/attendance/qr/:sessionId/scans", async (req, res) => {
    try {
        const sessionId = req.params.sessionId;

        const [sessionRows] = await db.execute(
            "SELECT s.*, sub.name as subject_name, sub.code as subject_code FROM attendance_sessions s JOIN subjects sub ON s.subject_id = sub.id WHERE s.id = ?",
            [sessionId]
        );
        if (sessionRows.length === 0) return res.status(404).json({ success: false, message: "Session not found." });

        const session = sessionRows[0];

        // Fetch students who have marked attendance for this session
        const [scans] = await db.execute(`
            SELECT a.id, a.created_at as scanned_at, a.status,
                   s.register_number, u.name as student_name
            FROM attendance a
            JOIN students s ON a.student_id = s.id
            JOIN users u ON s.user_id = u.id
            WHERE a.session_id = ?
            ORDER BY a.created_at DESC
        `, [sessionId]);

        res.json({
            success: true,
            session,
            totalScans: scans.length,
            scans
        });
    } catch (error) {
        console.error("Fetch QR scans error:", error);
        res.status(500).json({ success: false, message: "Failed to fetch scan details." });
    }
});

// 3. Close QR Session
router.post("/attendance/qr/:sessionId/close", async (req, res) => {
    try {
        const sessionId = req.params.sessionId;
        await db.execute("UPDATE attendance_sessions SET is_active = 0 WHERE id = ?", [sessionId]);
        res.json({ success: true, message: "Attendance session closed successfully." });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to close session." });
    }
});

// ==========================================
// E. ASSIGNMENT MANAGEMENT
// ==========================================
// Get assignments created by this faculty
router.get("/assignments", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);

        const [assignments] = await db.execute(`
            SELECT 
                a.*,
                sub.name as subject_name, sub.code as subject_code,
                COUNT(subm.id) as total_submissions,
                SUM(CASE WHEN subm.status = 'evaluated' THEN 1 ELSE 0 END) as evaluated_submissions
            FROM assignments a
            JOIN subjects sub ON a.subject_id = sub.id
            LEFT JOIN assignment_submissions subm ON a.id = subm.assignment_id
            WHERE a.faculty_id = ?
            GROUP BY a.id, sub.name, sub.code
            ORDER BY a.created_at DESC
        `, [facultyId]);

        res.json({ success: true, assignments });
    } catch (error) {
        console.error("Fetch assignments error:", error);
        res.status(500).json({ success: false, message: "Failed to load assignments." });
    }
});

// Create assignment with optional file attachment
router.post("/assignments", uploadDoc.single("attachment"), async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        const { title, description, subject_id, section_id, deadline, max_marks } = req.body;

        if (!title || !subject_id || !deadline) {
            return res.status(400).json({ success: false, message: "Title, subject, and deadline are required." });
        }

        let attachmentUrl = null;
        let attachmentName = null;
        if (req.file) {
            attachmentUrl = `/uploads/assignments/${req.file.filename}`;
            attachmentName = req.file.originalname;
        }

        const [result] = await db.execute(`
            INSERT INTO assignments (title, description, subject_id, faculty_id, section_id, deadline, max_marks, attachment_url, attachment_name)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            title.trim(),
            description || "",
            subject_id,
            facultyId,
            section_id || null,
            deadline,
            max_marks || 100.0,
            attachmentUrl,
            attachmentName
        ]);

        const assignmentId = result.insertId;

        // Notify enrolled students
        const [enrolledStudents] = await db.execute(
            "SELECT s.user_id FROM student_subjects ss JOIN students s ON ss.student_id = s.id WHERE ss.subject_id = ?",
            [subject_id]
        );

        for (const st of enrolledStudents) {
            await db.execute(`
                INSERT INTO notifications (user_id, title, message, type, link)
                VALUES (?, ?, ?, 'assignment', '/student-dashboard.html#assignments')
            `, [st.user_id, `New Assignment: ${title.trim()}`, `Deadline: ${new Date(deadline).toLocaleString()}`]);
        }

        res.status(201).json({
            success: true,
            message: "Assignment published successfully!",
            assignmentId
        });
    } catch (error) {
        console.error("Create assignment error:", error);
        res.status(500).json({ success: false, message: "Failed to create assignment." });
    }
});

// Get submissions for an assignment
router.get("/assignments/:assignmentId/submissions", async (req, res) => {
    try {
        const assignmentId = req.params.assignmentId;

        const [submissions] = await db.execute(`
            SELECT 
                subm.*,
                s.register_number,
                u.name as student_name,
                u.email as student_email
            FROM assignment_submissions subm
            JOIN students s ON subm.student_id = s.id
            JOIN users u ON s.user_id = u.id
            WHERE subm.assignment_id = ?
            ORDER BY subm.submitted_at DESC
        `, [assignmentId]);

        res.json({ success: true, submissions });
    } catch (error) {
        console.error("Fetch submissions error:", error);
        res.status(500).json({ success: false, message: "Failed to fetch submissions." });
    }
});

// Evaluate submission (Marks & Feedback)
router.post("/submissions/:submissionId/evaluate", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        const submissionId = req.params.submissionId;
        const { marks_obtained, feedback } = req.body;

        if (marks_obtained === undefined || marks_obtained === null) {
            return res.status(400).json({ success: false, message: "Marks obtained are required." });
        }

        const [submRows] = await db.execute(
            "SELECT subm.student_id, s.user_id, a.title FROM assignment_submissions subm JOIN assignments a ON subm.assignment_id = a.id JOIN students s ON subm.student_id = s.id WHERE subm.id = ?",
            [submissionId]
        );
        if (submRows.length === 0) return res.status(404).json({ success: false, message: "Submission not found." });

        await db.execute(`
            UPDATE assignment_submissions
            SET marks_obtained = ?,
                feedback = ?,
                evaluated_by = ?,
                evaluated_at = NOW(),
                status = 'evaluated'
            WHERE id = ?
        `, [marks_obtained, feedback || "", facultyId, submissionId]);

        // Notify student
        const student = submRows[0];
        await db.execute(`
            INSERT INTO notifications (user_id, title, message, type, link)
            VALUES (?, ?, ?, 'assignment', '/student-dashboard.html#assignments')
        `, [student.user_id, `Assignment Evaluated: ${student.title}`, `You received ${marks_obtained} marks.`]);

        res.json({ success: true, message: "Submission evaluated successfully!" });
    } catch (error) {
        console.error("Evaluate submission error:", error);
        res.status(500).json({ success: false, message: "Failed to evaluate submission." });
    }
});

// ==========================================
// F. STUDY MATERIALS MANAGEMENT
// ==========================================
router.get("/study-materials", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);

        const [materials] = await db.execute(`
            SELECT sm.*, sub.name as subject_name, sub.code as subject_code
            FROM study_materials sm
            JOIN subjects sub ON sm.subject_id = sub.id
            WHERE sm.faculty_id = ?
            ORDER BY sm.created_at DESC
        `, [facultyId]);

        res.json({ success: true, materials });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to load study materials." });
    }
});

router.post("/study-materials", uploadDoc.single("file"), async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        const { title, description, subject_id } = req.body;

        if (!title || !subject_id || !req.file) {
            return res.status(400).json({ success: false, message: "Title, subject, and file are required." });
        }

        const fileUrl = `/uploads/materials/${req.file.filename}`;
        const fileName = req.file.originalname;
        const fileType = req.file.mimetype;
        const fileSize = (req.file.size / (1024 * 1024)).toFixed(2) + " MB";

        await db.execute(`
            INSERT INTO study_materials (title, description, subject_id, faculty_id, file_url, file_name, file_type, file_size)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [title.trim(), description || "", subject_id, facultyId, fileUrl, fileName, fileType, fileSize]);

        res.status(201).json({ success: true, message: "Study material uploaded successfully!" });
    } catch (error) {
        console.error("Upload material error:", error);
        res.status(500).json({ success: false, message: "Failed to upload study material." });
    }
});

router.delete("/study-materials/:id", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        await db.execute("DELETE FROM study_materials WHERE id = ? AND faculty_id = ?", [req.params.id, facultyId]);
        res.json({ success: true, message: "Study material deleted." });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to delete material." });
    }
});

// ==========================================
// G. CURRICULUM MANAGEMENT
// ==========================================
router.get("/curriculum/:subjectId", async (req, res) => {
    try {
        const subjectId = req.params.subjectId;

        const [units] = await db.execute(
            "SELECT * FROM curriculum WHERE subject_id = ? ORDER BY unit_number ASC",
            [subjectId]
        );

        for (const u of units) {
            const [topics] = await db.execute(
                "SELECT * FROM curriculum_topics WHERE curriculum_id = ? ORDER BY id ASC",
                [u.id]
            );
            u.topics = topics;
        }

        res.json({ success: true, units });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to load curriculum." });
    }
});

router.post("/curriculum/units", async (req, res) => {
    try {
        const { subject_id, unit_number, unit_title, description } = req.body;
        if (!subject_id || !unit_number || !unit_title) {
            return res.status(400).json({ success: false, message: "Subject, unit number, and title required." });
        }

        const [reslt] = await db.execute(
            "INSERT INTO curriculum (subject_id, unit_number, unit_title, description) VALUES (?, ?, ?, ?)",
            [subject_id, unit_number, unit_title.trim(), description || ""]
        );

        res.status(201).json({ success: true, message: "Syllabus unit created!", unitId: reslt.insertId });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to create unit." });
    }
});

router.post("/curriculum/topics", async (req, res) => {
    try {
        const { curriculum_id, topic_name } = req.body;
        if (!curriculum_id || !topic_name) {
            return res.status(400).json({ success: false, message: "Curriculum ID and topic name required." });
        }

        const [reslt] = await db.execute(
            "INSERT INTO curriculum_topics (curriculum_id, topic_name) VALUES (?, ?)",
            [curriculum_id, topic_name.trim()]
        );

        res.status(201).json({ success: true, message: "Topic added!", topicId: reslt.insertId });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to add topic." });
    }
});

router.patch("/curriculum/topics/:topicId/toggle", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        const topicId = req.params.topicId;
        const { is_completed } = req.body;

        await db.execute(`
            UPDATE curriculum_topics
            SET is_completed = ?,
                completed_at = ${is_completed ? 'NOW()' : 'NULL'},
                completed_by = ${is_completed ? '?' : 'NULL'}
            WHERE id = ?
        `, is_completed ? [1, facultyId, topicId] : [0, topicId]);

        res.json({ success: true, message: "Topic completion status updated." });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to update topic status." });
    }
});

// ==========================================
// H. ATTENDANCE CORRECTION REQUESTS REVIEW
// ==========================================
router.get("/correction-requests", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);

        const [requests] = await db.execute(`
            SELECT 
                cr.*,
                s.register_number,
                u.name as student_name,
                sub.name as subject_name, sub.code as subject_code
            FROM attendance_correction_requests cr
            JOIN students s ON cr.student_id = s.id
            JOIN users u ON s.user_id = u.id
            JOIN subjects sub ON cr.subject_id = sub.id
            JOIN faculty_subjects fs ON sub.id = fs.subject_id
            WHERE fs.faculty_id = ?
            ORDER BY cr.created_at DESC
        `, [facultyId]);

        res.json({ success: true, requests });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to fetch correction requests." });
    }
});

router.post("/correction-requests/:id/review", async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        const requestId = req.params.id;
        const { status, faculty_remarks } = req.body; // status: 'approved' | 'rejected'

        if (!['approved', 'rejected'].includes(status)) {
            await connection.rollback();
            return res.status(400).json({ success: false, message: "status must be 'approved' or 'rejected'." });
        }

        const [reqRows] = await connection.execute(
            "SELECT cr.*, s.user_id as student_user_id, sub.name as subject_name FROM attendance_correction_requests cr JOIN students s ON cr.student_id = s.id JOIN subjects sub ON cr.subject_id = sub.id WHERE cr.id = ?",
            [requestId]
        );
        if (reqRows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: "Request not found." });
        }

        const reqData = reqRows[0];

        // Update request record
        await connection.execute(`
            UPDATE attendance_correction_requests
            SET status = ?,
                faculty_remarks = ?,
                reviewed_by = ?,
                reviewed_at = NOW()
            WHERE id = ?
        `, [status, faculty_remarks || "", facultyId, requestId]);

        // If approved, update or insert into attendance table!
        if (status === "approved") {
            await connection.execute(`
                INSERT INTO attendance (student_id, subject_id, date, status, remarks, marked_via)
                VALUES (?, ?, ?, ?, 'Corrected via Student Request', 'manual')
                ON DUPLICATE KEY UPDATE
                    status = VALUES(status),
                    remarks = VALUES(remarks)
            `, [reqData.student_id, reqData.subject_id, reqData.attendance_date, reqData.requested_status]);
        }

        // Send notification to the student
        await connection.execute(`
            INSERT INTO notifications (user_id, title, message, type, link)
            VALUES (?, ?, ?, 'correction', '/student-dashboard.html#attendance')
        `, [
            reqData.student_user_id,
            `Attendance Correction ${status.toUpperCase()}`,
            `Your request for ${reqData.subject_name} on ${new Date(reqData.attendance_date).toLocaleDateString()} was ${status}. ${faculty_remarks ? 'Note: ' + faculty_remarks : ''}`
        ]);

        await connection.commit();
        res.json({ success: true, message: `Attendance correction request ${status} successfully!` });
    } catch (error) {
        await connection.rollback();
        console.error("Review correction error:", error);
        res.status(500).json({ success: false, message: "Failed to review correction request." });
    } finally {
        connection.release();
    }
});

// ==========================================
// I. INTERNAL MARKS MANAGEMENT
// ==========================================
router.get("/internal-marks", async (req, res) => {
    try {
        const { subject_id } = req.query;
        if (!subject_id) return res.status(400).json({ success: false, message: "subject_id required." });

        const [marks] = await db.execute(`
            SELECT 
                im.*,
                s.register_number,
                u.name as student_name
            FROM internal_marks im
            JOIN students s ON im.student_id = s.id
            JOIN users u ON s.user_id = u.id
            WHERE im.subject_id = ?
            ORDER BY s.register_number ASC, im.exam_type ASC
        `, [subject_id]);

        res.json({ success: true, marks });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to fetch marks." });
    }
});

router.post("/internal-marks", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        const { student_id, subject_id, exam_type, marks_obtained, max_marks, remarks } = req.body;

        if (!student_id || !subject_id || !exam_type || marks_obtained === undefined) {
            return res.status(400).json({ success: false, message: "Student, subject, exam type, and marks are required." });
        }

        await db.execute(`
            INSERT INTO internal_marks (student_id, subject_id, exam_type, marks_obtained, max_marks, remarks, entered_by)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [student_id, subject_id, exam_type, marks_obtained, max_marks || 100.0, remarks || "", facultyId]);

        res.status(201).json({ success: true, message: "Internal marks recorded!" });
    } catch (error) {
        console.error("Record marks error:", error);
        res.status(500).json({ success: false, message: "Failed to record marks." });
    }
});

// ==========================================
// J. MENTORSHIP - ASSIGNED MENTEES MANAGEMENT
// ==========================================
router.get("/mentees", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        if (!facultyId) {
            return res.status(404).json({ success: false, message: "Faculty profile not found." });
        }

        const [mentees] = await db.execute(`
            SELECT 
                s.id as student_id,
                s.register_number,
                u.name as student_name,
                u.email as student_email,
                COALESCE(s.phone, u.phone) as student_phone,
                s.academic_year,
                s.dob,
                s.address,
                s.parent_name,
                s.parent_relation,
                s.parent_phone,
                s.parent_email,
                s.parent_occupation,
                d.name as department_name,
                d.code as department_code,
                sem.name as semester_name,
                sec.name as section_name,
                ma.assigned_at,
                ma.notes as mentor_notes,
                COUNT(DISTINCT a.id) as total_classes,
                SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) as attended_classes,
                ROUND((SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0)) * 100, 1) as attendance_percentage,
                (
                    SELECT ROUND(AVG((im.marks_obtained / NULLIF(im.max_marks, 0)) * 100), 1)
                    FROM internal_marks im
                    WHERE im.student_id = s.id
                ) as avg_marks_percentage
            FROM mentor_assignments ma
            JOIN students s ON ma.student_id = s.id
            JOIN users u ON s.user_id = u.id
            LEFT JOIN departments d ON s.department_id = d.id
            LEFT JOIN semesters sem ON s.semester_id = sem.id
            LEFT JOIN sections sec ON s.section_id = sec.id
            LEFT JOIN attendance a ON s.id = a.student_id
            WHERE ma.faculty_id = ? AND u.is_active = 1
            GROUP BY 
                s.id, s.register_number, u.name, u.email, student_phone,
                s.academic_year, s.dob, s.address,
                s.parent_name, s.parent_relation, s.parent_phone, s.parent_email, s.parent_occupation,
                d.name, d.code, sem.name, sec.name, ma.assigned_at, ma.notes
            ORDER BY s.register_number ASC
        `, [facultyId]);

        const eligibilityThreshold = await getAttendanceThreshold();
        res.json({ success: true, eligibilityThreshold, mentees });
    } catch (error) {
        console.error("Fetch mentees error:", error);
        res.status(500).json({ success: false, message: "Failed to load assigned mentees." });
    }
});

// Get comprehensive dossier (student info, parent info, attendance, marks) for a specific mentee
router.get("/mentees/:studentId", async (req, res) => {
    try {
        const facultyId = req.user.profileId || await getFacultyProfileId(req.user.id);
        const studentId = req.params.studentId;

        // Strict verification: only allow viewing students assigned to this mentor (or admin)
        const [assignRows] = await db.execute(
            "SELECT id, assigned_at, notes FROM mentor_assignments WHERE faculty_id = ? AND student_id = ?",
            [facultyId, studentId]
        );
        if (assignRows.length === 0 && req.user.role !== "admin") {
            return res.status(403).json({
                success: false,
                message: "Access denied. This student is not assigned to you as a mentee."
            });
        }

        // 1. Student & Parents Profile
        const [profileRows] = await db.execute(`
            SELECT 
                s.id as student_id,
                s.register_number,
                u.name as student_name,
                u.email as student_email,
                COALESCE(s.phone, u.phone) as student_phone,
                s.academic_year,
                s.dob,
                s.address,
                s.parent_name,
                s.parent_relation,
                s.parent_phone,
                s.parent_email,
                s.parent_occupation,
                d.name as department_name,
                d.code as department_code,
                sem.name as semester_name,
                sec.name as section_name
            FROM students s
            JOIN users u ON s.user_id = u.id
            LEFT JOIN departments d ON s.department_id = d.id
            LEFT JOIN semesters sem ON s.semester_id = sem.id
            LEFT JOIN sections sec ON s.section_id = sec.id
            WHERE s.id = ?
        `, [studentId]);

        if (profileRows.length === 0) {
            return res.status(404).json({ success: false, message: "Student profile not found." });
        }

        // 2. Subject-wise Attendance Summary
        const [subjectAttendance] = await db.execute(`
            SELECT 
                sub.id as subject_id,
                sub.code as subject_code,
                sub.name as subject_name,
                COUNT(a.id) as total_conducted,
                SUM(CASE WHEN a.status = 'P' THEN 1 ELSE 0 END) as present_count,
                SUM(CASE WHEN a.status = 'L' THEN 1 ELSE 0 END) as late_count,
                SUM(CASE WHEN a.status = 'A' THEN 1 ELSE 0 END) as absent_count,
                ROUND((SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0)) * 100, 1) as percentage
            FROM student_subjects ss
            JOIN subjects sub ON ss.subject_id = sub.id
            LEFT JOIN attendance a ON sub.id = a.subject_id AND a.student_id = ?
            WHERE ss.student_id = ?
            GROUP BY sub.id, sub.code, sub.name
            ORDER BY sub.code ASC
        `, [studentId, studentId]);

        // Overall attendance calculation
        let totalConducted = 0;
        let totalAttended = 0;
        subjectAttendance.forEach(item => {
            totalConducted += Number(item.total_conducted || 0);
            totalAttended += Number(item.present_count || 0) + Number(item.late_count || 0);
        });
        const overallAttendancePct = totalConducted > 0
            ? Math.round((totalAttended / totalConducted) * 1000) / 10
            : 100;

        // 3. Recent Attendance Logs (last 20 records)
        const [recentAttendanceLogs] = await db.execute(`
            SELECT a.date, a.status, a.remarks, a.marked_via, sub.code as subject_code, sub.name as subject_name
            FROM attendance a
            JOIN subjects sub ON a.subject_id = sub.id
            WHERE a.student_id = ?
            ORDER BY a.date DESC, sub.code ASC
            LIMIT 25
        `, [studentId]);

        // 4. Internal Marks
        const [internalMarks] = await db.execute(`
            SELECT 
                im.id, im.exam_type, im.marks_obtained, im.max_marks, im.remarks, im.created_at,
                sub.code as subject_code, sub.name as subject_name,
                ROUND((im.marks_obtained / NULLIF(im.max_marks, 0)) * 100, 1) as percentage
            FROM internal_marks im
            JOIN subjects sub ON im.subject_id = sub.id
            WHERE im.student_id = ?
            ORDER BY sub.code ASC, im.exam_type ASC
        `, [studentId]);

        // 5. Assignment Submissions & Grades
        const [assignmentGrades] = await db.execute(`
            SELECT 
                a.title as assignment_title, a.max_marks, a.deadline,
                sub.code as subject_code, sub.name as subject_name,
                subm.status, subm.marks_obtained, subm.feedback, subm.submitted_at
            FROM assignment_submissions subm
            JOIN assignments a ON subm.assignment_id = a.id
            JOIN subjects sub ON a.subject_id = sub.id
            WHERE subm.student_id = ?
            ORDER BY subm.submitted_at DESC
        `, [studentId]);

        const eligibilityThreshold = await getAttendanceThreshold();
        res.json({
            success: true,
            eligibilityThreshold,
            assignmentInfo: assignRows[0] || null,
            student: profileRows[0],
            overallAttendance: {
                totalConducted,
                totalAttended,
                percentage: overallAttendancePct,
                isEligible: overallAttendancePct >= eligibilityThreshold
            },
            subjectAttendance,
            recentAttendanceLogs,
            internalMarks,
            assignmentGrades
        });
    } catch (error) {
        console.error("Fetch mentee dossier error:", error);
        res.status(500).json({ success: false, message: "Failed to load mentee dossier." });
    }
});

module.exports = router;
