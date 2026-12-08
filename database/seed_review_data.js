const path = require("path");
const mysql = require("../backend/node_modules/mysql2/promise");
const bcrypt = require("../backend/node_modules/bcrypt");
require("../backend/node_modules/dotenv").config({ path: path.join(__dirname, "../backend/.env") });

// Realistic student names generator
const firstNames = [
    "Aarav", "Aditi", "Akhil", "Ananya", "Aniket", "Aravind", "Bhavya", "Chetan",
    "Deepak", "Divya", "Ganesh", "Gautam", "Harish", "Ishaan", "Janani", "Karthik",
    "Kavya", "Keerthi", "Kiran", "Madhav", "Manish", "Meera", "Mithun", "Naveen",
    "Neha", "Nikhil", "Nisha", "Pooja", "Pranav", "Prashanth", "Priya", "Rahul",
    "Rajesh", "Rakshith", "Rithika", "Rohan", "Sachin", "Sahil", "Sanjay", "Santhosh",
    "Saravanan", "Shalini", "Shreya", "Sneha", "Sowmya", "Srinath", "Subhash", "Suhas",
    "Suman", "Suraj", "Suresh", "Swetha", "Tanvi", "Tarun", "Tejas", "Umesh",
    "Varun", "Venkatesh", "Vignesh", "Vijay", "Vikram", "Vishal", "Yash", "Yuktha",
    "Abhinav", "Akshaya", "Amrita", "Anirudh", "Archana", "Bharat", "Charan", "Deepika",
    "Dhanush", "Gayathri", "Hemant", "Jagadeesh", "Lavanya", "Monika", "Nandhini", "Pavithra"
];

const lastNames = [
    "Kumar", "Sharma", "Reddy", "Patel", "Singh", "Nair", "Iyer", "Rao",
    "Verma", "Sundaram", "Menon", "Joshi", "Bhat", "Deshmukh", "Choudhary", "Gupta"
];

async function seedReviewData() {
    let connection;
    try {
        console.log("=========================================================");
        console.log("🎓 SmartEdu Review Data Generator: 80 Students / Dept");
        console.log("=========================================================\n");

        connection = await mysql.createConnection({
            host: process.env.DB_HOST || "localhost",
            user: process.env.DB_USER || "root",
            password: process.env.DB_PASSWORD || "",
            database: process.env.DB_NAME || "smartedu",
            multipleStatements: true
        });

        console.log("✓ Connected to MySQL database:", process.env.DB_NAME);

        // Pre-hash common passwords for rapid batch insertion
        console.log("Hashing passwords for faculty and students...");
        const studentPassHash = await bcrypt.hash("student123", 10);
        const facultyPassHash = await bcrypt.hash("faculty123", 10);

        // 1. Ensure Semesters & Sections for Semester 5
        const [sem5] = await connection.query("SELECT id FROM semesters WHERE number = 5 LIMIT 1");
        const sem5Id = sem5[0]?.id || 5;

        const [depts] = await connection.query("SELECT id, code, name FROM departments ORDER BY id ASC");
        const deptMap = {};
        for (const d of depts) {
            deptMap[d.code] = d.id;
        }

        // Add Sections A & B for all departments
        console.log("Ensuring sections A & B for all departments...");
        const sectionMap = {}; // { 'CSE_A': id, 'CSE_B': id, ... }
        for (const code of ['CSE', 'ECE', 'MECH', 'CIVIL']) {
            const dId = deptMap[code];
            for (const secName of ['A', 'B']) {
                const [existSec] = await connection.query(
                    "SELECT id FROM sections WHERE department_id = ? AND semester_id = ? AND name = ?",
                    [dId, sem5Id, secName]
                );
                if (existSec.length === 0) {
                    const [res] = await connection.query(
                        "INSERT INTO sections (name, department_id, semester_id) VALUES (?, ?, ?)",
                        [secName, dId, sem5Id]
                    );
                    sectionMap[`${code}_${secName}`] = res.insertId;
                } else {
                    sectionMap[`${code}_${secName}`] = existSec[0].id;
                }
            }
        }
        console.log("✓ Sections verified for all departments.");

        // 2. Ensure 5th Semester Subjects for ECE, MECH, CIVIL
        console.log("Ensuring comprehensive 5th semester subjects for all departments...");
        const departmentSubjects = {
            ECE: [
                { code: 'EC501', name: 'Digital Signal Processing', credits: 4, type: 'theory', syllabus: 'DFT, FFT algorithms, IIR/FIR Filter Design, Multirate Signal Processing' },
                { code: 'EC502', name: 'Microprocessors and Microcontrollers', credits: 4, type: 'theory', syllabus: '8086 Architecture, Assembly Language, 8051, ARM Cortex, Peripheral Interfacing' },
                { code: 'EC503', name: 'Electromagnetic Fields and Waves', credits: 3, type: 'theory', syllabus: 'Electrostatics, Magnetostatics, Maxwell Equations, Wave Propagation, Transmission Lines' },
                { code: 'EC504', name: 'VLSI Circuit Design', credits: 3, type: 'theory', syllabus: 'MOSFET Characteristics, CMOS Inverter, Combinational Logic, Sequential Circuits, FPGA' },
                { code: 'EC505', name: 'Microprocessor & DSP Laboratory', credits: 2, type: 'lab', syllabus: 'MASM Programming, 8051 Interfacing, MATLAB DSP Filter Design' }
            ],
            MECH: [
                { code: 'ME501', name: 'Dynamics of Machinery', credits: 4, type: 'theory', syllabus: 'Force Analysis, Balancing of Masses, Free and Forced Vibrations, Governors, Gyroscope' },
                { code: 'ME502', name: 'Design of Machine Elements', credits: 4, type: 'theory', syllabus: 'Stress Concentration, Shafts, Keys, Couplings, Welded & Riveted Joints, Springs' },
                { code: 'ME503', name: 'Heat and Mass Transfer', credits: 4, type: 'theory', syllabus: 'Conduction, Convection, Radiation, Heat Exchangers, Diffusion Mass Transfer' },
                { code: 'ME504', name: 'Manufacturing Technology II', credits: 3, type: 'theory', syllabus: 'Theory of Metal Cutting, Lathe, Milling, Grinding, Gear Manufacturing, CNC Machines' },
                { code: 'ME505', name: 'Thermal Engineering Laboratory', credits: 2, type: 'lab', syllabus: 'IC Engines Valve Timing, Performance Tests, Heat Exchanger Experiments' }
            ],
            CIVIL: [
                { code: 'CE501', name: 'Structural Analysis I', credits: 4, type: 'theory', syllabus: 'Slope Deflection Method, Moment Distribution Method, Strain Energy Method, Arches' },
                { code: 'CE502', name: 'Design of Reinforced Concrete Elements', credits: 4, type: 'theory', syllabus: 'Limit State Design, Beams in Flexure & Shear, One-way & Two-way Slabs, Columns' },
                { code: 'CE503', name: 'Geotechnical Engineering I', credits: 3, type: 'theory', syllabus: 'Soil Classification, Compaction, Permeability, Seepage, Shear Strength of Soil' },
                { code: 'CE504', name: 'Environmental Engineering', credits: 3, type: 'theory', syllabus: 'Water Demand, Quality Standards, Water Treatment, Distribution Systems, Waste Disposal' },
                { code: 'CE505', name: 'Concrete and Highway Testing Lab', credits: 2, type: 'lab', syllabus: 'Cement Fineness, Compressive Strength, Aggregate Abrasion Test, Bitumen Ductility' }
            ]
        };

        for (const [deptCode, subjs] of Object.entries(departmentSubjects)) {
            const dId = deptMap[deptCode];
            for (const s of subjs) {
                const [exist] = await connection.query("SELECT id FROM subjects WHERE code = ?", [s.code]);
                if (exist.length === 0) {
                    await connection.query(
                        "INSERT INTO subjects (code, name, department_id, semester_id, credits, type, syllabus) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        [s.code, s.name, dId, sem5Id, s.credits, s.type, s.syllabus]
                    );
                }
            }
        }
        console.log("✓ Subjects configured for CSE, ECE, MECH, and CIVIL.");

        // 3. Ensure Faculty for Each Department & Assign Subjects
        console.log("Setting up faculty accounts and assigning department subjects...");
        const facultyData = [
            // CSE
            { name: "Dr. Ravi Shankar", email: "ravi@gmail.com", code: "FAC-CSE-001", dept: "CSE", desig: "Associate Professor", qual: "Ph.D CSE" },
            { name: "Dr. Priya Sharma", email: "priya.cse@college.edu", code: "FAC-CSE-002", dept: "CSE", desig: "Professor & HOD", qual: "Ph.D AI/ML" },
            { name: "Prof. Ramesh Kumar", email: "ramesh.cse@college.edu", code: "FAC-CSE-003", dept: "CSE", desig: "Assistant Professor", qual: "M.Tech CSE" },
            // ECE
            { name: "Dr. Ananya Iyer", email: "ananya.ece@college.edu", code: "FAC-ECE-001", dept: "ECE", desig: "Professor & HOD", qual: "Ph.D VLSI" },
            { name: "Prof. Karthik Raj", email: "karthik.ece@college.edu", code: "FAC-ECE-002", dept: "ECE", desig: "Assistant Professor", qual: "M.Tech Embedded" },
            { name: "Prof. Deepa Varma", email: "deepa.ece@college.edu", code: "FAC-ECE-003", dept: "ECE", desig: "Associate Professor", qual: "M.Tech DSP" },
            // MECH
            { name: "Dr. Vikram Singh", email: "vikram.mech@college.edu", code: "FAC-ME-001", dept: "MECH", desig: "Professor & HOD", qual: "Ph.D Thermal" },
            { name: "Prof. Suresh Nair", email: "suresh.mech@college.edu", code: "FAC-ME-002", dept: "MECH", desig: "Assistant Professor", qual: "M.Tech Design" },
            { name: "Prof. Arun Pandian", email: "arun.mech@college.edu", code: "FAC-ME-003", dept: "MECH", desig: "Associate Professor", qual: "M.Tech CAD/CAM" },
            // CIVIL
            { name: "Dr. Meena Sundaram", email: "meena.civil@college.edu", code: "FAC-CE-001", dept: "CIVIL", desig: "Professor & HOD", qual: "Ph.D Structures" },
            { name: "Prof. Rajesh Patel", email: "rajesh.civil@college.edu", code: "FAC-CE-002", dept: "CIVIL", desig: "Assistant Professor", qual: "M.Tech Geotech" },
            { name: "Prof. Sandeep Joshi", email: "sandeep.civil@college.edu", code: "FAC-CE-003", dept: "CIVIL", desig: "Associate Professor", qual: "M.Tech Environmental" }
        ];

        const facultyProfileMap = {}; // { 'FAC-CSE-001': id, ... }

        for (const fac of facultyData) {
            const deptId = deptMap[fac.dept];
            let userId;

            const [existUser] = await connection.query("SELECT id FROM users WHERE email = ?", [fac.email]);
            if (existUser.length === 0) {
                const [uRes] = await connection.query(
                    "INSERT INTO users (name, email, password, role, is_active, phone) VALUES (?, ?, ?, 'faculty', 1, '9876543210')",
                    [fac.name, fac.email, facultyPassHash]
                );
                userId = uRes.insertId;
            } else {
                userId = existUser[0].id;
                // Update password for test access if needed
                if (fac.email === "ravi@gmail.com") {
                    const raviHash = await bcrypt.hash("ravi123", 10);
                    await connection.query("UPDATE users SET password = ? WHERE id = ?", [raviHash, userId]);
                }
            }

            let facultyId;
            const [existFac] = await connection.query("SELECT id FROM faculty WHERE faculty_id_code = ?", [fac.code]);
            if (existFac.length === 0) {
                const [fRes] = await connection.query(
                    "INSERT INTO faculty (user_id, faculty_id_code, department_id, designation, qualification, phone) VALUES (?, ?, ?, ?, ?, '9876543210')",
                    [userId, fac.code, deptId, fac.desig, fac.qual]
                );
                facultyId = fRes.insertId;
            } else {
                facultyId = existFac[0].id;
            }

            facultyProfileMap[fac.code] = facultyId;

            // Assign department subjects to this faculty
            const [subjs] = await connection.query("SELECT id FROM subjects WHERE department_id = ?", [deptId]);
            for (const s of subjs) {
                await connection.query(
                    "INSERT IGNORE INTO faculty_subjects (faculty_id, subject_id, section_id, academic_year) VALUES (?, ?, ?, '2026-2027')",
                    [facultyId, s.id, sectionMap[`${fac.dept}_A`]]
                );
            }
        }
        console.log("✓ Faculty members created and mapped to all subjects across all 4 departments.");

        // 4. Create 80 Students for Each Department (Total 320 Students)
        console.log("\nGenerating 80 students per department (CSE, ECE, MECH, CIVIL)...");

        const targetCountPerDept = 80;
        const allStudentIds = []; // [ { student_id, dept_code, is_shortage } ]

        for (const deptCode of ['CSE', 'ECE', 'MECH', 'CIVIL']) {
            const deptId = deptMap[deptCode];
            const [existingStudents] = await connection.query("SELECT s.id, s.register_number FROM students s WHERE s.department_id = ?", [deptId]);
            console.log(`- Department ${deptCode}: found ${existingStudents.length} existing students.`);

            const needed = targetCountPerDept - existingStudents.length;

            // Collect existing student ids
            for (let i = 0; i < existingStudents.length; i++) {
                // Designate 25% of students as low-attendance (<75%) for realistic demonstration
                const isShortage = (i % 4 === 0);
                allStudentIds.push({
                    studentId: existingStudents[i].id,
                    deptCode,
                    deptId,
                    isShortage
                });
            }

            let startIndex = existingStudents.length + 1;

            for (let i = 0; i < needed; i++) {
                const rollIndex = startIndex + i;
                const regNo = `REG2026${deptCode}${String(rollIndex).padStart(3, '0')}`;
                const email = `${deptCode.toLowerCase()}.student${rollIndex}@college.edu`;

                const fn = firstNames[(rollIndex * 3 + deptId * 5) % firstNames.length];
                const ln = lastNames[(rollIndex * 2 + deptId) % lastNames.length];
                const studentName = `${fn} ${ln}`;

                // Section assignment: first 40 Section A, next 40 Section B
                const secName = rollIndex <= 40 ? 'A' : 'B';
                const secId = sectionMap[`${deptCode}_${secName}`];

                // Check user
                const [existU] = await connection.query("SELECT id FROM users WHERE email = ?", [email]);
                let uId;
                if (existU.length === 0) {
                    const [insU] = await connection.query(
                        "INSERT INTO users (name, email, password, role, is_active, phone) VALUES (?, ?, ?, 'student', 1, '9876500000')",
                        [studentName, email, studentPassHash]
                    );
                    uId = insU.insertId;
                } else {
                    uId = existU[0].id;
                }

                // Check student profile
                const [existS] = await connection.query("SELECT id FROM students WHERE register_number = ?", [regNo]);
                let sId;
                if (existS.length === 0) {
                    const [insS] = await connection.query(
                        "INSERT INTO students (user_id, register_number, department_id, semester_id, section_id, academic_year, phone) VALUES (?, ?, ?, ?, ?, '2026-2027', '9876500000')",
                        [uId, regNo, deptId, sem5Id, secId]
                    );
                    sId = insS.insertId;
                } else {
                    sId = existS[0].id;
                }

                // Determine if this student will have an attendance shortage (< 75%)
                // Every 4th student (index % 4 === 0) will be in the shortage group (~25% of students)
                const isShortage = (rollIndex % 4 === 0);

                allStudentIds.push({
                    studentId: sId,
                    deptCode,
                    deptId,
                    isShortage
                });

                // Enroll student into all department subjects
                const [deptSubjs] = await connection.query("SELECT id FROM subjects WHERE department_id = ?", [deptId]);
                for (const subj of deptSubjs) {
                    await connection.query(
                        "INSERT IGNORE INTO student_subjects (student_id, subject_id) VALUES (?, ?)",
                        [sId, subj.id]
                    );
                }
            }

            console.log(`  ✓ Department ${deptCode} now has exactly 80 registered students!`);
        }

        // 5. Generate Attendance Records for "This Month" (November 2026)
        console.log("\nGenerating November 2026 attendance records with realistic eligible / shortage distribution...");

        // Working class days in November 2026 (Mon-Fri)
        const novemberClassDates = [
            '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06',
            '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13',
            '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'
        ];
        const totalConducted = novemberClassDates.length; // 15 classes

        console.log(`Total class dates in November 2026: ${totalConducted} sessions.`);
        console.log(`Target: ~75% students eligible (>= 75%), ~25% students shortage (< 75% for review demo).\n`);

        // Cache department subjects
        const [allSubjs] = await connection.query("SELECT id, department_id FROM subjects");
        const subjsByDept = {};
        for (const s of allSubjs) {
            if (!subjsByDept[s.department_id]) subjsByDept[s.department_id] = [];
            subjsByDept[s.department_id].push(s.id);
        }

        let totalAttendanceRowsInserted = 0;

        // Process in chunks of 40 students for fast batch execution
        const chunkSize = 40;
        for (let i = 0; i < allStudentIds.length; i += chunkSize) {
            const chunk = allStudentIds.slice(i, i + chunkSize);
            const values = [];

            for (const st of chunk) {
                const subjs = subjsByDept[st.deptId] || [];

                for (const subjId of subjs) {
                    for (let dayIdx = 0; dayIdx < totalConducted; dayIdx++) {
                        const date = novemberClassDates[dayIdx];
                        let status = 'P';

                        if (st.isShortage) {
                            // SHORTAGE STUDENT: Attendance between 53% and 67% (< 75%)
                            // Misses every 3rd day + some late
                            if (dayIdx % 3 === 0) {
                                status = 'A'; // Absent
                            } else if (dayIdx % 5 === 0) {
                                status = 'L'; // Late
                            } else {
                                status = 'P'; // Present
                            }
                        } else {
                            // ELIGIBLE STUDENT: Attendance between 80% and 100% (>= 75%)
                            // Mostly Present, occasional Late or single Absent
                            if (dayIdx === 7 && st.studentId % 5 === 0) {
                                status = 'A';
                            } else if (dayIdx === 11 && st.studentId % 3 === 0) {
                                status = 'L';
                            } else {
                                status = 'P';
                            }
                        }

                        values.push([st.studentId, subjId, date, status, 'Regular Lecture Session', 'manual']);
                    }
                }
            }

            if (values.length > 0) {
                await connection.query(
                    `INSERT INTO attendance (student_id, subject_id, date, status, remarks, marked_via)
                     VALUES ?
                     ON DUPLICATE KEY UPDATE status = VALUES(status), remarks = VALUES(remarks)`,
                    [values]
                );
                totalAttendanceRowsInserted += values.length;
            }
        }

        console.log(`✓ Inserted/Updated ${totalAttendanceRowsInserted} attendance records for November 2026 across all 320 students!`);

        // 6. Verification Queries
        console.log("\n=========================================================");
        console.log("📊 Summary Statistics for Demonstration Review");
        console.log("=========================================================");

        const [studCountByDept] = await connection.query(`
            SELECT d.code, d.name, COUNT(s.id) as total_students
            FROM departments d
            LEFT JOIN students s ON d.id = s.department_id
            GROUP BY d.id, d.code, d.name
        `);
        console.log("\nStudents Per Department:");
        console.table(studCountByDept);

        const [facCountByDept] = await connection.query(`
            SELECT d.code, d.name, COUNT(f.id) as total_faculty
            FROM departments d
            LEFT JOIN faculty f ON d.id = f.department_id
            GROUP BY d.id, d.code, d.name
        `);
        console.log("Faculty Members Per Department:");
        console.table(facCountByDept);

        const [eligibilityStats] = await connection.query(`
            SELECT 
                d.code as department,
                COUNT(DISTINCT s.id) as total_students,
                SUM(CASE WHEN stats.pct >= 75.0 THEN 1 ELSE 0 END) as eligible_students_75_plus,
                SUM(CASE WHEN stats.pct < 75.0 THEN 1 ELSE 0 END) as shortage_students_below_75,
                ROUND(AVG(stats.pct), 1) as dept_avg_attendance_pct
            FROM departments d
            JOIN students s ON d.id = s.department_id
            JOIN (
                SELECT a.student_id, ROUND((SUM(CASE WHEN a.status IN ('P', 'L') THEN 1 ELSE 0 END) / COUNT(a.id)) * 100, 1) as pct
                FROM attendance a
                WHERE a.date BETWEEN '2026-11-01' AND '2026-11-30'
                GROUP BY a.student_id
            ) stats ON s.id = stats.student_id
            GROUP BY d.id, d.code
        `);
        console.log("November 2026 Attendance Eligibility by Department:");
        console.table(eligibilityStats);

        console.log("\n🎉 Review Data Preparation Complete & 100% Ready!");
        console.log("=========================================================");

    } catch (err) {
        console.error("Seed Review Data Error:", err);
        process.exit(1);
    } finally {
        if (connection) {
            await connection.end();
        }
    }
}

seedReviewData();
