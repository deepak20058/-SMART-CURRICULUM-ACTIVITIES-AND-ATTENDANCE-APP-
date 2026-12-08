const fs = require("fs");
const path = require("path");
const mysql = require("../backend/node_modules/mysql2/promise");
require("../backend/node_modules/dotenv").config({ path: path.join(__dirname, "../backend/.env") });

async function runMigration() {
    let connection;
    try {
        console.log("Starting SmartEdu database migration...");

        connection = await mysql.createConnection({
            host: process.env.DB_HOST || "localhost",
            user: process.env.DB_USER || "root",
            password: process.env.DB_PASSWORD || "",
            database: process.env.DB_NAME || "smartedu",
            multipleStatements: true
        });

        console.log("Connected to MySQL database:", process.env.DB_NAME);

        // Ensure users table columns exist safely
        const [userCols] = await connection.query("SHOW COLUMNS FROM users");
        const existingColNames = userCols.map(c => c.Field.toLowerCase());

        if (!existingColNames.includes("phone")) {
            await connection.query("ALTER TABLE users ADD COLUMN phone VARCHAR(20) DEFAULT NULL");
            console.log("✓ Added column 'phone' to users table.");
        }
        if (!existingColNames.includes("is_active")) {
            await connection.query("ALTER TABLE users ADD COLUMN is_active TINYINT(1) DEFAULT 1");
            console.log("✓ Added column 'is_active' to users table.");
        }
        if (!existingColNames.includes("profile_pic")) {
            await connection.query("ALTER TABLE users ADD COLUMN profile_pic VARCHAR(255) DEFAULT NULL");
            console.log("✓ Added column 'profile_pic' to users table.");
        }
        if (!existingColNames.includes("updated_at")) {
            await connection.query("ALTER TABLE users ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
            console.log("✓ Added column 'updated_at' to users table.");
        }

        // 1. Run Schema Migration
        const schemaSql = fs.readFileSync(path.join(__dirname, "migration_smartedu_v2.sql"), "utf8");
        await connection.query(schemaSql);
        console.log("✓ Schema migration executed successfully.");

        // 2. Check and Seed Initial Core Data (Departments, Semesters, Sections)
        const [existingDepts] = await connection.query("SELECT COUNT(*) as count FROM departments");
        if (existingDepts[0].count === 0) {
            console.log("Seeding core academic data (Departments, Semesters, Sections)...");

            await connection.query(`
                INSERT INTO departments (code, name, description) VALUES
                ('CSE', 'Computer Science and Engineering', 'Department of Computer Science and Engineering'),
                ('ECE', 'Electronics and Communication Engineering', 'Department of Electronics and Communication'),
                ('MECH', 'Mechanical Engineering', 'Department of Mechanical Engineering'),
                ('CIVIL', 'Civil Engineering', 'Department of Civil Engineering');
            `);

            await connection.query(`
                INSERT INTO semesters (number, name, academic_year, is_current) VALUES
                (1, 'Semester 1', '2026-2027', 0),
                (2, 'Semester 2', '2026-2027', 0),
                (3, 'Semester 3', '2026-2027', 0),
                (4, 'Semester 4', '2026-2027', 0),
                (5, 'Semester 5', '2026-2027', 1),
                (6, 'Semester 6', '2026-2027', 0),
                (7, 'Semester 7', '2026-2027', 0),
                (8, 'Semester 8', '2026-2027', 0);
            `);

            // Get CSE department id & Semester 5 id
            const [csetRows] = await connection.query("SELECT id FROM departments WHERE code = 'CSE'");
            const [sem5Rows] = await connection.query("SELECT id FROM semesters WHERE number = 5");
            const cseId = csetRows[0].id;
            const sem5Id = sem5Rows[0].id;

            await connection.query(`
                INSERT INTO sections (name, department_id, semester_id) VALUES
                ('A', ?, ?),
                ('B', ?, ?);
            `, [cseId, sem5Id, cseId, sem5Id]);

            // Seed Subjects for CSE Sem 5
            await connection.query(`
                INSERT INTO subjects (code, name, department_id, semester_id, credits, type, syllabus) VALUES
                ('CS501', 'Database Management Systems', ?, ?, 4, 'theory', 'Relational Model, SQL, Normalization, Transactions, Indexing'),
                ('CS502', 'Operating Systems', ?, ?, 4, 'theory', 'Processes, CPU Scheduling, Memory Management, File Systems, Virtual Memory'),
                ('CS503', 'Computer Networks', ?, ?, 3, 'theory', 'OSI Model, TCP/IP, Routing Protocols, Transport Layer, Security'),
                ('CS504', 'Software Engineering', ?, ?, 3, 'theory', 'Agile, Requirement Engineering, System Design, Testing & QA'),
                ('CS505', 'DBMS Laboratory', ?, ?, 2, 'lab', 'SQL queries, Stored Procedures, Triggers, Full-stack DB connectivity');
            `, [cseId, sem5Id, cseId, sem5Id, cseId, sem5Id, cseId, sem5Id, cseId, sem5Id]);

            console.log("✓ Core academic structure seeded.");
        }

        // 3. Link Existing Faculty (Ravi) and Student (Suman) if they exist
        const [csetRows] = await connection.query("SELECT id FROM departments WHERE code = 'CSE'");
        const [sem5Rows] = await connection.query("SELECT id FROM semesters WHERE number = 5");
        const cseId = csetRows[0]?.id;
        const sem5Id = sem5Rows[0]?.id;
        const [secRows] = await connection.query("SELECT id FROM sections WHERE department_id = ? AND name = 'A'", [cseId]);
        const secAId = secRows[0]?.id;

        // Check user Ravi (faculty)
        const [raviUsers] = await connection.query("SELECT id, name, email FROM users WHERE role = 'faculty' AND email = 'ravi@gmail.com'");
        if (raviUsers.length > 0) {
            const raviId = raviUsers[0].id;
            const [facRows] = await connection.query("SELECT id FROM faculty WHERE user_id = ?", [raviId]);
            let facultyProfileId;
            if (facRows.length === 0) {
                const [ins] = await connection.query(`
                    INSERT INTO faculty (user_id, faculty_id_code, department_id, designation, qualification, phone)
                    VALUES (?, 'FAC-CSE-001', ?, 'Assistant Professor', 'M.Tech CSE', '9876543210')
                `, [raviId, cseId]);
                facultyProfileId = ins.insertId;
                console.log("✓ Faculty profile linked for Ravi (ID: " + facultyProfileId + ")");
            } else {
                facultyProfileId = facRows[0].id;
            }

            // Assign subjects to Ravi
            const [allSubjs] = await connection.query("SELECT id, code FROM subjects WHERE department_id = ?", [cseId]);
            for (const subj of allSubjs) {
                const [fs] = await connection.query("SELECT id FROM faculty_subjects WHERE faculty_id = ? AND subject_id = ?", [facultyProfileId, subj.id]);
                if (fs.length === 0) {
                    await connection.query("INSERT INTO faculty_subjects (faculty_id, subject_id, section_id) VALUES (?, ?, ?)", [facultyProfileId, subj.id, secAId]);
                }
            }
            console.log("✓ Subjects assigned to Faculty Ravi.");
        }

        // Check user Suman (student)
        const [sumanUsers] = await connection.query("SELECT id, name, email FROM users WHERE role = 'student' AND email = 'suman@gmail.com'");
        if (sumanUsers.length > 0) {
            const sumanId = sumanUsers[0].id;
            const [studRows] = await connection.query("SELECT id FROM students WHERE user_id = ?", [sumanId]);
            let studentProfileId;
            if (studRows.length === 0) {
                const [ins] = await connection.query(`
                    INSERT INTO students (user_id, register_number, department_id, semester_id, section_id, academic_year, phone)
                    VALUES (?, 'REG2026CSE042', ?, ?, ?, '2026-2027', '9123456789')
                `, [sumanId, cseId, sem5Id, secAId]);
                studentProfileId = ins.insertId;
                console.log("✓ Student profile linked for Suman (ID: " + studentProfileId + ")");
            } else {
                studentProfileId = studRows[0].id;
            }

            // Enroll Suman in subjects
            const [allSubjs] = await connection.query("SELECT id FROM subjects WHERE department_id = ?", [cseId]);
            for (const subj of allSubjs) {
                const [ss] = await connection.query("SELECT id FROM student_subjects WHERE student_id = ? AND subject_id = ?", [studentProfileId, subj.id]);
                if (ss.length === 0) {
                    await connection.query("INSERT INTO student_subjects (student_id, subject_id) VALUES (?, ?)", [studentProfileId, subj.id]);
                }
            }
            console.log("✓ Suman enrolled into subjects.");

            // Add sample attendance records for Suman if none exist
            const [attCount] = await connection.query("SELECT COUNT(*) as count FROM attendance WHERE student_id = ?", [studentProfileId]);
            if (attCount[0].count === 0) {
                console.log("Seeding realistic sample attendance records for testing...");
                const dates = [
                    '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07',
                    '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14',
                    '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'
                ];
                for (const subj of allSubjs) {
                    for (let i = 0; i < dates.length; i++) {
                        const date = dates[i];
                        // 80% P, some L, some A
                        const status = (i % 7 === 0) ? 'A' : ((i % 5 === 0) ? 'L' : 'P');
                        await connection.query(`
                            INSERT IGNORE INTO attendance (student_id, subject_id, date, status, remarks, marked_via)
                            VALUES (?, ?, ?, ?, 'Regular Lecture', 'manual')
                        `, [studentProfileId, subj.id, date, status]);
                    }
                }
                console.log("✓ Sample attendance records seeded.");
            }

            // Add sample internal marks
            const [marksCount] = await connection.query("SELECT COUNT(*) as count FROM internal_marks WHERE student_id = ?", [studentProfileId]);
            if (marksCount[0].count === 0 && allSubjs.length > 0) {
                await connection.query(`
                    INSERT INTO internal_marks (student_id, subject_id, exam_type, marks_obtained, max_marks, remarks) VALUES
                    (?, ?, 'Internal 1', 42.50, 50.00, 'Good conceptual understanding'),
                    (?, ?, 'Internal 1', 38.00, 50.00, 'Need improvement in system calls'),
                    (?, ?, 'Assignment', 22.00, 25.00, 'Well-documented assignment')
                `, [
                    studentProfileId, allSubjs[0].id,
                    studentProfileId, allSubjs[1]?.id || allSubjs[0].id,
                    studentProfileId, allSubjs[2]?.id || allSubjs[0].id
                ]);
                console.log("✓ Sample internal marks seeded.");
            }
        }

        // 4. Academic Calendar Events
        const [calCount] = await connection.query("SELECT COUNT(*) as count FROM academic_calendar");
        if (calCount[0].count === 0) {
            await connection.query(`
                INSERT INTO academic_calendar (title, event_type, start_date, end_date, description) VALUES
                ('Odd Semester Commencement', 'semester_start', '2026-08-01', '2026-08-01', 'Academic classes begin for 5th semester'),
                ('Internal Assessment 1', 'exam', '2026-09-15', '2026-09-22', 'First round of internal examinations'),
                ('National Holiday - Gandhi Jayanti', 'holiday', '2026-10-02', '2026-10-02', 'College closed for Gandhi Jayanti'),
                ('Internal Assessment 2', 'exam', '2026-11-25', '2026-12-02', 'Second round of internal assessments'),
                ('Semester End Examinations', 'exam', '2026-12-15', '2026-12-30', 'University end-semester theory examinations');
            `);
            console.log("✓ Sample academic calendar seeded.");
        }

        // 5. Sample Announcements
        const [annCount] = await connection.query("SELECT COUNT(*) as count FROM announcements");
        if (annCount[0].count === 0) {
            const [adminUsers] = await connection.query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
            const authorId = adminUsers[0]?.id || 1;
            await connection.query(`
                INSERT INTO announcements (title, content, target_role, author_id) VALUES
                ('SmartEdu 2.0 System Online', 'Welcome to the upgraded Smart College Management System. Attendance, assignments, and timetable are now live.', 'all', ?),
                ('Attendance Criteria Reminder', 'All students are reminded to maintain a minimum of 75% attendance to be eligible for end-semester exams.', 'student', ?);
            `, [authorId, authorId]);
            console.log("✓ Sample announcements seeded.");
        }

        // 6. Sample Timetable
        const [ttCount] = await connection.query("SELECT COUNT(*) as count FROM timetable");
        if (ttCount[0].count === 0) {
            const [facList] = await connection.query("SELECT id FROM faculty LIMIT 1");
            const [subjList] = await connection.query("SELECT id FROM subjects LIMIT 4");
            const facId = facList[0]?.id;
            if (facId && subjList.length >= 2) {
                await connection.query(`
                    INSERT INTO timetable (day_of_week, subject_id, faculty_id, department_id, semester_id, classroom, start_time, end_time) VALUES
                    ('Monday', ?, ?, 1, 5, 'LH-201', '09:00:00', '10:00:00'),
                    ('Monday', ?, ?, 1, 5, 'LH-201', '10:00:00', '11:00:00'),
                    ('Tuesday', ?, ?, 1, 5, 'LH-201', '11:15:00', '12:15:00'),
                    ('Wednesday', ?, ?, 1, 5, 'LH-201', '09:00:00', '10:00:00'),
                    ('Thursday', ?, ?, 1, 5, 'LH-201', '10:00:00', '11:00:00'),
                    ('Friday', ?, ?, 1, 5, 'LH-201', '14:00:00', '16:00:00');
                `, [
                    subjList[0].id, facId,
                    subjList[1].id, facId,
                    subjList[0].id, facId,
                    subjList[1].id, facId,
                    subjList[0].id, facId,
                    subjList[1].id, facId
                ]);
                console.log("✓ Sample timetable entries seeded.");
            }
        }

        console.log("\n==============================================");
        console.log("SmartEdu Database Migration Complete & Ready!");
        console.log("==============================================");

    } catch (error) {
        console.error("Migration Error:", error);
        process.exit(1);
    } finally {
        if (connection) {
            await connection.end();
        }
    }
}

runMigration();
