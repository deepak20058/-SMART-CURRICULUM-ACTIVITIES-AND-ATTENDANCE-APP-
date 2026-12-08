const express = require("express");
const path = require("path");
const session = require("express-session");
const MySQLStore = require("express-mysql-session")(session);
require("dotenv").config({ path: path.join(__dirname, ".env") });

const db = require("./db");
const authRoutes = require("./routes/auth");
const adminRoutes = require("./routes/admin");
const facultyRoutes = require("./routes/faculty");
const studentRoutes = require("./routes/student");
const notificationsRoutes = require("./routes/notifications");
const reportsRoutes = require("./routes/reports");
const aiRoutes = require("./routes/ai");

const app = express();

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded files securely
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// MySQL session store
const sessionStore = new MySQLStore({
    host: process.env.DB_HOST || "localhost",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "smartedu",
    createDatabaseTable: true
});

// Session configuration
app.use(session({
    name: "smartedu.sid",
    secret: process.env.SESSION_SECRET || "smartedu_default_secret_key_college_2026",
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: false, // Set to true in production HTTPS
        sameSite: "lax",
        maxAge: 1000 * 60 * 60 * 24 // 24 hours
    }
}));

// Route Protection Middleware for HTML pages
function checkAuth(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.redirect("/");
    }
    next();
}

function checkAdmin(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.redirect("/");
    }
    if (req.session.user.role !== "admin") {
        return res.redirect("/dashboard.html");
    }
    next();
}

function checkFaculty(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.redirect("/");
    }
    if (req.session.user.role !== "faculty" && req.session.user.role !== "admin") {
        return res.redirect("/dashboard.html");
    }
    next();
}

function checkStudent(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.redirect("/");
    }
    if (req.session.user.role !== "student" && req.session.user.role !== "admin") {
        return res.redirect("/dashboard.html");
    }
    next();
}

// 1. Root / Login page
app.get("/", (req, res) => {
    if (req.session && req.session.user) {
        return res.redirect("/dashboard.html");
    }
    res.sendFile(path.join(__dirname, "../frontend/login.html"));
});

// 2. Generic Dashboard Dispatcher
app.get("/dashboard.html", checkAuth, (req, res) => {
    const role = req.session.user.role;
    if (role === "admin") return res.redirect("/admin-dashboard.html");
    if (role === "faculty") return res.redirect("/faculty-dashboard.html");
    if (role === "student") return res.redirect("/student-dashboard.html");
    return res.redirect("/");
});

// 3. Role-Protected Dashboard Pages
app.get("/admin-dashboard.html", checkAdmin, (req, res) => {
    res.sendFile(path.join(__dirname, "../frontend/admin-dashboard.html"));
});

app.get("/faculty-dashboard.html", checkFaculty, (req, res) => {
    res.sendFile(path.join(__dirname, "../frontend/faculty-dashboard.html"));
});

app.get("/student-dashboard.html", checkStudent, (req, res) => {
    res.sendFile(path.join(__dirname, "../frontend/student-dashboard.html"));
});

app.get("/admin-users.html", checkAdmin, (req, res) => {
    res.sendFile(path.join(__dirname, "../frontend/admin-users.html"));
});

// 4. REST API Routes (disable browser caching for dynamic API data)
app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.set("Pragma", "no-cache");
    next();
});
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/faculty", facultyRoutes);
app.use("/api/student", studentRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/ai", aiRoutes);

// 5. Database health check
app.get("/api/health", async (req, res) => {
    try {
        await db.query("SELECT 1");
        res.json({
            success: true,
            message: "SmartEdu 2.0 backend and MySQL database connected!",
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error("Database health check error:", error);
        res.status(500).json({
            success: false,
            message: "Database connection failed",
            error: error.message
        });
    }
});

// 6. Serve remaining static frontend assets (css, js, images)
app.use(express.static(path.join(__dirname, "../frontend")));

// 7. Unknown API Route 404 handler
app.use("/api", (req, res) => {
    res.status(404).json({
        success: false,
        message: "API endpoint not found."
    });
});

// 8. Global Error Handler
app.use((err, req, res, next) => {
    console.error("Server Error:", err);
    res.status(500).json({
        success: false,
        message: err.message || "An unexpected internal server error occurred."
    });
});

// Start Server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`\n======================================================`);
    console.log(`🚀 SmartEdu Server running on http://localhost:${PORT}`);
    console.log(`======================================================\n`);
});
