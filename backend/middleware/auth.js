const jwt = require("jsonwebtoken");
const db = require("../db");

const JWT_SECRET = process.env.JWT_SECRET || "smartedu_fallback_jwt_secret_college_management_2026";

/**
 * Middleware to authenticate requests via JWT Bearer Token or Session
 */
async function authenticate(req, res, next) {
    try {
        let token = null;

        // 1. Check Authorization Header (Bearer token)
        const authHeader = req.headers["authorization"] || req.headers["Authorization"];
        if (authHeader && authHeader.startsWith("Bearer ")) {
            token = authHeader.split(" ")[1];
        }

        // 2. Fallback to session user if available
        if (!token && req.session && req.session.user) {
            req.user = req.session.user;
            return next();
        }

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Authentication required. Please log in."
            });
        }

        // Verify JWT
        const decoded = jwt.verify(token, JWT_SECRET);

        // Verify user still exists and is active
        const [users] = await db.execute(
            "SELECT id, name, email, role, is_active FROM users WHERE id = ?",
            [decoded.id]
        );

        if (users.length === 0 || !users[0].is_active) {
            return res.status(401).json({
                success: false,
                message: "User session invalid or account deactivated."
            });
        }

        // Attach full user details to request
        req.user = {
            id: users[0].id,
            name: users[0].name,
            email: users[0].email,
            role: users[0].role,
            profileId: decoded.profileId || null,
            departmentId: decoded.departmentId || null
        };

        // If profile details missing, populate them based on role
        if (!req.user.profileId) {
            if (req.user.role === "student") {
                const [stud] = await db.execute("SELECT id, department_id, semester_id, section_id FROM students WHERE user_id = ?", [req.user.id]);
                if (stud.length > 0) {
                    req.user.profileId = stud[0].id;
                    req.user.departmentId = stud[0].department_id;
                    req.user.semesterId = stud[0].semester_id;
                    req.user.sectionId = stud[0].section_id;
                }
            } else if (req.user.role === "faculty") {
                const [fac] = await db.execute("SELECT id, department_id FROM faculty WHERE user_id = ?", [req.user.id]);
                if (fac.length > 0) {
                    req.user.profileId = fac[0].id;
                    req.user.departmentId = fac[0].department_id;
                }
            }
        }

        // Sync with session if session exists
        if (req.session) {
            req.session.user = req.user;
        }

        next();
    } catch (error) {
        if (error.name === "TokenExpiredError") {
            return res.status(401).json({
                success: false,
                message: "Session token expired. Please log in again."
            });
        }
        return res.status(401).json({
            success: false,
            message: "Invalid authentication token."
        });
    }
}

/**
 * Role-based authorization middleware
 * @param  {...string} roles - e.g. 'admin', 'faculty', 'student'
 */
function authorize(...roles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: "Authentication required."
            });
        }

        if (!roles.includes(req.user.role)) {
            // Log unauthorized access attempt
            console.warn(`[AUTH] Unauthorized access blocked: User ${req.user.id} (${req.user.role}) attempted to access resource requiring [${roles.join(", ")}]`);
            return res.status(403).json({
                success: false,
                message: `Access denied. Requires ${roles.join(" or ")} privileges.`
            });
        }

        next();
    };
}

module.exports = {
    authenticate,
    authorize,
    JWT_SECRET
};
