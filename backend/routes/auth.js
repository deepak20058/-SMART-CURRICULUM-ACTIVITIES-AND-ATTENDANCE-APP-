const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const db = require("../db");
const { authenticate, JWT_SECRET } = require("../middleware/auth");

const router = express.Router();

// Helper to log user activity
async function logActivity(userId, action, details, ip) {
    try {
        await db.execute(
            "INSERT INTO activity_logs (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)",
            [userId || null, action, details || "", ip || "127.0.0.1"]
        );
    } catch (err) {
        console.error("Failed to log activity:", err.message);
    }
}

/**
 * 1. REAL USER LOGIN
 * Authenticates using email and password against MySQL database.
 * The user's database role determines their dashboard and permissions.
 * No fake role dropdown needed.
 */
router.post("/login", async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Please enter both email and password."
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        // 1. Fetch user by email
        const [users] = await db.execute(
            "SELECT id, name, email, password, role, is_active, phone, profile_pic FROM users WHERE email = ?",
            [normalizedEmail]
        );

        if (users.length === 0) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        const user = users[0];

        // 2. Check if user is active
        if (!user.is_active) {
            return res.status(403).json({
                success: false,
                message: "Your account is deactivated. Please contact the administrator."
            });
        }

        // 3. Verify password
        const passwordMatch = await bcrypt.compare(password, user.password);
        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        // 4. Fetch role-specific profile data
        let profileDetails = {};
        let profileId = null;
        let departmentId = null;

        if (user.role === "student") {
            const [studRows] = await db.execute(`
                SELECT s.id as student_id, s.register_number, s.academic_year, s.department_id, s.semester_id, s.section_id,
                       d.name as department_name, d.code as department_code,
                       sem.name as semester_name, sec.name as section_name
                FROM students s
                LEFT JOIN departments d ON s.department_id = d.id
                LEFT JOIN semesters sem ON s.semester_id = sem.id
                LEFT JOIN sections sec ON s.section_id = sec.id
                WHERE s.user_id = ?
            `, [user.id]);

            if (studRows.length > 0) {
                profileDetails = studRows[0];
                profileId = studRows[0].student_id;
                departmentId = studRows[0].department_id;
            }
        } else if (user.role === "faculty") {
            const [facRows] = await db.execute(`
                SELECT f.id as faculty_id, f.faculty_id_code, f.designation, f.qualification, f.department_id,
                       d.name as department_name, d.code as department_code
                FROM faculty f
                LEFT JOIN departments d ON f.department_id = d.id
                WHERE f.user_id = ?
            `, [user.id]);

            if (facRows.length > 0) {
                profileDetails = facRows[0];
                profileId = facRows[0].faculty_id;
                departmentId = facRows[0].department_id;
            }
        }

        // 5. Generate secure JWT Token
        const tokenPayload = {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            profileId,
            departmentId
        };

        const token = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: "24h" });

        // 6. Synchronize express-session if active
        if (req.session) {
            req.session.user = {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role,
                profileId,
                departmentId
            };
        }

        // 7. Determine destination dashboard URL
        let redirectUrl = "/dashboard.html";
        if (user.role === "admin") redirectUrl = "/admin-dashboard.html";
        else if (user.role === "faculty") redirectUrl = "/faculty-dashboard.html";
        else if (user.role === "student") redirectUrl = "/student-dashboard.html";

        // 8. Log activity
        const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
        await logActivity(user.id, "USER_LOGIN", `User logged in as ${user.role}`, ip);

        res.json({
            success: true,
            message: "Login successful!",
            token,
            redirectUrl,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role,
                phone: user.phone,
                profilePic: user.profile_pic,
                profileId,
                profileDetails
            }
        });

    } catch (error) {
        console.error("Login Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal server error during login."
        });
    }
});

/**
 * 2. GET CURRENT LOGGED-IN USER PROFILE
 */
router.get("/me", authenticate, async (req, res) => {
    try {
        const userId = req.user.id;

        const [users] = await db.execute(
            "SELECT id, name, email, role, phone, profile_pic, is_active, created_at FROM users WHERE id = ?",
            [userId]
        );

        if (users.length === 0) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        const user = users[0];
        let profileDetails = {};

        if (user.role === "student") {
            const [studRows] = await db.execute(`
                SELECT s.id as student_id, s.register_number, s.academic_year, s.department_id, s.semester_id, s.section_id,
                       s.dob, s.address,
                       d.name as department_name, d.code as department_code,
                       sem.name as semester_name, sem.number as semester_number,
                       sec.name as section_name
                FROM students s
                LEFT JOIN departments d ON s.department_id = d.id
                LEFT JOIN semesters sem ON s.semester_id = sem.id
                LEFT JOIN sections sec ON s.section_id = sec.id
                WHERE s.user_id = ?
            `, [user.id]);
            if (studRows.length > 0) profileDetails = studRows[0];
        } else if (user.role === "faculty") {
            const [facRows] = await db.execute(`
                SELECT f.id as faculty_id, f.faculty_id_code, f.designation, f.qualification, f.department_id,
                       f.joining_date,
                       d.name as department_name, d.code as department_code
                FROM faculty f
                LEFT JOIN departments d ON f.department_id = d.id
                WHERE f.user_id = ?
            `, [user.id]);
            if (facRows.length > 0) profileDetails = facRows[0];
        }

        res.json({
            success: true,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role,
                phone: user.phone,
                profilePic: user.profile_pic,
                createdAt: user.created_at,
                profileDetails
            }
        });

    } catch (error) {
        console.error("Get user error:", error);
        res.status(500).json({ success: false, message: "Failed to retrieve user profile." });
    }
});

/**
 * 3. CHANGE PASSWORD
 */
router.post("/change-password", authenticate, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({
                success: false,
                message: "Current password and new password are required."
            });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({
                success: false,
                message: "New password must be at least 6 characters long."
            });
        }

        const [rows] = await db.execute("SELECT password FROM users WHERE id = ?", [req.user.id]);
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "User not found." });
        }

        const match = await bcrypt.compare(currentPassword, rows[0].password);
        if (!match) {
            return res.status(400).json({
                success: false,
                message: "Current password does not match."
            });
        }

        const hashed = await bcrypt.hash(newPassword, 12);
        await db.execute("UPDATE users SET password = ? WHERE id = ?", [hashed, req.user.id]);

        await logActivity(req.user.id, "PASSWORD_CHANGE", "User updated their password", req.ip);

        res.json({
            success: true,
            message: "Password updated successfully!"
        });

    } catch (error) {
        console.error("Change password error:", error);
        res.status(500).json({ success: false, message: "Failed to change password." });
    }
});

/**
 * 4. LOGOUT
 */
router.post("/logout", (req, res) => {
    if (req.session) {
        req.session.destroy(() => {});
    }
    res.clearCookie("smartedu.sid");
    res.json({
        success: true,
        message: "Logged out successfully."
    });
});

module.exports = router;
