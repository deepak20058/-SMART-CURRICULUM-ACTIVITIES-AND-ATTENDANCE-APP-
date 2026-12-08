# SMARTEDU – SMART COLLEGE MANAGEMENT SYSTEM

**Department of Computer Science and Engineering (Dept. of CSE)**  
**Academic Year: 2026 – 2027**

---

## CHAPTER 1: INTRODUCTION

In today’s academic institutions, managing student records, daily attendance, internal assessments, curriculum progress, and faculty-student mentorship manually has become increasingly complex and time-consuming. Traditional paper-based registers and disconnected spreadsheets are prone to human errors, data duplication, delayed attendance shortage tracking, and poor communication among administrators, faculty members, and students. As college enrollments grow across multiple departments and semesters, there is a strong need for an integrated, automated, and centralized digital college management system.

Conventional attendance and academic tracking tools often operate in isolation, lacking real-time analytics, role-based access control, and proactive warning mechanisms for students falling below mandatory attendance criteria. Students frequently remain unaware of their exact exam eligibility status or how many consecutive classes they must attend to recover from an attendance shortage. Similarly, faculty mentors lack a unified portal to monitor their assigned mentees’ academic marks, attendance trends, and parent contact details in one place.

The proposed **SmartEdu – Smart College Management System** overcomes these limitations by uniting institutional administration, faculty workflows, mentorship monitoring, and student academic tracking into a single full-stack web application backed by Node.js, Express.js, and a relational MySQL database. The system enforces strict database-driven authentication using bcrypt password hashing and JSON Web Tokens (JWT), automatically routing Admin, Faculty, and Student users to their dedicated role-specific dashboards without relying on manual role selection.

For administrators, SmartEdu provides institution-wide analytics, student and faculty account management, bulk Excel student import, department and subject configuration, mentor-to-student assignment, academic calendar scheduling, downloadable PDF/Excel reports, and a live adjustable minimum attendance eligibility threshold. Any change to the institutional eligibility percentage immediately updates shortage calculations across the Admin Attendance Monitor, Faculty Mentees view, and Student Dashboard.

For faculty members, SmartEdu streamlines daily `P / L / A` attendance marking with duplicate-prevention constraints, assignment publishing and grading, study material uploads, curriculum unit/topic tracking, internal marks entry, attendance correction reviews, and a **My Mentees** dossier displaying assigned students’ profiles, parent details, attendance breakdowns, and marks. For students, the platform offers subject-wise attendance filtering, an automatic **Smart Attendance Predictor**, an on-dashboard **Ineligibility Shortage Warning**, daily 5-subject timetables, assignment submissions, a personal study planner, and a **Your Mentor** view.

Through the integration of responsive web design, RESTful APIs, relational MySQL persistence, and automated report generation, SmartEdu delivers a scalable, secure, and user-friendly college management solution suitable for real-world academic environments and institutional demonstrations.

---

## CHAPTER 2: SOFTWARE REQUIREMENTS

To implement the proposed SmartEdu – Smart College Management System, several software tools, libraries, and database technologies are used to ensure secure authentication, accurate attendance calculations, and responsive performance. The following software components are used in the project:

### 1. HTML5
HTML5 (HyperText Markup Language) is used to structure the web interfaces of the login portal and the three independent role-based dashboards (Admin, Faculty, and Student). It provides semantic layout sections for tables, forms, modals, navigation sidebars, and reporting views.

### 2. CSS3
CSS3 (Cascading Style Sheets) is used to style the application using a unified professional design system (`style.css`) featuring a navy-blue and slate color palette, collapsible sidebar layouts, rounded stat cards, status badges, and responsive media queries for desktop, laptop, tablet, and mobile screens.

### 3. JavaScript (ES6+)
Client-side JavaScript manages dynamic DOM updates, asynchronous REST API communication via a centralized `SmartEdu.api()` wrapper (`api.js`), role-specific dashboard controllers (`admin.js`, `faculty.js`, `student.js`), input validation, and interactive filtering without full page reloads.

### 4. Bootstrap 5 & Font Awesome
Bootstrap 5 provides the responsive grid system, modal dialogs, tab navigation, alerts, and form components, while Font Awesome 6 supplies consistent icons across navigation menus, action buttons, and status indicators.

### 5. Chart.js
Chart.js is used to render interactive, data-driven visualizations on the Admin Dashboard, including monthly attendance trend bar charts and department-wise student distribution doughnut charts populated directly from MySQL records.

### 6. Node.js
Node.js serves as the backend JavaScript runtime environment executing server-side business logic, database queries, authentication middleware, file upload processing, and report streaming efficiently.

### 7. Express.js
Express.js is the web application framework used to build modular REST API routes (`routes/auth.js`, `routes/admin.js`, `routes/faculty.js`, `routes/student.js`, `routes/notifications.js`, `routes/reports.js`), serve protected dashboard HTML pages, and enforce global error handling and cache-control headers.

### 8. MySQL (`mysql2/promise`)
MySQL serves as the relational database management system storing all persistent data across 26 relational tables—including `users`, `departments`, `semesters`, `sections`, `students`, `faculty`, `subjects`, `faculty_subjects`, `student_subjects`, `attendance`, `assignments`, `assignment_submissions`, `study_materials`, `curriculum`, `curriculum_topics`, `internal_marks`, `timetable`, `mentor_assignments`, `notifications`, `academic_calendar`, `announcements`, `activity_logs`, `study_planner`, and `system_settings`.

### 9. JWT & bcrypt
JSON Web Tokens (`jsonwebtoken`) and `bcrypt` password hashing ensure secure authentication and role-based authorization (`middleware/auth.js`). Passwords are salted and hashed before storage, and protected API endpoints validate signed Bearer tokens and session state on every request.

### 10. Multer, ExcelJS & PDFKit
Multer handles multipart file uploads for assignment documents, student submissions, study materials, and bulk Excel student imports. ExcelJS parses uploaded `.xlsx` student rosters and exports formatted Excel spreadsheets, while PDFKit generates downloadable official PDF attendance reports.

These software tools work together to create a reliable, secure, and full-featured Smart College Management System capable of managing end-to-end academic workflows, attendance monitoring, mentorship, and automated report generation.

---

## CHAPTER 3: IMPLEMENTATION

### System & UI Architecture Diagram

```mermaid
flowchart TD
    A["Login Portal (Email & Password)"] --> B["Auth Controller (/api/auth/login)<br/>bcrypt + JWT + MySQL Role Lookup"]
    B --> C["Admin Dashboard<br/>(/admin-dashboard.html)"]
    B --> D["Faculty Dashboard<br/>(/faculty-dashboard.html)"]
    B --> E["Student Dashboard<br/>(/student-dashboard.html)"]

    C --> C1["Student & Faculty CRUD + Bulk Excel Import"]
    C --> C2["Departments, Subjects & Academic Calendar"]
    C --> C3["Attendance Monitor + Dynamic Eligibility (%)"]
    C --> C4["Assign Students to Faculty Mentors"]
    C --> C5["PDF / Excel Reports & Activity Logs"]

    D --> D1["Assigned Subjects & Class Roster"]
    D --> D2["Take Attendance (P / L / A) & History"]
    D --> D3["Assignments, Materials & Internal Marks"]
    D --> D4["Review Correction Requests"]
    D --> D5["My Mentees (Student, Parents, Attendance, Marks)"]

    E --> E1["Overview + Ineligibility Warning (< Threshold)"]
    E --> E2["Attendance Breakdown (Click Subject Filter)"]
    E --> E3["Smart Attendance Predictor"]
    E --> E4["Daily 5-Subject Timetable & Study Planner"]
    E --> E5["Your Mentor Details & Assignment Submissions"]

    C1 & C3 & C4 & D2 & D5 & E1 & E3 --> DB[("MySQL Relational Database (smartedu)")]
```

### SOURCE CODE (sample)

```javascript
const { getAttendanceThreshold } = require("../utils/settings");

// Student Dashboard Overview & Eligibility Calculation
router.get("/dashboard-stats", async (req, res) => {
    try {
        const studentId = req.user.profileId || await getStudentProfileId(req.user.id);
        if (!studentId) {
            return res.status(404).json({ success: false, message: "Student profile not linked." });
        }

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

        res.json({
            success: true,
            stats: {
                overallAttendance,
                totalConducted,
                totalAttended,
                eligibilityThreshold: threshold,
                isEligible,
                classesNeeded
            }
        });
    } catch (error) {
        console.error("Student dashboard stats error:", error);
        res.status(500).json({ success: false, message: "Failed to load student dashboard stats." });
    }
});
```

```javascript
// Admin Dynamic Attendance Eligibility Criteria Update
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
        res.status(500).json({ success: false, message: "Failed to update eligibility percentage." });
    }
});
```

*Note:* The above code belongs to the backend route files `routes/student.js` and `routes/admin.js`.

---

## CHAPTER 4: RESULT

The implemented **SmartEdu** system was tested across all three roles—**Admin**, **Faculty**, and **Student**—with 80 active students (20 across each of the 4 departments: CSE, ECE, MECH, CIVIL), 20 faculty members (5 per department), 20 subjects, daily 5-subject timetables (Monday–Saturday), mentor assignments (4 mentees per faculty), internal marks, and attendance records. All 45 automated API and authorization tests in `backend/test_suite.js` passed with zero failures.

*(Insert captured application screenshots for the figures below when compiling the final printed PDF/DOCX submission:)*

- **Fig. 4.1 Role-Based Login Portal** — Displays email/password authentication without a fake role dropdown, automatically redirecting users based on their MySQL role.
- **Fig. 4.2 Admin Dashboard Overview & Analytics** — Displays total students (80), total faculty (20), departments (4), subjects (20), institution-wide attendance percentage, shortage counts, monthly attendance chart, and department distribution chart.
- **Fig. 4.3 Admin Attendance Monitor & Dynamic Eligibility Control** — Displays the `-5%`, `-`, `+`, `+5%` and **Apply Eligibility** threshold controls alongside live Eligible/Ineligible student summary counts and PDF/Excel report exports.
- **Fig. 4.4 Admin Mentor Assignments & Faculty My Mentees Dossier** — Displays Admin assigning students to faculty mentors and a Faculty mentor inspecting a mentee’s student details, parent details, attendance breakdown, and internal marks.
- **Fig. 4.5 Student Dashboard (Ineligible Shortage Alert & Clickable Subject Filter)** — Displays the red ineligibility warning (`attended X out of Y classes; attend next N consecutive classes`) for students below the threshold, while staying hidden for eligible students (`75%–100%`), plus clickable subject cards filtering daily attendance logs.
- **Fig. 4.6 Student Weekly Timetable (5 Daily Subjects) & Your Mentor View** — Displays the 5-subject Monday–Saturday class schedule and assigned faculty mentor contact card.

---

## CHAPTER 5: CONCLUSION AND FUTURE SCOPE

The **SmartEdu – Smart College Management System** provides a complete, secure, and practical digital platform for managing academic operations in a college environment. By replacing manual attendance sheets and fragmented records with a centralized Node.js, Express.js, and MySQL architecture, the system improves accuracy, enforces strict role-based security, and gives administrators, faculty, and students real-time visibility into academic progress.

Features such as adjustable institutional attendance eligibility criteria, automatic student shortage warnings with exact consecutive class recovery counts, clickable subject-wise attendance logs, structured mentor-mentee dossiers (covering student details, parent contacts, attendance, and internal marks), daily 5-subject timetables, and one-click PDF/Excel report exports make SmartEdu well-suited for real-world institutional use and academic project demonstrations.

SmartEdu can be further enhanced in future iterations with the following improvements:

1. **Automated Parent Email & SMS Alerts**  
   Integrate SMTP email or SMS gateways to automatically notify parents/guardians when a student’s attendance falls below the configured eligibility threshold.
2. **Native Mobile Application (Android / iOS)**  
   Develop a companion mobile app using the existing REST APIs so students and faculty can receive push notifications, mark attendance, and check schedules on the go.
3. **Biometric / RFID Classroom Integration**  
   Connect hardware RFID or biometric scanners to the Express.js attendance API to automate classroom attendance capture while retaining faculty review controls.
4. **Cloud Deployment & Automated Backups**  
   Deploy the application and MySQL database to cloud infrastructure with scheduled automated backups, HTTPS termination, and horizontal scaling.
5. **Semester Transcript & CGPA Calculator**  
   Extend internal marks tracking with end-semester university grade entries, SGPA/CGPA calculations, and downloadable consolidated mark sheets in PDF format.
6. **Departmental Timetable Conflict Detector**  
   Add automated clash detection in the Admin timetable builder to prevent overlapping faculty or classroom assignments across sections.

---

## REFERENCES

**Official Documentation & Frameworks:**
- Node.js Documentation: https://nodejs.org/docs/latest/api/
- Express.js Web Framework Guide: https://expressjs.com/
- MySQL 8.0 Reference Manual: https://dev.mysql.com/doc/refman/8.0/en/
- Bootstrap 5 Documentation: https://getbootstrap.com/docs/5.3/getting-started/introduction/
- Chart.js Documentation: https://www.chartjs.org/docs/latest/

**Security & Backend Libraries:**
- JSON Web Tokens (jsonwebtoken): https://github.com/auth0/node-jsonwebtoken
- bcrypt for Node.js: https://github.com/kelektiv/node.bcrypt.js
- Multer File Upload Middleware: https://github.com/expressjs/multer
- ExcelJS Workbook Generator: https://github.com/exceljs/exceljs
- PDFKit PDF Generation Library: https://pdfkit.org/
