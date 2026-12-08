const express = require("express");
const db = require("../db");
const { authenticate, authorize } = require("../middleware/auth");
const { uploadDoc } = require("../middleware/upload");
const { getAttendanceThreshold } = require("../utils/settings");

const router = express.Router();

// Enforce student privileges
router.use(authenticate, authorize("student", "admin"));

// Helper: Ensure student profile ID is resolved
async function getStudentProfileId(userId) {
    const [rows] = await db.execute("SELECT id FROM students WHERE user_id = ?", [userId]);
    return rows.length > 0 ? rows[0].id : null;
}

// ==========================================
// A. STUDENT DASHBOARD OVERVIEW & STATS
// ==========================================
router.get("/dashboard-stats", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);
        if (!studentId) {
            return res.status(404).json({ success: false, message: "Student profile not linked." });
        }

        // 1. Overall Attendance
        const [[attTotals]] = await db.execute(`
            SELECT 
                COUNT(*) as totalClasses,
                SUM(CASE WHEN status IN ('P', 'L') THEN 1 ELSE 0 END) as attendedClasses
            FROM attendance
            WHERE student_id = ?
        `, [studentId]);

        const threshold = await getAttendanceThreshold();
        const p = threshold / 100;

        const totalConducted = Number(attTotals.totalClasses) || 0;
        const totalAttended = Number(attTotals.attendedClasses) || 0;
        const overallAttendance = totalConducted > 0
            ? Math.round((totalAttended / totalConducted) * 1000) / 10
            : 100;
        const isEligible = overallAttendance >= threshold;
        const classesNeeded = (!isEligible && totalConducted > 0 && p < 1)
            ? Math.max(1, Math.ceil((p * totalConducted - totalAttended) / (1 - p)))
            : 0;
        const classesCanMiss = (isEligible && totalConducted > 0 && p > 0)
            ? Math.max(0, Math.floor((totalAttended - p * totalConducted) / p))
            : 0;
        const requiredForCurrent = totalConducted > 0 ? Math.ceil(p * totalConducted) : 0;

        // Subject-wise low attendance check (< threshold)
        const [subjRows] = await db.execute(`
            SELECT 
                sub.id as subject_id,
                sub.code as subject_code,
                sub.name as subject_name,
                COUNT(a.id) as conducted,
                SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) as attended
            FROM student_subjects ss
            JOIN subjects sub ON ss.subject_id = sub.id
            LEFT JOIN attendance a ON sub.id = a.subject_id AND a.student_id = ?
            WHERE ss.student_id = ?
            GROUP BY sub.id, sub.code, sub.name
            ORDER BY sub.code ASC
        `, [studentId, studentId]);

        const lowAttendanceSubjects = subjRows
            .map(s => {
                const cond = Number(s.conducted) || 0;
                const att = Number(s.attended) || 0;
                const pct = cond > 0 ? Math.round((att / cond) * 1000) / 10 : 100;
                const need = (cond > 0 && pct < threshold && p < 1) ? Math.max(1, Math.ceil((p * cond - att) / (1 - p))) : 0;
                return {
                    subjectId: s.subject_id,
                    subjectCode: s.subject_code,
                    subjectName: s.subject_name,
                    conducted: cond,
                    attended: att,
                    percentage: pct,
                    classesNeeded: need
                };
            })
            .filter(s => s.conducted > 0 && s.percentage < threshold);

        // 2. Total Enrolled Subjects
        const [[{ enrolledCount }]] = await db.execute(
            "SELECT COUNT(*) as enrolledCount FROM student_subjects WHERE student_id = ?",
            [studentId]
        );

        // 3. Pending Assignments
        const [pendingAssignments] = await db.execute(`
            SELECT a.id, a.title, a.deadline, sub.name as subject_name
            FROM assignments a
            JOIN student_subjects ss ON a.subject_id = ss.subject_id
            JOIN subjects sub ON a.subject_id = sub.id
            LEFT JOIN assignment_submissions subm ON a.id = subm.assignment_id AND subm.student_id = ?
            WHERE ss.student_id = ? 
              AND subm.id IS NULL 
              AND a.deadline >= NOW()
            ORDER BY a.deadline ASC
            LIMIT 5
        `, [studentId, studentId]);

        // 4. Recent Notifications
        const [notifications] = await db.execute(`
            SELECT id, title, message, type, is_read, created_at
            FROM notifications
            WHERE user_id = ?
            ORDER BY created_at DESC
            LIMIT 5
        `, [req.user.id]);

        // 5. Today's Classes from Timetable
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const todayDay = days[new Date().getDay()];

        const [todayClasses] = await db.execute(`
            SELECT t.id, t.start_time, t.end_time, t.classroom,
                   sub.name as subject_name, sub.code as subject_code,
                   u.name as faculty_name
            FROM timetable t
            JOIN subjects sub ON t.subject_id = sub.id
            JOIN student_subjects ss ON sub.id = ss.subject_id
            LEFT JOIN faculty f ON t.faculty_id = f.id
            LEFT JOIN users u ON f.user_id = u.id
            WHERE ss.student_id = ? AND t.day_of_week = ?
            ORDER BY t.start_time ASC
        `, [studentId, todayDay]);

        // 6. Recent Internal Marks
        const [recentMarks] = await db.execute(`
            SELECT im.exam_type, im.marks_obtained, im.max_marks, sub.name as subject_name
            FROM internal_marks im
            JOIN subjects sub ON im.subject_id = sub.id
            WHERE im.student_id = ?
            ORDER BY im.created_at DESC
            LIMIT 5
        `, [studentId]);

        res.json({
            success: true,
            stats: {
                overallAttendance,
                totalConducted,
                totalAttended,
                eligibilityThreshold: threshold,
                isEligible,
                classesNeeded,
                classesCanMiss,
                requiredForCurrent,
                lowAttendanceSubjects,
                enrolledCount,
                pendingAssignmentsCount: pendingAssignments.length,
                pendingAssignments
            },
            todayClasses,
            recentMarks,
            notifications
        });
    } catch (error) {
        console.error("Student dashboard stats error:", error);
        res.status(500).json({ success: false, message: "Failed to load student dashboard stats." });
    }
});

// ==========================================
// B. PROFILE DETAILS & UPDATE PERMITTED INFO
// ==========================================
router.get("/profile", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);

        const [profileRows] = await db.execute(`
            SELECT 
                s.id as student_id,
                u.id as user_id,
                u.name,
                u.email,
                u.phone,
                u.profile_pic,
                s.register_number,
                s.academic_year,
                s.dob,
                s.address,
                d.name as department_name,
                d.code as department_code,
                sem.name as semester_name,
                sem.number as semester_number,
                sec.name as section_name
            FROM students s
            JOIN users u ON s.user_id = u.id
            LEFT JOIN departments d ON s.department_id = d.id
            LEFT JOIN semesters sem ON s.semester_id = sem.id
            LEFT JOIN sections sec ON s.section_id = sec.id
            WHERE s.id = ?
        `, [studentId]);

        if (profileRows.length === 0) return res.status(404).json({ success: false, message: "Student profile not found." });

        res.json({ success: true, profile: profileRows[0] });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to load profile." });
    }
});

// Update permitted personal info (phone, address, dob)
router.put("/profile", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);
        const { phone, address, dob } = req.body;

        if (phone) {
            await db.execute("UPDATE users SET phone = ? WHERE id = ?", [phone.trim(), req.user.id]);
        }

        await db.execute(
            "UPDATE students SET phone = COALESCE(?, phone), address = COALESCE(?, address), dob = COALESCE(?, dob) WHERE id = ?",
            [phone ? phone.trim() : null, address || null, dob || null, studentId]
        );

        res.json({ success: true, message: "Profile updated successfully!" });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to update profile." });
    }
});

// ==========================================
// C. MY SUBJECTS & SYLLABUS
// ==========================================
router.get("/my-subjects", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);

        const [subjects] = await db.execute(`
            SELECT 
                sub.id, sub.code, sub.name, sub.credits, sub.type, sub.syllabus,
                d.name as department_name,
                sem.name as semester_name,
                GROUP_CONCAT(DISTINCT u.name SEPARATOR ', ') as faculty_names,
                COUNT(a.id) as total_classes,
                SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) as attended_classes,
                ROUND((SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0)) * 100, 1) as attendance_percentage
            FROM student_subjects ss
            JOIN subjects sub ON ss.subject_id = sub.id
            LEFT JOIN departments d ON sub.department_id = d.id
            LEFT JOIN semesters sem ON sub.semester_id = sem.id
            LEFT JOIN faculty_subjects fs ON sub.id = fs.subject_id
            LEFT JOIN faculty f ON fs.faculty_id = f.id
            LEFT JOIN users u ON f.user_id = u.id
            LEFT JOIN attendance a ON a.student_id = ? AND a.subject_id = sub.id
            WHERE ss.student_id = ?
            GROUP BY sub.id, sub.code, sub.name, sub.credits, sub.type, sub.syllabus, d.name, sem.name
            ORDER BY sub.code ASC
        `, [studentId, studentId]);

        const eligibilityThreshold = await getAttendanceThreshold();
        res.json({ success: true, eligibilityThreshold, subjects });
    } catch (error) {
        console.error("Fetch student subjects error:", error);
        res.status(500).json({ success: false, message: "Failed to fetch subjects." });
    }
});

// ==========================================
// D. ATTENDANCE BREAKDOWN & DAILY LOGS
// ==========================================
router.get("/attendance", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);
        const { subject_id } = req.query;

        // 1. Subject-wise summary
        const [subjectSummary] = await db.execute(`
            SELECT 
                sub.id as subject_id,
                sub.name as subject_name,
                sub.code as subject_code,
                COUNT(a.id) as total_conducted,
                SUM(CASE WHEN a.status = 'P' THEN 1 ELSE 0 END) as present_count,
                SUM(CASE WHEN a.status = 'L' THEN 1 ELSE 0 END) as late_count,
                SUM(CASE WHEN a.status = 'A' THEN 1 ELSE 0 END) as absent_count,
                ROUND((SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0)) * 100, 1) as percentage
            FROM student_subjects ss
            JOIN subjects sub ON ss.subject_id = sub.id
            LEFT JOIN attendance a ON sub.id = a.subject_id AND a.student_id = ?
            WHERE ss.student_id = ?
            GROUP BY sub.id, sub.name, sub.code
            ORDER BY sub.code ASC
        `, [studentId, studentId]);

        // 2. Detailed Attendance Log
        let logQuery = `
            SELECT 
                a.id, a.date, a.status, a.remarks, a.marked_via,
                sub.name as subject_name, sub.code as subject_code
            FROM attendance a
            JOIN subjects sub ON a.subject_id = sub.id
            WHERE a.student_id = ?
        `;
        const params = [studentId];
        if (subject_id) {
            logQuery += " AND a.subject_id = ?";
            params.push(subject_id);
        }
        logQuery += " ORDER BY a.date DESC";

        const [logs] = await db.query(logQuery, params);

        const eligibilityThreshold = await getAttendanceThreshold();
        res.json({
            success: true,
            eligibilityThreshold,
            summary: subjectSummary,
            logs
        });
    } catch (error) {
        console.error("Attendance fetch error:", error);
        res.status(500).json({ success: false, message: "Failed to load attendance records." });
    }
});

// ==========================================
// E. SMART ATTENDANCE PREDICTOR
// ==========================================
router.get("/attendance/predictor", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);

        const [subjects] = await db.execute(`
            SELECT 
                sub.id as subject_id,
                sub.name as subject_name,
                sub.code as subject_code,
                COUNT(a.id) as total_conducted,
                SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) as attended_classes
            FROM student_subjects ss
            JOIN subjects sub ON ss.subject_id = sub.id
            LEFT JOIN attendance a ON sub.id = a.subject_id AND a.student_id = ?
            WHERE ss.student_id = ?
            GROUP BY sub.id, sub.name, sub.code
            ORDER BY sub.code ASC
        `, [studentId, studentId]);

        const targetPercent = await getAttendanceThreshold();
        const p = targetPercent / 100;
        const predictions = subjects.map(item => {
            const T = Number(item.total_conducted) || 0;
            const A = Number(item.attended_classes) || 0;
            const currentPercentage = T > 0 ? Math.round((A / T) * 1000) / 10 : 100.0;

            let status = "good";
            let message = "";
            let classesNeeded = 0;
            let classesCanMiss = 0;

            if (T === 0) {
                status = "neutral";
                message = "No classes conducted yet. Maintain regular attendance.";
            } else if (currentPercentage >= targetPercent) {
                classesCanMiss = p > 0 ? Math.max(0, Math.floor((A - p * T) / p)) : 0;
                if (classesCanMiss > 0) {
                    status = "safe";
                    message = `Your attendance is ${currentPercentage}%. You can safely miss up to ${classesCanMiss} class${classesCanMiss > 1 ? 'es' : ''} while maintaining at least ${targetPercent}%.`;
                } else {
                    status = "warning";
                    message = `Your attendance is ${currentPercentage}%. You are right on the threshold (${targetPercent}%); do not miss upcoming classes.`;
                }
            } else {
                classesNeeded = p < 1 ? Math.max(1, Math.ceil((p * T - A) / (1 - p))) : 0;
                status = "danger";
                message = p < 1
                    ? `Your attendance is ${currentPercentage}%. You need to attend the next ${classesNeeded} consecutive class${classesNeeded > 1 ? 'es' : ''} to reach approximately ${targetPercent}%.`
                    : `Your attendance is ${currentPercentage}%. 100% attendance is required.`;
            }

            return {
                subjectId: item.subject_id,
                subjectCode: item.subject_code,
                subjectName: item.subject_name,
                totalConducted: T,
                attendedClasses: A,
                currentPercentage,
                targetRequired: targetPercent,
                status,
                classesNeeded,
                classesCanMiss,
                message,
                disclaimer: `Predictions assume consecutive future class attendance and ${targetPercent}% regulatory requirement.`
            };
        });

        res.json({ success: true, eligibilityThreshold: targetPercent, predictions });
    } catch (error) {
        console.error("Attendance predictor error:", error);
        res.status(500).json({ success: false, message: "Failed to calculate attendance predictions." });
    }
});

// ==========================================
// F. QR CODE ATTENDANCE SUBMISSION
// ==========================================
router.post("/attendance/qr/scan", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);
        const { sessionId, qrToken, sessionCode } = req.body;

        if (!sessionId || (!qrToken && !sessionCode)) {
            return res.status(400).json({ success: false, message: "Session details or QR token are missing." });
        }

        // 1. Fetch and validate session
        const [sessionRows] = await db.execute(`
            SELECT s.*, sub.name as subject_name
            FROM attendance_sessions s
            JOIN subjects sub ON s.subject_id = sub.id
            WHERE s.id = ? AND s.is_active = 1
        `, [sessionId]);

        if (sessionRows.length === 0) {
            return res.status(400).json({ success: false, message: "This attendance session is closed or invalid." });
        }

        const session = sessionRows[0];

        // 2. Validate token or code
        if (qrToken && session.qr_token !== qrToken) {
            return res.status(400).json({ success: false, message: "Invalid or tampered QR Code token." });
        }
        if (sessionCode && session.session_code !== sessionCode.trim().toUpperCase()) {
            return res.status(400).json({ success: false, message: "Incorrect session code." });
        }

        // 3. Validate expiration
        const now = new Date();
        const expiresAt = new Date(session.qr_expires_at);
        if (now > expiresAt) {
            return res.status(400).json({ success: false, message: "This QR Code has expired. Request faculty for a new code." });
        }

        // 4. Validate Student Enrollment in this subject
        const [enrolled] = await db.execute(
            "SELECT id FROM student_subjects WHERE student_id = ? AND subject_id = ?",
            [studentId, session.subject_id]
        );
        if (enrolled.length === 0) {
            return res.status(403).json({ success: false, message: `You are not enrolled in ${session.subject_name}.` });
        }

        // 5. Prevent duplicate attendance for this session or date
        const [existing] = await db.execute(
            "SELECT id FROM attendance WHERE student_id = ? AND subject_id = ? AND date = ?",
            [studentId, session.subject_id, session.session_date]
        );
        if (existing.length > 0) {
            return res.status(409).json({ success: false, message: "You have already marked attendance for this class session today." });
        }

        // 6. Record Attendance
        await db.execute(`
            INSERT INTO attendance (session_id, student_id, subject_id, date, status, remarks, marked_via)
            VALUES (?, ?, ?, ?, 'P', 'Verified via QR Code Scan', 'qr')
        `, [session.id, studentId, session.subject_id, session.session_date]);

        res.json({
            success: true,
            message: `Attendance marked PRESENT for ${session.subject_name} via QR scan!`
        });
    } catch (error) {
        console.error("QR Scan error:", error);
        res.status(500).json({ success: false, message: "Failed to process QR attendance." });
    }
});

// ==========================================
// G. ASSIGNMENT MANAGEMENT & SUBMISSIONS
// ==========================================
router.get("/assignments", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);

        const [assignments] = await db.execute(`
            SELECT 
                a.*,
                sub.name as subject_name, sub.code as subject_code,
                u.name as faculty_name,
                subm.id as submission_id,
                subm.submitted_at,
                subm.file_url as submission_file_url,
                subm.file_name as submission_file_name,
                subm.submission_text,
                subm.marks_obtained,
                subm.feedback,
                subm.status as submission_status
            FROM student_subjects ss
            JOIN assignments a ON ss.subject_id = a.subject_id
            JOIN subjects sub ON a.subject_id = sub.id
            JOIN faculty f ON a.faculty_id = f.id
            JOIN users u ON f.user_id = u.id
            LEFT JOIN assignment_submissions subm ON a.id = subm.assignment_id AND subm.student_id = ?
            WHERE ss.student_id = ?
            ORDER BY a.deadline ASC
        `, [studentId, studentId]);

        res.json({ success: true, assignments });
    } catch (error) {
        console.error("Student assignments error:", error);
        res.status(500).json({ success: false, message: "Failed to load assignments." });
    }
});

// Submit assignment with file or text
router.post("/assignments/:assignmentId/submit", uploadDoc.single("submission_file"), async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);
        const assignmentId = req.params.assignmentId;
        const { submission_text } = req.body;

        if (!req.file && (!submission_text || submission_text.trim() === "")) {
            return res.status(400).json({ success: false, message: "Please provide either a submission document or text." });
        }

        const [assignRows] = await db.execute(
            "SELECT deadline, faculty_id, title FROM assignments WHERE id = ?",
            [assignmentId]
        );
        if (assignRows.length === 0) return res.status(404).json({ success: false, message: "Assignment not found." });

        const assignment = assignRows[0];
        const isLate = new Date() > new Date(assignment.deadline);
        const status = isLate ? "late" : "submitted";

        let fileUrl = null;
        let fileName = null;
        if (req.file) {
            fileUrl = `/uploads/submissions/${req.file.filename}`;
            fileName = req.file.originalname;
        }

        // Upsert submission
        await db.execute(`
            INSERT INTO assignment_submissions (assignment_id, student_id, submission_text, file_url, file_name, submitted_at, status)
            VALUES (?, ?, ?, ?, ?, NOW(), ?)
            ON DUPLICATE KEY UPDATE
                submission_text = VALUES(submission_text),
                file_url = COALESCE(VALUES(file_url), file_url),
                file_name = COALESCE(VALUES(file_name), file_name),
                submitted_at = NOW(),
                status = VALUES(status)
        `, [assignmentId, studentId, submission_text || "", fileUrl, fileName, status]);

        res.json({
            success: true,
            message: `Assignment submitted successfully${isLate ? ' (marked Late)' : ''}!`
        });
    } catch (error) {
        console.error("Submit assignment error:", error);
        res.status(500).json({ success: false, message: "Failed to submit assignment." });
    }
});

// ==========================================
// H. STUDY MATERIALS (DOWNLOADABLE)
// ==========================================
router.get("/study-materials", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);

        const [materials] = await db.execute(`
            SELECT sm.*, sub.name as subject_name, sub.code as subject_code, u.name as faculty_name
            FROM student_subjects ss
            JOIN study_materials sm ON ss.subject_id = sm.subject_id
            JOIN subjects sub ON sm.subject_id = sub.id
            JOIN faculty f ON sm.faculty_id = f.id
            JOIN users u ON f.user_id = u.id
            WHERE ss.student_id = ?
            ORDER BY sm.created_at DESC
        `, [studentId]);

        res.json({ success: true, materials });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to load study materials." });
    }
});

// ==========================================
// I. ACADEMIC PERFORMANCE & MARKS
// ==========================================
router.get("/performance", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);

        const [marks] = await db.execute(`
            SELECT 
                im.*,
                sub.name as subject_name, sub.code as subject_code
            FROM internal_marks im
            JOIN subjects sub ON im.subject_id = sub.id
            WHERE im.student_id = ?
            ORDER BY sub.name ASC, im.exam_type ASC
        `, [studentId]);

        res.json({ success: true, marks });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to load academic marks." });
    }
});

// ==========================================
// J. TIMETABLE
// ==========================================
router.get("/timetable", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);

        const [timetable] = await db.execute(`
            SELECT 
                t.*,
                sub.name as subject_name, sub.code as subject_code,
                u.name as faculty_name
            FROM student_subjects ss
            JOIN timetable t ON ss.subject_id = t.subject_id
            JOIN subjects sub ON t.subject_id = sub.id
            LEFT JOIN faculty f ON t.faculty_id = f.id
            LEFT JOIN users u ON f.user_id = u.id
            WHERE ss.student_id = ?
            ORDER BY FIELD(t.day_of_week, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'), t.start_time ASC
        `, [studentId]);

        res.json({ success: true, timetable });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to load timetable." });
    }
});

// ==========================================
// K. ATTENDANCE CORRECTION REQUESTS
// ==========================================
router.get("/correction-requests", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);

        const [requests] = await db.execute(`
            SELECT 
                cr.*,
                sub.name as subject_name, sub.code as subject_code,
                u.name as reviewed_by_name
            FROM attendance_correction_requests cr
            JOIN subjects sub ON cr.subject_id = sub.id
            LEFT JOIN faculty f ON cr.reviewed_by = f.id
            LEFT JOIN users u ON f.user_id = u.id
            WHERE cr.student_id = ?
            ORDER BY cr.created_at DESC
        `, [studentId]);

        res.json({ success: true, requests });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to fetch correction requests." });
    }
});

router.post("/correction-requests", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);
        const { subject_id, attendance_date, requested_status = 'P', reason } = req.body;

        if (!subject_id || !attendance_date || !reason) {
            return res.status(400).json({ success: false, message: "Subject, attendance date, and reason are required." });
        }

        const [result] = await db.execute(`
            INSERT INTO attendance_correction_requests (student_id, subject_id, attendance_date, requested_status, reason, status)
            VALUES (?, ?, ?, ?, ?, 'pending')
        `, [studentId, subject_id, attendance_date, requested_status, reason.trim()]);

        // Notify faculty assigned to this subject
        const [facList] = await db.execute(
            "SELECT f.user_id FROM faculty_subjects fs JOIN faculty f ON fs.faculty_id = f.id WHERE fs.subject_id = ?",
            [subject_id]
        );
        for (const fac of facList) {
            await db.execute(`
                INSERT INTO notifications (user_id, title, message, type, link)
                VALUES (?, ?, ?, 'correction', '/faculty-dashboard.html#corrections')
            `, [fac.user_id, "New Attendance Correction Request", `Student submitted correction request for ${attendance_date}`]);
        }

        res.status(201).json({
            success: true,
            message: "Correction request submitted successfully! Your faculty will review it.",
            requestId: result.insertId
        });
    } catch (error) {
        console.error("Submit correction error:", error);
        res.status(500).json({ success: false, message: "Failed to submit correction request." });
    }
});

// ==========================================
// L. PERSONAL STUDY PLANNER
// ==========================================
router.get("/study-planner", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);

        const [tasks] = await db.execute(
            "SELECT * FROM study_planner WHERE student_id = ? ORDER BY deadline ASC, created_at DESC",
            [studentId]
        );

        res.json({ success: true, tasks });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to load study planner." });
    }
});

router.post("/study-planner", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);
        const { task_title, description, deadline } = req.body;

        if (!task_title) {
            return res.status(400).json({ success: false, message: "Task title is required." });
        }

        const [result] = await db.execute(
            "INSERT INTO study_planner (student_id, task_title, description, deadline, is_completed) VALUES (?, ?, ?, ?, 0)",
            [studentId, task_title.trim(), description || "", deadline || null]
        );

        res.status(201).json({ success: true, message: "Task added to planner!", taskId: result.insertId });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to create planner task." });
    }
});

router.patch("/study-planner/:id/toggle", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);
        const { is_completed } = req.body;

        await db.execute(
            "UPDATE study_planner SET is_completed = ? WHERE id = ? AND student_id = ?",
            [is_completed ? 1 : 0, req.params.id, studentId]
        );

        res.json({ success: true, message: "Task status updated." });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to update task." });
    }
});

router.delete("/study-planner/:id", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);
        await db.execute("DELETE FROM study_planner WHERE id = ? AND student_id = ?", [req.params.id, studentId]);
        res.json({ success: true, message: "Task deleted." });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to delete task." });
    }
});

// ==========================================
// M. YOUR ASSIGNED MENTOR DETAILS
// ==========================================
router.get("/mentor", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);
        if (!studentId) {
            return res.status(404).json({ success: false, message: "Student profile not found." });
        }

        const [rows] = await db.execute(`
            SELECT 
                f.id as faculty_id,
                f.faculty_id_code,
                u.name as mentor_name,
                u.email as mentor_email,
                COALESCE(f.phone, u.phone) as mentor_phone,
                f.designation,
                f.qualification,
                f.joining_date,
                d.name as department_name,
                d.code as department_code,
                ma.assigned_at,
                ma.notes
            FROM mentor_assignments ma
            JOIN faculty f ON ma.faculty_id = f.id
            JOIN users u ON f.user_id = u.id
            LEFT JOIN departments d ON f.department_id = d.id
            WHERE ma.student_id = ? AND u.is_active = 1
            LIMIT 1
        `, [studentId]);

        if (rows.length === 0) {
            return res.json({ success: true, mentor: null });
        }

        const mentor = rows[0];

        // Fetch subjects taught by this mentor
        const [subjects] = await db.execute(`
            SELECT DISTINCT sub.code, sub.name, sub.type
            FROM faculty_subjects fs
            JOIN subjects sub ON fs.subject_id = sub.id
            WHERE fs.faculty_id = ?
            ORDER BY sub.code ASC
        `, [mentor.faculty_id]);

        mentor.subjects = subjects;

        res.json({ success: true, mentor });
    } catch (error) {
        console.error("Fetch assigned mentor error:", error);
        res.status(500).json({ success: false, message: "Failed to fetch assigned mentor details." });
    }
});

module.exports = router;
