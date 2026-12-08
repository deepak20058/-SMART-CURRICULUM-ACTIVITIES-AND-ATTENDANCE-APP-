const http = require("http");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const PORT = Number(process.env.TEST_PORT) || 3099;
process.env.PORT = String(PORT);
let serverProcess = null;

// Helper to make HTTP requests
function request(method, pathUrl, headers = {}, body = null) {
    return new Promise((resolve, reject) => {
        const options = {
            hostname: "localhost",
            port: PORT,
            path: pathUrl,
            method,
            headers: {
                "Content-Type": "application/json",
                ...headers
            }
        };

        const req = http.request(options, (res) => {
            let data = "";
            res.on("data", chunk => data += chunk);
            res.on("end", () => {
                let json = null;
                try {
                    json = JSON.parse(data);
                } catch (e) {
                    json = data;
                }
                resolve({ status: res.statusCode, headers: res.headers, data: json });
            });
        });

        req.on("error", reject);
        if (body) {
            req.write(typeof body === "string" ? body : JSON.stringify(body));
        }
        req.end();
    });
}

async function runTests() {
    console.log("==================================================");
    console.log("🚀 Starting SmartEdu Comprehensive Test Suite");
    console.log("==================================================\n");

    let passed = 0;
    let failed = 0;

    function assert(condition, testName, details = "") {
        if (condition) {
            console.log(`  ✓ PASS: ${testName}`);
            passed++;
        } else {
            console.error(`  ✗ FAIL: ${testName} ${details ? '(' + details + ')' : ''}`);
            failed++;
        }
    }

    try {
        // 1. Health check
        console.log("--- 1. Backend & Database Connectivity ---");
        const health = await request("GET", "/api/health");
        assert(health.status === 200 && health.data.success, "Health check endpoint returns 200 OK and DB connected");

        // 2. Authentication: Admin Login
        console.log("\n--- 2. Role-Based Real Authentication ---");
        const adminLogin = await request("POST", "/api/auth/login", {}, { email: "deepak@gmail.com", password: "admin123" });
        assert(adminLogin.status === 200 && adminLogin.data.success, "Admin login with real credentials");
        assert(adminLogin.data.user.role === "admin", "Admin role resolved from database");
        assert(!!adminLogin.data.token, "JWT token generated for Admin");
        const adminToken = adminLogin.data.token;

        // 3. Authentication: Faculty Login
        const facLogin = await request("POST", "/api/auth/login", {}, { email: "ravi@gmail.com", password: "ravi123" });
        assert(facLogin.status === 200 && facLogin.data.success, "Faculty login with real credentials");
        assert(facLogin.data.user.role === "faculty", "Faculty role resolved from database");
        assert(!!facLogin.data.token, "JWT token generated for Faculty");
        const facToken = facLogin.data.token;

        // 4. Authentication: Student Login
        const studLogin = await request("POST", "/api/auth/login", {}, { email: "suman@gmail.com", password: "suman123" });
        assert(studLogin.status === 200 && studLogin.data.success, "Student login with real credentials");
        assert(studLogin.data.user.role === "student", "Student role resolved from database");
        assert(!!studLogin.data.token, "JWT token generated for Student");
        const studToken = studLogin.data.token;

        // 5. Security & Authorization Checks
        console.log("\n--- 3. Role Authorization & Access Control ---");
        // Student attempting to access Admin endpoint
        const studAdminBlocked = await request("GET", "/api/admin/dashboard-stats", { "Authorization": `Bearer ${studToken}` });
        assert(studAdminBlocked.status === 403, "Student blocked from admin dashboard (403 Forbidden)");

        // Student attempting to access Faculty endpoint
        const studFacBlocked = await request("GET", "/api/faculty/dashboard-stats", { "Authorization": `Bearer ${studToken}` });
        assert(studFacBlocked.status === 403, "Student blocked from faculty endpoint (403 Forbidden)");

        // Faculty attempting to access Admin endpoint
        const facAdminBlocked = await request("GET", "/api/admin/students", { "Authorization": `Bearer ${facToken}` });
        assert(facAdminBlocked.status === 403, "Faculty blocked from admin student management (403 Forbidden)");

        // 6. Admin API Operations
        console.log("\n--- 4. Admin API Module Operations ---");
        const adminStats = await request("GET", "/api/admin/dashboard-stats", { "Authorization": `Bearer ${adminToken}` });
        assert(adminStats.status === 200 && adminStats.data.stats.totalStudents >= 1, "Admin dashboard stats retrieved from MySQL");

        const deptList = await request("GET", "/api/admin/departments", { "Authorization": `Bearer ${adminToken}` });
        assert(deptList.status === 200 && deptList.data.departments.length >= 1, "Departments listed from MySQL");

        const subjList = await request("GET", "/api/admin/subjects", { "Authorization": `Bearer ${adminToken}` });
        assert(subjList.status === 200 && subjList.data.subjects.length >= 1, "Subjects listed from MySQL");

        const attOverview = await request("GET", "/api/admin/attendance/overview", { "Authorization": `Bearer ${adminToken}` });
        assert(attOverview.status === 200 && Array.isArray(attOverview.data.records) && typeof attOverview.data.eligibilityThreshold === "number", "Admin attendance monitoring retrieved with live eligibility threshold");

        // Admin increases & decreases attendance eligibility threshold
        const incElig = await request("PUT", "/api/admin/settings/attendance-eligibility", { "Authorization": `Bearer ${adminToken}` }, { threshold: 80 });
        assert(incElig.status === 200 && incElig.data.threshold === 80, "Admin increases attendance eligibility to 80%");

        const decElig = await request("PUT", "/api/admin/settings/attendance-eligibility", { "Authorization": `Bearer ${adminToken}` }, { threshold: 55 });
        assert(decElig.status === 200 && decElig.data.threshold === 55, "Admin decreases attendance eligibility to 55%");

        const lowStudAt55 = await request("GET", "/api/student/dashboard-stats", { "Authorization": `Bearer ${(await request("POST", "/api/auth/login", {}, { email: "cse.student4@college.edu", password: "student123" })).data.token}` });
        assert(lowStudAt55.status === 200 && lowStudAt55.data.stats.isEligible === true && lowStudAt55.data.stats.eligibilityThreshold === 55, "Student eligibility updates dynamically when threshold lowered to 55%");

        // Restore back to 75%
        await request("PUT", "/api/admin/settings/attendance-eligibility", { "Authorization": `Bearer ${adminToken}` }, { threshold: 75 });

        const calList = await request("GET", "/api/admin/calendar", { "Authorization": `Bearer ${adminToken}` });
        assert(calList.status === 200 && calList.data.events.length >= 1, "Academic calendar retrieved");

        // 7. Faculty API Operations
        console.log("\n--- 5. Faculty API Module Operations ---");
        const facStats = await request("GET", "/api/faculty/dashboard-stats", { "Authorization": `Bearer ${facToken}` });
        assert(facStats.status === 200 && facStats.data.success, "Faculty dashboard stats retrieved");

        const facSubjects = await request("GET", "/api/faculty/my-subjects", { "Authorization": `Bearer ${facToken}` });
        assert(facSubjects.status === 200 && facSubjects.data.subjects.length >= 1, "Faculty assigned subjects retrieved");
        const firstSubjId = facSubjects.data.subjects[0].id;

        // Faculty loads students for assigned subject
        const enrolledStudents = await request("GET", `/api/faculty/subjects/${firstSubjId}/students`, { "Authorization": `Bearer ${facToken}` });
        assert(enrolledStudents.status === 200 && enrolledStudents.data.students.length >= 1, "Enrolled students for assigned subject loaded");

        // Faculty saves manual attendance
        const firstStudentId = enrolledStudents.data.students[0].student_id;
        const attSave = await request("POST", "/api/faculty/attendance/save", { "Authorization": `Bearer ${facToken}` }, {
            subject_id: firstSubjId,
            date: "2026-11-20",
            records: [{ student_id: firstStudentId, status: "P", remarks: "Test automated verify" }]
        });
        assert(attSave.status === 200 && attSave.data.success, "Faculty successfully saves attendance to MySQL");

        // Faculty creates QR attendance session
        const qrSession = await request("POST", "/api/faculty/attendance/qr/create-session", { "Authorization": `Bearer ${facToken}` }, {
            subject_id: firstSubjId,
            duration_minutes: 10
        });
        assert(qrSession.status === 200 && !!qrSession.data.session.qrDataUrl, "Faculty generates live QR Code attendance session");
        const sessionId = qrSession.data.session.id;
        const sessionCode = qrSession.data.session.sessionCode;
        const qrToken = qrSession.data.session.qrToken;

        // 8. Student API Operations
        console.log("\n--- 6. Student API Module Operations ---");
        const studStats = await request("GET", "/api/student/dashboard-stats", { "Authorization": `Bearer ${studToken}` });
        assert(studStats.status === 200 && studStats.data.success && studStats.data.stats.isEligible === true, "Eligible student dashboard stats show eligible status");

        // Shortage student check
        const lowStudLogin = await request("POST", "/api/auth/login", {}, { email: "cse.student4@college.edu", password: "student123" });
        const lowStudStats = await request("GET", "/api/student/dashboard-stats", { "Authorization": `Bearer ${lowStudLogin.data.token}` });
        assert(
            lowStudStats.status === 200 &&
            lowStudStats.data.stats.isEligible === false &&
            lowStudStats.data.stats.classesNeeded > 0 &&
            lowStudStats.data.stats.lowAttendanceSubjects.length > 0,
            "Shortage student dashboard returns ineligible status and required classes count"
        );

        // Student QR Scan registration
        const qrScan = await request("POST", "/api/student/attendance/qr/scan", { "Authorization": `Bearer ${studToken}` }, {
            sessionId,
            sessionCode,
            qrToken
        });
        assert(qrScan.status === 200 || qrScan.status === 409, "Student QR Code attendance submission processed");

        // Attendance Predictor Calculation
        const predictor = await request("GET", "/api/student/attendance/predictor", { "Authorization": `Bearer ${studToken}` });
        assert(predictor.status === 200 && predictor.data.predictions.length >= 1, "Smart Attendance Predictor (75% threshold) calculated");
        const pred1 = predictor.data.predictions[0];
        assert(pred1.targetRequired === 75, "75% regulatory requirement configured");
        assert(typeof pred1.message === "string" && pred1.message.length > 0, "Human-understandable prediction message generated");

        // Timetable (daily 5 subjects Mon-Sat = 30 slots)
        const tt = await request("GET", "/api/student/timetable", { "Authorization": `Bearer ${studToken}` });
        const monCount = (tt.data.timetable || []).filter(t => t.day_of_week === "Monday").length;
        const satCount = (tt.data.timetable || []).filter(t => t.day_of_week === "Saturday").length;
        assert(tt.status === 200 && tt.data.timetable.length === 30 && monCount === 5 && satCount === 5, "Student timetable has daily 5 subjects (Mon-Sat)");

        // Personal Study Planner
        const planAdd = await request("POST", "/api/student/study-planner", { "Authorization": `Bearer ${studToken}` }, {
            task_title: "Review DBMS Indexing",
            deadline: "2026-11-25"
        });
        assert(planAdd.status === 201 && planAdd.data.success, "Student creates study planner task in MySQL");

        // AI Study Tutor
        console.log("\n--- 7. Smart AI Study Tutor ---");
        const aiChat = await request("POST", "/api/ai/chat", { "Authorization": `Bearer ${studToken}` }, {
            question: "What is BCNF?",
            subject: "Database Management Systems",
            mode: "explain"
        });
        assert(aiChat.status === 200 && aiChat.data.success && !!aiChat.data.answer, "AI Tutor returns academic structured explanation");

        // 9. Downloadable Reports
        console.log("\n--- 8. Official Downloadable Reports ---");
        const repExcel = await request("GET", "/api/reports/attendance/excel", { "Authorization": `Bearer ${adminToken}` });
        assert(repExcel.status === 200 && repExcel.headers["content-type"].includes("spreadsheetml"), "Attendance Excel report generated and streamed");

        const repPdf = await request("GET", "/api/reports/attendance/pdf", { "Authorization": `Bearer ${adminToken}` });
        assert(repPdf.status === 200 && repPdf.headers["content-type"].includes("pdf"), "Attendance PDF report generated and streamed");

        const repStudExcel = await request("GET", "/api/reports/students/excel", { "Authorization": `Bearer ${adminToken}` });
        assert(repStudExcel.status === 200, "Student directory Excel report generated");

        // 10. Mentor & Mentee Management
        console.log("\n--- 9. Mentor & Mentee Management (Admin & Faculty) ---");
        const facMentees = await request("GET", "/api/faculty/mentees", { "Authorization": `Bearer ${facToken}` });
        assert(facMentees.status === 200 && facMentees.data.mentees.length === 4, "Faculty mentor has exactly 4 assigned mentees");

        const firstMenteeId = facMentees.data.mentees[0].student_id;
        const menteeDossier = await request("GET", `/api/faculty/mentees/${firstMenteeId}`, { "Authorization": `Bearer ${facToken}` });
        assert(
            menteeDossier.status === 200 &&
            !!menteeDossier.data.student.parent_name &&
            !!menteeDossier.data.student.parent_phone &&
            Array.isArray(menteeDossier.data.subjectAttendance) &&
            menteeDossier.data.internalMarks.length > 0,
            "Mentor accesses mentee student details, parents details, attendance, and marks"
        );

        const adminMentors = await request("GET", "/api/admin/mentors", { "Authorization": `Bearer ${adminToken}` });
        assert(adminMentors.status === 200 && adminMentors.data.assignments.length === 80 && adminMentors.data.facultyWorkload.length === 20, "Admin retrieves all 80 students and 20 faculty mentor workloads");

        // Find a student NOT mentored by Ravi (faculty_id 1) and test 403 block
        const nonMentee = adminMentors.data.assignments.find(a => a.faculty_id !== 1);
        const blockedDossier = await request("GET", `/api/faculty/mentees/${nonMentee.student_id}`, { "Authorization": `Bearer ${facToken}` });
        assert(blockedDossier.status === 403, "Faculty blocked from accessing dossier of unassigned student (403 Forbidden)");

        // Test Admin assigning & restoring a student to faculty
        const origFacultyId = nonMentee.faculty_id;
        const assignRes = await request("POST", "/api/admin/mentors/assign", { "Authorization": `Bearer ${adminToken}` }, {
            faculty_id: 1,
            student_id: nonMentee.student_id,
            notes: "Test mentor reassignment"
        });
        assert(assignRes.status === 200 && assignRes.data.success, "Admin assigns student to faculty mentor");

        const facMenteesAfter = await request("GET", "/api/faculty/mentees", { "Authorization": `Bearer ${facToken}` });
        assert(facMenteesAfter.data.mentees.length === 5, "Faculty mentee count reflects newly assigned student");

        // Restore original assignment so each faculty stays at 4 mentees
        await request("POST", "/api/admin/mentors/assign", { "Authorization": `Bearer ${adminToken}` }, {
            faculty_id: origFacultyId,
            student_id: nonMentee.student_id,
            notes: "Assigned department mentor"
        });

        // Student retrieves their assigned mentor details
        const studMentor = await request("GET", "/api/student/mentor", { "Authorization": `Bearer ${studToken}` });
        assert(
            studMentor.status === 200 &&
            studMentor.data.success &&
            !!studMentor.data.mentor &&
            !!studMentor.data.mentor.mentor_name &&
            !!studMentor.data.mentor.mentor_email &&
            Array.isArray(studMentor.data.mentor.subjects),
            "Student retrieves assigned mentor details and subjects"
        );

        console.log("\n==================================================");
        console.log(`🏁 TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
        console.log("==================================================");

        if (failed === 0) {
            console.log("\n🎉 ALL TESTS PASSED SUCCESSFULLY!");
            process.exit(0);
        } else {
            console.error(`\n❌ ${failed} TEST(S) FAILED.`);
            process.exit(1);
        }

    } catch (err) {
        console.error("Test execution error:", err);
        process.exit(1);
    }
}

// Start server and run tests
const app = require("./server");
setTimeout(() => {
    runTests();
}, 1500);
