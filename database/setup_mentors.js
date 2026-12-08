const path = require("path");
const mysql = require("../backend/node_modules/mysql2/promise");
require("../backend/node_modules/dotenv").config({ path: path.join(__dirname, "../backend/.env") });

const parentFirstNamesMale = [
    "Rajendra", "Suresh", "Ramesh", "Mahesh", "Venkat", "Prakash", "Subramanian", "Narasimha",
    "Harish", "Gopal", "Krishna", "Mohan", "Ashok", "Vinod", "Sanjay", "Raghav", "Anand", "Deepak", "Vijay", "Kishore"
];
const parentFirstNamesFemale = [
    "Lakshmi", "Radha", "Geetha", "Padma", "Sunitha", "Kavitha", "Meenakshi", "Sudha",
    "Rekha", "Anitha", "Shobha", "Uma", "Vasantha", "Revathi", "Savitha", "Nirmala", "Pushpa", "Sujatha", "Bharathi", "Kalpana"
];
const occupations = [
    "Software Engineer", "Business Owner", "Government Officer", "Civil Contractor",
    "School Teacher", "Bank Manager", "Doctor", "Farmer & Agriculturist", "Accountant", "Mechanical Supervisor"
];
const cities = [
    "Bengaluru, Karnataka", "Chennai, Tamil Nadu", "Hyderabad, Telangana", "Mysuru, Karnataka",
    "Coimbatore, Tamil Nadu", "Pune, Maharashtra", "Vijayawada, Andhra Pradesh", "Hubballi, Karnataka"
];

async function setupMentors() {
    let connection;
    try {
        connection = await mysql.createConnection({
            host: process.env.DB_HOST || "localhost",
            user: process.env.DB_USER || "root",
            password: process.env.DB_PASSWORD || "",
            database: process.env.DB_NAME || "smartedu"
        });

        console.log("Connected to MySQL:", process.env.DB_NAME);

        // 1. Add parent detail columns to students table if missing
        const [cols] = await connection.query("SHOW COLUMNS FROM students");
        const colNames = cols.map(c => c.Field.toLowerCase());

        const alterCols = [
            { name: "parent_name", def: "VARCHAR(100) DEFAULT NULL" },
            { name: "parent_relation", def: "VARCHAR(50) DEFAULT 'Father'" },
            { name: "parent_phone", def: "VARCHAR(20) DEFAULT NULL" },
            { name: "parent_email", def: "VARCHAR(100) DEFAULT NULL" },
            { name: "parent_occupation", def: "VARCHAR(100) DEFAULT NULL" }
        ];

        for (const col of alterCols) {
            if (!colNames.includes(col.name)) {
                await connection.query(`ALTER TABLE students ADD COLUMN ${col.name} ${col.def}`);
                console.log(`✓ Added column '${col.name}' to students table.`);
            }
        }

        // 2. Create mentor_assignments table
        await connection.query(`
            CREATE TABLE IF NOT EXISTS mentor_assignments (
                id INT AUTO_INCREMENT PRIMARY KEY,
                faculty_id INT NOT NULL,
                student_id INT NOT NULL,
                assigned_by INT DEFAULT NULL,
                notes VARCHAR(255) DEFAULT NULL,
                assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_mentor_student (student_id),
                FOREIGN KEY (faculty_id) REFERENCES faculty(id) ON DELETE CASCADE,
                FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
                FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL
            )
        `);
        console.log("✓ Table 'mentor_assignments' ready.");

        // 3. Populate parent details, DOB & address for all students
        const [students] = await connection.query(`
            SELECT s.id, s.register_number, s.department_id, u.name, u.email
            FROM students s
            JOIN users u ON s.user_id = u.id
            ORDER BY s.department_id ASC, s.register_number ASC
        `);

        for (let i = 0; i < students.length; i++) {
            const st = students[i];
            const nameParts = (st.name || "Student Kumar").trim().split(/\s+/);
            const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : "Kumar";
            const useMother = (i % 5 === 4);
            const pFirst = useMother
                ? parentFirstNamesFemale[i % parentFirstNamesFemale.length]
                : parentFirstNamesMale[i % parentFirstNamesMale.length];
            const parentName = `${pFirst} ${lastName}`;
            const relation = useMother ? "Mother" : "Father";
            const parentPhone = `9845${String(100000 + ((st.id * 7919) % 899999)).slice(0, 6)}`;
            const parentEmail = `${pFirst.toLowerCase()}.${st.register_number.toLowerCase()}@parentmail.com`;
            const occupation = occupations[i % occupations.length];
            const city = cities[i % cities.length];
            const month = String((i % 12) + 1).padStart(2, "0");
            const day = String((i % 27) + 1).padStart(2, "0");
            const dob = `2005-${month}-${day}`;
            const address = `#${10 + (i % 90)}, ${1 + (i % 8)}th Cross, Vidya Nagar, ${city}`;

            await connection.query(`
                UPDATE students
                SET parent_name = COALESCE(parent_name, ?),
                    parent_relation = COALESCE(parent_relation, ?),
                    parent_phone = COALESCE(parent_phone, ?),
                    parent_email = COALESCE(parent_email, ?),
                    parent_occupation = COALESCE(parent_occupation, ?),
                    dob = COALESCE(dob, ?),
                    address = COALESCE(address, ?)
                WHERE id = ?
            `, [parentName, relation, parentPhone, parentEmail, occupation, dob, address, st.id]);
        }
        console.log(`✓ Updated parent & personal details for ${students.length} students.`);

        // 4. Seed realistic internal marks for all students so mentors can inspect marks
        const [allSubjs] = await connection.query("SELECT id, department_id, type FROM subjects");
        const [allFaculty] = await connection.query("SELECT id, department_id, faculty_id_code FROM faculty ORDER BY department_id ASC, faculty_id_code ASC");

        const subjsByDept = {};
        for (const s of allSubjs) {
            if (!subjsByDept[s.department_id]) subjsByDept[s.department_id] = [];
            subjsByDept[s.department_id].push(s);
        }

        const facByDept = {};
        for (const f of allFaculty) {
            if (!facByDept[f.department_id]) facByDept[f.department_id] = [];
            facByDept[f.department_id].push(f);
        }

        const [existingMarks] = await connection.query("SELECT DISTINCT student_id FROM internal_marks");
        const studentsWithMarks = new Set(existingMarks.map(r => r.student_id));

        const markRows = [];
        for (let i = 0; i < students.length; i++) {
            const st = students[i];
            if (studentsWithMarks.has(st.id)) continue;

            const subjs = subjsByDept[st.department_id] || [];
            const deptFacs = facByDept[st.department_id] || [];
            const enteredBy = deptFacs[0]?.id || null;
            const isLowPerf = (i % 4 === 3); // Match shortage/lower performance group

            for (let sIdx = 0; sIdx < subjs.length; sIdx++) {
                const subj = subjs[sIdx];
                const base1 = isLowPerf ? 22 + ((st.id + sIdx) % 10) : 36 + ((st.id + sIdx) % 13);
                const base2 = isLowPerf ? 24 + ((st.id * 2 + sIdx) % 10) : 38 + ((st.id * 2 + sIdx) % 11);
                const assignScore = isLowPerf ? 14 + (st.id % 6) : 20 + (st.id % 5);

                markRows.push([
                    st.id, subj.id, "Internal 1", base1, 50.0,
                    base1 >= 40 ? "Strong conceptual grasp" : (base1 < 28 ? "Needs remedial mentoring" : "Satisfactory"),
                    enteredBy
                ]);
                markRows.push([
                    st.id, subj.id, "Internal 2", base2, 50.0,
                    base2 >= 40 ? "Consistent improvement" : (base2 < 28 ? "Requires extra practice" : "Good progress"),
                    enteredBy
                ]);
                markRows.push([
                    st.id, subj.id, "Assignment", assignScore, 25.0,
                    assignScore >= 20 ? "Submitted on time with clarity" : "Late or incomplete sections",
                    enteredBy
                ]);
            }
        }

        if (markRows.length > 0) {
            await connection.query(
                `INSERT INTO internal_marks (student_id, subject_id, exam_type, marks_obtained, max_marks, remarks, entered_by) VALUES ?`,
                [markRows]
            );
            console.log(`✓ Seeded ${markRows.length} internal marks records across subjects.`);
        } else {
            console.log("✓ Internal marks already seeded.");
        }

        // 5. Assign 4 students per faculty in each respective department
        const [adminUser] = await connection.query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
        const adminId = adminUser[0]?.id || null;

        // Clear existing mentor assignments and assign cleanly 4 students per faculty per department
        await connection.query("DELETE FROM mentor_assignments");

        const [depts] = await connection.query("SELECT id, code FROM departments ORDER BY id ASC");
        for (const dept of depts) {
            const deptFacs = facByDept[dept.id] || [];
            let deptStuds = students.filter(s => s.department_id === dept.id);

            // For CSE, make sure Ravi (FAC-CSE-001) gets Suman (eligible) and cse.student4 (shortage) in his 4 mentees!
            if (dept.code === "CSE") {
                const suman = deptStuds.find(s => s.email === "suman@gmail.com");
                const stud4 = deptStuds.find(s => s.email === "cse.student4@college.edu");
                const others = deptStuds.filter(s => s.email !== "suman@gmail.com" && s.email !== "cse.student4@college.edu");
                const ordered = [];
                if (suman) ordered.push(suman);
                if (stud4) ordered.push(stud4);
                ordered.push(...others);
                deptStuds = ordered;
            }

            let studIdx = 0;
            for (const fac of deptFacs) {
                for (let k = 0; k < 4 && studIdx < deptStuds.length; k++) {
                    const st = deptStuds[studIdx++];
                    await connection.query(
                        `INSERT INTO mentor_assignments (faculty_id, student_id, assigned_by, notes) VALUES (?, ?, ?, ?)`,
                        [fac.id, st.id, adminId, `Assigned ${dept.code} department mentor`]
                    );
                }
            }
            console.log(`✓ Assigned 4 mentees each to ${deptFacs.length} faculty in ${dept.code}.`);
        }

        // 6. Verify counts
        const [summary] = await connection.query(`
            SELECT d.code as dept, f.faculty_id_code, u.name as faculty_name, COUNT(ma.student_id) as mentee_count
            FROM faculty f
            JOIN users u ON f.user_id = u.id
            JOIN departments d ON f.department_id = d.id
            LEFT JOIN mentor_assignments ma ON f.id = ma.faculty_id
            GROUP BY d.code, f.faculty_id_code, u.name
            ORDER BY d.code, f.faculty_id_code
        `);
        console.log("\nMentor Assignment Summary:");
        console.table(summary);

    } catch (err) {
        console.error("Setup Mentors Error:", err);
        process.exit(1);
    } finally {
        if (connection) await connection.end();
    }
}

setupMentors();
