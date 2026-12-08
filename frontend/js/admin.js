/**
 * SmartEdu Admin Dashboard Controller
 */

let appMetadata = { departments: [], semesters: [], sections: [] };
let monthlyChart = null;
let deptChart = null;
let cachedStudents = [];
let cachedFaculty = [];
let cachedMentorAssignments = [];
let cachedMentorFaculty = [];

// Tab switching
function switchTab(tabName, clickedBtn) {
    document.querySelectorAll(".module-tab-content").forEach(tab => tab.classList.remove("active"));
    const target = document.getElementById(`tab-${tabName}`);
    if (target) target.classList.add("active");

    if (clickedBtn) {
        document.querySelectorAll(".nav-link-custom").forEach(btn => btn.classList.remove("active"));
        clickedBtn.classList.add("active");
    }

    const titles = {
        overview: "Admin Dashboard Overview",
        students: "Student Management & Directory",
        faculty: "Faculty Management & Workload",
        departments: "Academic Departments",
        subjects: "Subject & Curriculum Management",
        attendance: "Institution Attendance Monitoring",
        calendar: "Academic Calendar & Schedules",
        announcements: "Campus Announcements",
        reports: "Official Downloadable Reports",
        logs: "System Activity & Audit Logs",
        mentors: "Faculty Mentor Assignments"
    };
    document.getElementById("currentSectionTitle").textContent = titles[tabName] || "Admin Portal";

    // Lazy load tab data
    if (tabName === "students") loadStudents();
    else if (tabName === "faculty") loadFaculty();
    else if (tabName === "mentors") loadMentorAssignments();
    else if (tabName === "departments") loadDepartments();
    else if (tabName === "subjects") loadSubjects();
    else if (tabName === "attendance") loadAttendanceMonitoring();
    else if (tabName === "calendar") loadCalendar();
    else if (tabName === "announcements") loadAnnouncements();
    else if (tabName === "logs") loadActivityLogs();
}

document.addEventListener("DOMContentLoaded", async () => {
    // Enforce admin privileges
    const user = await SmartEdu.initAuth("admin");
    if (!user) return;

    await loadMetadata();
    await loadOverviewStats();
});

// Load metadata for dropdowns
async function loadMetadata() {
    try {
        const data = await SmartEdu.api("/api/admin/metadata");
        if (data && data.success) {
            appMetadata = data;
            populateMetadataDropdowns();
        }
    } catch (e) {
        console.error("Metadata load error:", e);
    }
}

function populateMetadataDropdowns() {
    // Populate Department dropdowns
    const deptSelects = [
        document.getElementById("studentDeptFilter"),
        document.getElementById("facultyDeptFilter"),
        document.getElementById("attDeptFilter"),
        document.getElementById("mentorDeptFilter"),
        document.getElementById("assignMentorDept"),
        document.getElementById("stdDept"),
        document.getElementById("facDept"),
        document.getElementById("subDept")
    ];

    deptSelects.forEach(select => {
        if (!select) return;
        const currentVal = select.value;
        const isFilter = select.id.includes("Filter") || select.id === "assignMentorDept";
        select.innerHTML = isFilter ? `<option value="">All Departments</option>` : `<option value="">Select Department</option>`;
        appMetadata.departments.forEach(d => {
            select.innerHTML += `<option value="${d.id}">${d.name} (${d.code})</option>`;
        });
        if (currentVal) select.value = currentVal;
    });

    // Populate Semester dropdowns
    const semSelects = [
        document.getElementById("studentSemFilter"),
        document.getElementById("stdSem"),
        document.getElementById("subSem")
    ];
    semSelects.forEach(select => {
        if (!select) return;
        const isFilter = select.id.includes("Filter");
        select.innerHTML = isFilter ? `<option value="">All Semesters</option>` : `<option value="">Select Semester</option>`;
        appMetadata.semesters.forEach(s => {
            select.innerHTML += `<option value="${s.id}">${s.name}</option>`;
        });
    });

    // Student Sections dropdown
    const stdSec = document.getElementById("stdSec");
    if (stdSec) {
        stdSec.innerHTML = `<option value="">Select Section</option>`;
        appMetadata.sections.forEach(sec => {
            stdSec.innerHTML += `<option value="${sec.id}">Section ${sec.name}</option>`;
        });
    }
}

// -------------------------------------------------------------
// 1. OVERVIEW & CHARTS
// -------------------------------------------------------------
async function loadOverviewStats() {
    const seqAtStart = eligibilitySaveSeq;
    try {
        const data = await SmartEdu.api("/api/admin/dashboard-stats");
        if (!data || !data.success) return;

        const { stats, deptStats, monthlyTrends, recentLogs } = data;

        document.getElementById("stat-students").textContent = stats.totalStudents;
        document.getElementById("stat-faculty").textContent = stats.totalFaculty;
        document.getElementById("stat-departments").textContent = stats.totalDepartments;
        document.getElementById("stat-subjects").textContent = stats.totalSubjects;
        document.getElementById("stat-overall-attendance").textContent = `${stats.overallAttendance}%`;
        document.getElementById("stat-low-attendance-count").textContent = stats.lowAttendanceCount;
        const threshold = stats.eligibilityThreshold ?? 75;
        if (seqAtStart === eligibilitySaveSeq) {
            syncEligibilityUI(threshold);
        }

        // Render monthly trend chart
        renderMonthlyChart(monthlyTrends || []);
        // Render department distribution chart
        renderDeptChart(deptStats || []);

        // Recent activity logs
        const logTable = document.getElementById("overview-recent-logs");
        if (recentLogs && recentLogs.length > 0) {
            logTable.innerHTML = recentLogs.map(l => `
                <tr>
                    <td class="fw-semibold">${l.user_name || 'System'}</td>
                    <td><span class="badge bg-secondary-subtle text-secondary">${(l.role || 'sys').toUpperCase()}</span></td>
                    <td><code class="text-primary">${l.action}</code></td>
                    <td class="text-muted small">${l.details || '-'}</td>
                    <td class="text-muted smaller">${new Date(l.created_at).toLocaleString()}</td>
                </tr>
            `).join("");
        } else {
            logTable.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-3">No system logs recorded yet.</td></tr>`;
        }

    } catch (e) {
        console.error("Dashboard stats error:", e);
    }
}

function renderMonthlyChart(trends) {
    const ctx = document.getElementById("monthlyAttendanceChart");
    if (!ctx) return;

    const labels = trends.length > 0 ? trends.map(t => t.month_label) : ["Aug", "Sep", "Oct", "Nov"];
    const values = trends.length > 0 ? trends.map(t => t.rate) : [88, 84, 82, 85];

    if (monthlyChart) monthlyChart.destroy();

    monthlyChart = new Chart(ctx, {
        type: "bar",
        data: {
            labels,
            datasets: [{
                label: "Attendance Rate (%)",
                data: values,
                backgroundColor: "#2563eb",
                borderRadius: 6
            }]
        },
        options: {
            responsive: true,
            scales: {
                y: { beginAtZero: true, max: 100, ticks: { callback: v => v + "%" } }
            }
        }
    });
}

function renderDeptChart(deptStats) {
    const ctx = document.getElementById("deptDistributionChart");
    if (!ctx) return;

    const labels = deptStats.map(d => d.department_code);
    const dataValues = deptStats.map(d => d.student_count);

    if (deptChart) deptChart.destroy();

    deptChart = new Chart(ctx, {
        type: "doughnut",
        data: {
            labels: labels.length ? labels : ["CSE", "ECE", "MECH"],
            datasets: [{
                data: dataValues.length ? dataValues : [40, 25, 20],
                backgroundColor: ["#1e3a8a", "#0284c7", "#10b981", "#f59e0b", "#8b5cf6"]
            }]
        },
        options: {
            responsive: true,
            plugins: { legend: { position: "bottom" } }
        }
    });
}

// -------------------------------------------------------------
// 2. STUDENT MANAGEMENT
// -------------------------------------------------------------
async function loadStudents() {
    try {
        const data = await SmartEdu.api("/api/admin/students");
        if (data && data.success) {
            cachedStudents = data.students;
            renderStudentTable(cachedStudents);
        }
    } catch (e) {
        console.error("Load students error:", e);
    }
}

function filterStudents() {
    const query = document.getElementById("studentSearchInput").value.trim().toLowerCase();
    const deptId = document.getElementById("studentDeptFilter").value;
    const semId = document.getElementById("studentSemFilter").value;

    const filtered = cachedStudents.filter(s => {
        const matchesQuery = !query || 
            (s.name && s.name.toLowerCase().includes(query)) ||
            (s.register_number && s.register_number.toLowerCase().includes(query)) ||
            (s.email && s.email.toLowerCase().includes(query));
        const matchesDept = !deptId || s.department_id == deptId;
        const matchesSem = !semId || s.semester_id == semId;
        return matchesQuery && matchesDept && matchesSem;
    });

    renderStudentTable(filtered);
}

function renderStudentTable(students) {
    const tbody = document.getElementById("studentTableBody");
    if (!students || students.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted py-4"><i class="fa-solid fa-user-slash fs-3 d-block mb-2"></i>No student records found.</td></tr>`;
        return;
    }

    tbody.innerHTML = students.map(s => `
        <tr>
            <td><span class="badge bg-light text-dark border font-monospace">${s.register_number}</span></td>
            <td class="fw-semibold">${s.name}</td>
            <td class="text-muted small">${s.email}</td>
            <td>${s.department_name ? `${s.department_name} (${s.department_code})` : '-'}</td>
            <td>${s.semester_name || '-'} ${s.section_name ? `<span class="badge bg-secondary-subtle text-secondary ms-1">Sec ${s.section_name}</span>` : ''}</td>
            <td>
                ${s.mentor_name
                    ? `<span class="badge bg-primary-subtle text-primary"><i class="fa-solid fa-user-tie me-1"></i>${s.mentor_name}</span>`
                    : `<span class="badge bg-warning-subtle text-warning">Unassigned</span>`}
            </td>
            <td>
                <span class="badge-status ${s.is_active ? 'badge-active' : 'badge-inactive'}">
                    <i class="fa-solid fa-circle small"></i> ${s.is_active ? 'Active' : 'Deactivated'}
                </span>
            </td>
            <td class="text-end text-nowrap">
                <button class="btn btn-sm btn-outline-primary me-1" title="Assign Faculty Mentor" onclick="openAssignMentorModal(${s.student_id}, ${s.department_id || 'null'})">
                    <i class="fa-solid fa-people-arrows"></i>
                </button>
                <button class="btn btn-sm btn-outline-${s.is_active ? 'warning' : 'success'} me-1" title="${s.is_active ? 'Deactivate' : 'Activate'}" onclick="toggleStudentStatus(${s.student_id}, ${!s.is_active})">
                    <i class="fa-solid ${s.is_active ? 'fa-user-xmark' : 'fa-user-check'}"></i>
                </button>
                <button class="btn btn-sm btn-outline-danger" title="Delete Student" onclick="deleteStudent(${s.student_id}, '${s.name}')">
                    <i class="fa-solid fa-trash-can"></i>
                </button>
            </td>
        </tr>
    `).join("");
}

function openAddStudentModal() {
    document.getElementById("addStudentForm").reset();
    new bootstrap.Modal(document.getElementById("addStudentModal")).show();
}

async function submitAddStudent(e) {
    e.preventDefault();
    const payload = {
        name: document.getElementById("stdName").value.trim(),
        register_number: document.getElementById("stdRegNo").value.trim(),
        email: document.getElementById("stdEmail").value.trim(),
        password: document.getElementById("stdPassword").value,
        department_id: document.getElementById("stdDept").value,
        semester_id: document.getElementById("stdSem").value,
        section_id: document.getElementById("stdSec").value || null,
        phone: document.getElementById("stdPhone").value.trim() || null,
        academic_year: document.getElementById("stdAcadYear").value.trim(),
        parent_name: document.getElementById("stdParentName")?.value.trim() || null,
        parent_phone: document.getElementById("stdParentPhone")?.value.trim() || null
    };

    try {
        const res = await SmartEdu.api("/api/admin/students", {
            method: "POST",
            body: JSON.stringify(payload)
        });

        if (res && res.success) {
            SmartEdu.showToast("Student account created successfully!");
            bootstrap.Modal.getInstance(document.getElementById("addStudentModal")).hide();
            loadStudents();
            loadOverviewStats();
        } else {
            alert(res.message || "Failed to create student.");
        }
    } catch (err) {
        alert("Error creating student account.");
    }
}

async function toggleStudentStatus(studentId, newStatus) {
    if (!confirm(`Are you sure you want to ${newStatus ? 'activate' : 'deactivate'} this student account?`)) return;
    try {
        const res = await SmartEdu.api(`/api/admin/students/${studentId}/status`, {
            method: "PATCH",
            body: JSON.stringify({ is_active: newStatus })
        });
        if (res && res.success) {
            SmartEdu.showToast(res.message);
            loadStudents();
        }
    } catch (e) {
        alert("Failed to update status.");
    }
}

async function deleteStudent(studentId, name) {
    if (!confirm(`CAUTION: Are you sure you want to permanently delete student "${name}"? This removes their attendance, marks, and logins.`)) return;
    try {
        const res = await SmartEdu.api(`/api/admin/students/${studentId}`, { method: "DELETE" });
        if (res && res.success) {
            SmartEdu.showToast(res.message);
            loadStudents();
            loadOverviewStats();
        }
    } catch (e) {
        alert("Failed to delete student.");
    }
}

function openBulkImportModal() {
    document.getElementById("bulkImportForm").reset();
    document.getElementById("bulkImportStatus").classList.add("d-none");
    new bootstrap.Modal(document.getElementById("bulkImportModal")).show();
}

async function submitBulkImport(e) {
    e.preventDefault();
    const fileInput = document.getElementById("excelFile");
    if (!fileInput.files.length) return;

    const formData = new FormData();
    formData.append("file", fileInput.files[0]);

    const statusEl = document.getElementById("bulkImportStatus");
    statusEl.className = "alert alert-info py-2 small";
    statusEl.textContent = "Processing Excel import...";
    statusEl.classList.remove("d-none");

    try {
        const res = await SmartEdu.api("/api/admin/students/bulk-import", {
            method: "POST",
            body: formData
        });

        if (res && res.success) {
            statusEl.className = "alert alert-success py-2 small";
            statusEl.textContent = res.message;
            SmartEdu.showToast("Students imported successfully!");
            setTimeout(() => {
                bootstrap.Modal.getInstance(document.getElementById("bulkImportModal")).hide();
                loadStudents();
                loadOverviewStats();
            }, 1200);
        } else {
            statusEl.className = "alert alert-danger py-2 small";
            statusEl.textContent = res.message || "Bulk import failed.";
        }
    } catch (err) {
        statusEl.className = "alert alert-danger py-2 small";
        statusEl.textContent = "Server error while processing Excel file.";
    }
}

// -------------------------------------------------------------
// 3. FACULTY MANAGEMENT
// -------------------------------------------------------------
async function loadFaculty() {
    try {
        const data = await SmartEdu.api("/api/admin/faculty");
        if (data && data.success) {
            cachedFaculty = data.faculty;
            renderFacultyTable(cachedFaculty);
        }
    } catch (e) {
        console.error("Load faculty error:", e);
    }
}

function filterFaculty() {
    const query = document.getElementById("facultySearchInput").value.trim().toLowerCase();
    const deptId = document.getElementById("facultyDeptFilter").value;

    const filtered = cachedFaculty.filter(f => {
        const matchesQuery = !query ||
            (f.name && f.name.toLowerCase().includes(query)) ||
            (f.faculty_id_code && f.faculty_id_code.toLowerCase().includes(query)) ||
            (f.email && f.email.toLowerCase().includes(query));
        const matchesDept = !deptId || f.department_id == deptId;
        return matchesQuery && matchesDept;
    });

    renderFacultyTable(filtered);
}

function renderFacultyTable(faculty) {
    const tbody = document.getElementById("facultyTableBody");
    if (!faculty || faculty.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4"><i class="fa-solid fa-chalkboard fs-3 d-block mb-2"></i>No faculty members found.</td></tr>`;
        return;
    }

    tbody.innerHTML = faculty.map(f => `
        <tr>
            <td><span class="badge bg-light text-dark border font-monospace">${f.faculty_id_code}</span></td>
            <td>
                <div class="fw-semibold">${f.name}</div>
                <div class="text-muted smaller">${f.email}</div>
            </td>
            <td>${f.department_name ? `${f.department_name} (${f.department_code})` : '-'}</td>
            <td><span class="badge bg-primary-subtle text-primary">${f.designation || 'Faculty'}</span></td>
            <td><span class="badge bg-secondary">${f.assigned_subjects_count || 0} Subjects</span></td>
            <td>
                <span class="badge-status ${f.is_active ? 'badge-active' : 'badge-inactive'}">
                    <i class="fa-solid fa-circle small"></i> ${f.is_active ? 'Active' : 'Inactive'}
                </span>
            </td>
            <td class="text-end">
                <button class="btn btn-sm btn-outline-primary me-1" title="Assign Subjects" onclick="openAssignSubjectModal(${f.faculty_id}, '${f.name}')">
                    <i class="fa-solid fa-book-bookmark"></i>
                </button>
            </td>
        </tr>
    `).join("");
}

function openAddFacultyModal() {
    document.getElementById("addFacultyForm").reset();
    new bootstrap.Modal(document.getElementById("addFacultyModal")).show();
}

async function submitAddFaculty(e) {
    e.preventDefault();
    const payload = {
        name: document.getElementById("facName").value.trim(),
        faculty_id_code: document.getElementById("facCode").value.trim(),
        email: document.getElementById("facEmail").value.trim(),
        password: document.getElementById("facPassword").value,
        department_id: document.getElementById("facDept").value,
        designation: document.getElementById("facDesignation").value.trim() || "Assistant Professor",
        qualification: document.getElementById("facQualification").value.trim() || "M.Tech",
        phone: document.getElementById("facPhone").value.trim() || null
    };

    try {
        const res = await SmartEdu.api("/api/admin/faculty", {
            method: "POST",
            body: JSON.stringify(payload)
        });

        if (res && res.success) {
            SmartEdu.showToast("Faculty account created successfully!");
            bootstrap.Modal.getInstance(document.getElementById("addFacultyModal")).hide();
            loadFaculty();
            loadOverviewStats();
        } else {
            alert(res.message || "Failed to create faculty.");
        }
    } catch (err) {
        alert("Error creating faculty account.");
    }
}

async function openAssignSubjectModal(facultyId, name) {
    document.getElementById("assignFacultyId").value = facultyId;
    document.getElementById("assignFacultyName").textContent = `Assigning to: ${name}`;

    // Load subjects for selection
    const subRes = await SmartEdu.api("/api/admin/subjects");
    const select = document.getElementById("assignSubjectSelect");
    select.innerHTML = `<option value="">Choose Subject</option>`;
    if (subRes && subRes.success) {
        subRes.subjects.forEach(s => {
            select.innerHTML += `<option value="${s.id}">${s.code} - ${s.name} (${s.department_code})</option>`;
        });
    }

    new bootstrap.Modal(document.getElementById("assignSubjectModal")).show();
}

async function submitAssignSubject(e) {
    e.preventDefault();
    const facultyId = document.getElementById("assignFacultyId").value;
    const subjectId = document.getElementById("assignSubjectSelect").value;
    const sectionId = document.getElementById("assignSectionSelect").value || null;

    try {
        const res = await SmartEdu.api(`/api/admin/faculty/${facultyId}/assign-subjects`, {
            method: "POST",
            body: JSON.stringify({ subject_ids: [subjectId], section_id: sectionId })
        });
        if (res && res.success) {
            SmartEdu.showToast("Subject assigned to faculty!");
            bootstrap.Modal.getInstance(document.getElementById("assignSubjectModal")).hide();
            loadFaculty();
        }
    } catch (e) {
        alert("Failed to assign subject.");
    }
}

// -------------------------------------------------------------
// 4. DEPARTMENTS
// -------------------------------------------------------------
async function loadDepartments() {
    try {
        const data = await SmartEdu.api("/api/admin/departments");
        const tbody = document.getElementById("departmentTableBody");
        if (data && data.success) {
            tbody.innerHTML = data.departments.map(d => `
                <tr>
                    <td><span class="badge bg-primary-subtle text-primary fw-bold font-monospace">${d.code}</span></td>
                    <td class="fw-semibold">${d.name}</td>
                    <td class="text-muted small">${d.description || '-'}</td>
                    <td><span class="badge bg-light text-dark border">${d.student_count || 0} Students</span></td>
                    <td><span class="badge bg-light text-dark border">${d.faculty_count || 0} Faculty</span></td>
                    <td class="text-end">
                        <button class="btn btn-sm btn-outline-danger" onclick="deleteDepartment(${d.id}, '${d.name}')"><i class="fa-solid fa-trash-can"></i></button>
                    </td>
                </tr>
            `).join("");
        }
    } catch (e) {
        console.error("Departments error:", e);
    }
}

function openAddDepartmentModal() {
    document.getElementById("addDepartmentForm").reset();
    new bootstrap.Modal(document.getElementById("addDepartmentModal")).show();
}

async function submitAddDepartment(e) {
    e.preventDefault();
    const payload = {
        code: document.getElementById("deptCode").value.trim(),
        name: document.getElementById("deptName").value.trim(),
        description: document.getElementById("deptDesc").value.trim()
    };
    const res = await SmartEdu.api("/api/admin/departments", { method: "POST", body: JSON.stringify(payload) });
    if (res && res.success) {
        SmartEdu.showToast("Department created!");
        bootstrap.Modal.getInstance(document.getElementById("addDepartmentModal")).hide();
        loadDepartments();
        loadMetadata();
    } else {
        alert(res.message || "Failed to create department.");
    }
}

async function deleteDepartment(id, name) {
    if (!confirm(`Delete department "${name}"?`)) return;
    const res = await SmartEdu.api(`/api/admin/departments/${id}`, { method: "DELETE" });
    if (res && res.success) {
        SmartEdu.showToast(res.message);
        loadDepartments();
        loadMetadata();
    }
}

// -------------------------------------------------------------
// 5. SUBJECTS
// -------------------------------------------------------------
async function loadSubjects() {
    try {
        const data = await SmartEdu.api("/api/admin/subjects");
        const tbody = document.getElementById("subjectTableBody");
        if (data && data.success) {
            tbody.innerHTML = data.subjects.map(s => `
                <tr>
                    <td><span class="badge bg-light text-dark border font-monospace">${s.code}</span></td>
                    <td class="fw-semibold">${s.name}</td>
                    <td>${s.department_name}</td>
                    <td>${s.semester_name}</td>
                    <td><span class="badge bg-secondary-subtle text-secondary">${s.credits} Credits</span></td>
                    <td><span class="badge bg-info-subtle text-info text-capitalize">${s.type}</span></td>
                    <td class="small text-muted">${s.assigned_faculty_names || '<span class="text-danger">Unassigned</span>'}</td>
                    <td class="text-end">
                        <button class="btn btn-sm btn-outline-danger" onclick="deleteSubject(${s.id}, '${s.name}')"><i class="fa-solid fa-trash-can"></i></button>
                    </td>
                </tr>
            `).join("");
        }
    } catch (e) {
        console.error("Subjects load error:", e);
    }
}

function openAddSubjectModal() {
    document.getElementById("addSubjectForm").reset();
    new bootstrap.Modal(document.getElementById("addSubjectModal")).show();
}

async function submitAddSubject(e) {
    e.preventDefault();
    const payload = {
        code: document.getElementById("subCode").value.trim(),
        name: document.getElementById("subName").value.trim(),
        department_id: document.getElementById("subDept").value,
        semester_id: document.getElementById("subSem").value,
        credits: document.getElementById("subCredits").value,
        type: document.getElementById("subType").value,
        syllabus: document.getElementById("subSyllabus").value.trim()
    };
    const res = await SmartEdu.api("/api/admin/subjects", { method: "POST", body: JSON.stringify(payload) });
    if (res && res.success) {
        SmartEdu.showToast("Subject created!");
        bootstrap.Modal.getInstance(document.getElementById("addSubjectModal")).hide();
        loadSubjects();
        loadOverviewStats();
    } else {
        alert(res.message || "Failed to create subject.");
    }
}

async function deleteSubject(id, name) {
    if (!confirm(`Delete subject "${name}"?`)) return;
    const res = await SmartEdu.api(`/api/admin/subjects/${id}`, { method: "DELETE" });
    if (res && res.success) {
        SmartEdu.showToast(res.message);
        loadSubjects();
    }
}

// -------------------------------------------------------------
// 6. ATTENDANCE MONITORING & ELIGIBILITY THRESHOLD
// -------------------------------------------------------------
let currentEligibilityThreshold = 75;
let eligibilitySaveSeq = 0;

function syncEligibilityUI(threshold) {
    const val = Number(threshold);
    if (!Number.isFinite(val)) return;
    currentEligibilityThreshold = val;
    const input = document.getElementById("attEligibilityInput");
    if (input) {
        input.value = String(val);
        input.defaultValue = String(val);
    }
    document.querySelectorAll(".attThresholdText").forEach(el => {
        el.textContent = String(val);
    });
    const shortageLabel = document.getElementById("overviewShortageLabel");
    if (shortageLabel) {
        shortageLabel.textContent = `Attendance Shortage (< ${val}%)`;
    }
}

function adjustEligibility(delta) {
    const input = document.getElementById("attEligibilityInput");
    if (!input) return;
    const baseVal = Number(input.value);
    let nextVal = (Number.isFinite(baseVal) && baseVal > 0 ? baseVal : currentEligibilityThreshold) + delta;
    if (nextVal < 1) nextVal = 1;
    if (nextVal > 100) nextVal = 100;
    syncEligibilityUI(nextVal);
    saveAttendanceEligibility(nextVal);
}

async function saveAttendanceEligibility(forcedValue = null) {
    const input = document.getElementById("attEligibilityInput");
    if (!input) return;
    const threshold = forcedValue !== null ? Number(forcedValue) : Number(input.value);
    if (!Number.isFinite(threshold) || threshold < 1 || threshold > 100) {
        alert("Please enter a valid percentage between 1 and 100.");
        return;
    }

    const seq = ++eligibilitySaveSeq;
    syncEligibilityUI(threshold);

    try {
        const res = await SmartEdu.api("/api/admin/settings/attendance-eligibility", {
            method: "PUT",
            body: JSON.stringify({ threshold })
        });
        if (seq !== eligibilitySaveSeq) return; // Ignore stale response if user clicked again
        if (res && res.success) {
            syncEligibilityUI(res.threshold);
            SmartEdu.showToast(res.message);
            await loadAttendanceMonitoring();
            await loadOverviewStats();
        } else {
            alert(res?.message || "Failed to update eligibility percentage.");
        }
    } catch (e) {
        if (seq === eligibilitySaveSeq) {
            alert("Server error updating attendance eligibility.");
        }
    }
}

async function loadAttendanceMonitoring() {
    const deptId = document.getElementById("attDeptFilter")?.value || "";
    const dateFrom = document.getElementById("attDateFrom")?.value || "";
    const dateTo = document.getElementById("attDateTo")?.value || "";
    const seqAtStart = eligibilitySaveSeq;

    let url = `/api/admin/attendance/overview?department_id=${deptId}&date_from=${dateFrom}&date_to=${dateTo}`;
    try {
        const data = await SmartEdu.api(url);
        if (seqAtStart !== eligibilitySaveSeq) return; // Ignore stale monitor response if a newer change happened
        const tbody = document.getElementById("attendanceMonitorBody");
        const threshold = data?.eligibilityThreshold ?? currentEligibilityThreshold;
        syncEligibilityUI(threshold);

        if (data && data.success && data.records.length > 0) {
            const total = data.records.length;
            let ineligibleCount = 0;

            tbody.innerHTML = data.records.map(r => {
                const isShortage = Number(r.percentage) < threshold;
                if (isShortage) ineligibleCount++;
                return `
                    <tr class="${isShortage ? 'table-danger' : ''}">
                        <td><span class="badge bg-light text-dark border font-monospace">${r.register_number}</span></td>
                        <td class="fw-semibold">${r.student_name}</td>
                        <td>${r.department_name}</td>
                        <td>${r.total_conducted}</td>
                        <td><span class="badge-status badge-present">${r.present_count}</span></td>
                        <td><span class="badge-status badge-late">${r.late_count}</span></td>
                        <td><span class="badge-status badge-absent">${r.absent_count}</span></td>
                        <td>
                            <strong class="${isShortage ? 'text-danger' : 'text-success'}">${r.percentage}%</strong>
                        </td>
                        <td>
                            ${isShortage ? `<span class="badge bg-danger"><i class="fa-solid fa-triangle-exclamation me-1"></i> Below ${threshold}%</span>` : '<span class="badge bg-success">Eligible</span>'}
                        </td>
                    </tr>
                `;
            }).join("");

            const sumTotal = document.getElementById("attSummaryTotal");
            const sumElig = document.getElementById("attSummaryEligible");
            const sumInelig = document.getElementById("attSummaryIneligible");
            if (sumTotal) sumTotal.textContent = total;
            if (sumElig) sumElig.textContent = total - ineligibleCount;
            if (sumInelig) sumInelig.textContent = ineligibleCount;
        } else {
            tbody.innerHTML = `<tr><td colspan="9" class="text-center text-muted py-4">No attendance records found matching filters.</td></tr>`;
            if (document.getElementById("attSummaryTotal")) document.getElementById("attSummaryTotal").textContent = 0;
            if (document.getElementById("attSummaryEligible")) document.getElementById("attSummaryEligible").textContent = 0;
            if (document.getElementById("attSummaryIneligible")) document.getElementById("attSummaryIneligible").textContent = 0;
        }
    } catch (e) {
        console.error("Attendance monitoring error:", e);
    }
}

// -------------------------------------------------------------
// 7. ACADEMIC CALENDAR
// -------------------------------------------------------------
async function loadCalendar() {
    try {
        const data = await SmartEdu.api("/api/admin/calendar");
        const tbody = document.getElementById("calendarTableBody");
        if (data && data.success && data.events.length > 0) {
            tbody.innerHTML = data.events.map(ev => `
                <tr>
                    <td class="fw-semibold">${ev.title}</td>
                    <td><span class="badge bg-info-subtle text-info text-capitalize">${ev.event_type.replace('_', ' ')}</span></td>
                    <td>${new Date(ev.start_date).toLocaleDateString()}</td>
                    <td>${new Date(ev.end_date).toLocaleDateString()}</td>
                    <td class="text-muted small">${ev.description || '-'}</td>
                    <td class="text-end">
                        <button class="btn btn-sm btn-outline-danger" onclick="deleteCalendarEvent(${ev.id})"><i class="fa-solid fa-trash-can"></i></button>
                    </td>
                </tr>
            `).join("");
        } else {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No calendar events scheduled.</td></tr>`;
        }
    } catch (e) {
        console.error("Calendar error:", e);
    }
}

function openAddCalendarModal() {
    document.getElementById("addCalendarForm").reset();
    new bootstrap.Modal(document.getElementById("addCalendarModal")).show();
}

async function submitAddCalendar(e) {
    e.preventDefault();
    const payload = {
        title: document.getElementById("calTitle").value.trim(),
        event_type: document.getElementById("calType").value,
        start_date: document.getElementById("calStartDate").value,
        end_date: document.getElementById("calEndDate").value,
        description: document.getElementById("calDesc").value.trim()
    };
    const res = await SmartEdu.api("/api/admin/calendar", { method: "POST", body: JSON.stringify(payload) });
    if (res && res.success) {
        SmartEdu.showToast("Calendar event saved!");
        bootstrap.Modal.getInstance(document.getElementById("addCalendarModal")).hide();
        loadCalendar();
    }
}

async function deleteCalendarEvent(id) {
    if (!confirm("Remove this event from calendar?")) return;
    const res = await SmartEdu.api(`/api/admin/calendar/${id}`, { method: "DELETE" });
    if (res && res.success) {
        SmartEdu.showToast(res.message);
        loadCalendar();
    }
}

// -------------------------------------------------------------
// 8. ANNOUNCEMENTS
// -------------------------------------------------------------
async function loadAnnouncements() {
    try {
        const data = await SmartEdu.api("/api/admin/announcements");
        const container = document.getElementById("announcementsList");
        if (data && data.success && data.announcements.length > 0) {
            container.innerHTML = data.announcements.map(a => `
                <div class="card mb-3 border">
                    <div class="card-body">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <h5 class="card-title fw-bold text-primary mb-0">${a.title}</h5>
                            <span class="badge bg-secondary-subtle text-secondary text-uppercase">${a.target_role}</span>
                        </div>
                        <p class="card-text text-dark">${a.content}</p>
                        <div class="d-flex justify-content-between text-muted smaller">
                            <span><i class="fa-regular fa-user me-1"></i> Posted by ${a.author_name}</span>
                            <span><i class="fa-regular fa-clock me-1"></i> ${new Date(a.created_at).toLocaleString()}</span>
                        </div>
                    </div>
                </div>
            `).join("");
        } else {
            container.innerHTML = `<div class="text-center text-muted py-4">No announcements published yet.</div>`;
        }
    } catch (e) {
        console.error("Announcements load error:", e);
    }
}

function openAddAnnouncementModal() {
    document.getElementById("addAnnouncementForm").reset();
    new bootstrap.Modal(document.getElementById("addAnnouncementModal")).show();
}

async function submitAddAnnouncement(e) {
    e.preventDefault();
    const payload = {
        title: document.getElementById("annTitle").value.trim(),
        target_role: document.getElementById("annTarget").value,
        content: document.getElementById("annContent").value.trim()
    };
    const res = await SmartEdu.api("/api/admin/announcements", { method: "POST", body: JSON.stringify(payload) });
    if (res && res.success) {
        SmartEdu.showToast("Announcement published & broadcasted!");
        bootstrap.Modal.getInstance(document.getElementById("addAnnouncementModal")).hide();
        loadAnnouncements();
    }
}

// -------------------------------------------------------------
// 9. ACTIVITY LOGS
// -------------------------------------------------------------
async function loadActivityLogs() {
    try {
        const data = await SmartEdu.api("/api/admin/dashboard-stats");
        const tbody = document.getElementById("activityLogsBody");
        if (data && data.success && data.recentLogs) {
            tbody.innerHTML = data.recentLogs.map(l => `
                <tr>
                    <td>#${l.id}</td>
                    <td class="fw-semibold">${l.user_name || 'System'}</td>
                    <td><span class="badge bg-secondary-subtle text-secondary">${(l.role || 'sys').toUpperCase()}</span></td>
                    <td><code class="text-primary">${l.action}</code></td>
                    <td class="text-muted small">${l.details || '-'}</td>
                    <td><span class="text-muted font-monospace small">127.0.0.1</span></td>
                    <td class="text-muted smaller">${new Date(l.created_at).toLocaleString()}</td>
                </tr>
            `).join("");
        }
    } catch (e) {
        console.error("Activity logs error:", e);
    }
}

// -------------------------------------------------------------
// 10. CHANGE PASSWORD
// -------------------------------------------------------------
async function submitChangePassword(e) {
    e.preventDefault();
    const currentPassword = document.getElementById("curPassword").value;
    const newPassword = document.getElementById("newPassword").value;

    try {
        const res = await SmartEdu.api("/api/auth/change-password", {
            method: "POST",
            body: JSON.stringify({ currentPassword, newPassword })
        });
        if (res && res.success) {
            SmartEdu.showToast("Password updated successfully!");
            bootstrap.Modal.getInstance(document.getElementById("changePasswordModal")).hide();
        } else {
            alert(res.message || "Failed to update password.");
        }
    } catch (err) {
        alert("Server error updating password.");
    }
}

// -------------------------------------------------------------
// 11. MENTOR ASSIGNMENTS (ADMIN ASSIGNS STUDENTS TO FACULTY)
// -------------------------------------------------------------
async function loadMentorAssignments() {
    const deptId = document.getElementById("mentorDeptFilter")?.value || "";
    const facId = document.getElementById("mentorFacultyFilter")?.value || "";

    try {
        const res = await SmartEdu.api(`/api/admin/mentors?department_id=${deptId}&faculty_id=${facId}`);
        if (!res || !res.success) return;

        cachedMentorAssignments = res.assignments || [];
        cachedMentorFaculty = res.facultyWorkload || [];

        // Populate faculty filter dropdown (keeping selected value)
        const facFilter = document.getElementById("mentorFacultyFilter");
        if (facFilter) {
            const prevFac = facFilter.value;
            facFilter.innerHTML = `<option value="">All Faculty Mentors</option>`;
            cachedMentorFaculty
                .filter(f => !deptId || f.department_id == deptId)
                .forEach(f => {
                    facFilter.innerHTML += `<option value="${f.faculty_id}">${f.faculty_name} (${f.department_code}) - ${f.mentee_count} mentees</option>`;
                });
            if (prevFac) facFilter.value = prevFac;
        }

        // Render workload pills
        const pillsEl = document.getElementById("mentorWorkloadPills");
        if (pillsEl) {
            const visibleFacs = cachedMentorFaculty.filter(f => !deptId || f.department_id == deptId);
            pillsEl.innerHTML = visibleFacs.map(f => `
                <span class="badge bg-white text-dark border px-2 py-1">
                    <i class="fa-solid fa-user-tie text-primary me-1"></i>
                    ${f.faculty_name} (${f.department_code}):
                    <strong class="text-primary ms-1">${f.mentee_count}</strong>
                </span>
            `).join("");
        }

        filterMentorTable();
    } catch (e) {
        console.error("Load mentor assignments error:", e);
    }
}

function filterMentorTable() {
    const q = (document.getElementById("mentorSearchInput")?.value || "").trim().toLowerCase();
    const filtered = cachedMentorAssignments.filter(a =>
        !q ||
        (a.student_name && a.student_name.toLowerCase().includes(q)) ||
        (a.register_number && a.register_number.toLowerCase().includes(q)) ||
        (a.faculty_name && a.faculty_name.toLowerCase().includes(q))
    );
    renderMentorTable(filtered);
}

function renderMentorTable(rows) {
    const tbody = document.getElementById("mentorTableBody");
    if (!tbody) return;

    if (!rows || rows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No student-mentor records match your filters.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows.map(r => `
        <tr>
            <td><span class="badge bg-light text-dark border font-monospace">${r.register_number}</span></td>
            <td>
                <div class="fw-semibold">${r.student_name}</div>
                <div class="smaller text-muted">${r.student_email}</div>
            </td>
            <td>${r.department_code || '-'} ${r.section_name ? `<span class="badge bg-secondary-subtle text-secondary ms-1">Sec ${r.section_name}</span>` : ''}</td>
            <td>
                ${r.faculty_name
                    ? `<div class="fw-semibold text-primary"><i class="fa-solid fa-user-tie me-1"></i>${r.faculty_name}</div>
                       <div class="smaller text-muted">${r.faculty_id_code || ''}</div>`
                    : `<span class="badge bg-warning-subtle text-warning">No Mentor Assigned</span>`}
            </td>
            <td class="small text-muted">${r.notes || '-'}</td>
            <td class="text-end text-nowrap">
                <button class="btn btn-sm btn-outline-primary me-1" onclick="openAssignMentorModal(${r.student_id}, ${r.department_id || 'null'})">
                    <i class="fa-solid fa-pen me-1"></i> ${r.faculty_id ? 'Reassign' : 'Assign'}
                </button>
                ${r.faculty_id ? `
                    <button class="btn btn-sm btn-outline-danger" title="Unassign Mentor" onclick="unassignMentor(${r.student_id}, '${r.student_name}')">
                        <i class="fa-solid fa-link-slash"></i>
                    </button>
                ` : ''}
            </td>
        </tr>
    `).join("");
}

async function openAssignMentorModal(preselectedStudentId = null, preselectedDeptId = null) {
    document.getElementById("assignMentorForm").reset();

    // Ensure fresh mentor & workload data is available
    const res = await SmartEdu.api("/api/admin/mentors");
    if (res && res.success) {
        cachedMentorAssignments = res.assignments || [];
        cachedMentorFaculty = res.facultyWorkload || [];
    }

    const deptSelect = document.getElementById("assignMentorDept");
    if (deptSelect) {
        deptSelect.value = preselectedDeptId ? String(preselectedDeptId) : "";
    }

    filterAssignMentorOptions(preselectedStudentId);
    new bootstrap.Modal(document.getElementById("assignMentorModal")).show();
}

function filterAssignMentorOptions(preselectedStudentId = null) {
    const deptId = document.getElementById("assignMentorDept")?.value || "";
    const studSelect = document.getElementById("assignMentorStudent");
    const facSelect = document.getElementById("assignMentorFaculty");
    if (!studSelect || !facSelect) return;

    const filteredStudents = cachedMentorAssignments.filter(s => !deptId || s.department_id == deptId);
    studSelect.innerHTML = `<option value="">Select Student</option>` + filteredStudents.map(s => `
        <option value="${s.student_id}">${s.register_number} - ${s.student_name} (${s.department_code}) ${s.faculty_name ? '[Mentor: ' + s.faculty_name + ']' : '[Unassigned]'}</option>
    `).join("");

    if (preselectedStudentId) {
        studSelect.value = String(preselectedStudentId);
    }

    const filteredFaculty = cachedMentorFaculty.filter(f => !deptId || f.department_id == deptId);
    facSelect.innerHTML = `<option value="">Select Faculty Mentor</option>` + filteredFaculty.map(f => `
        <option value="${f.faculty_id}">${f.faculty_name} (${f.faculty_id_code} • ${f.department_code}) - ${f.mentee_count} mentees</option>
    `).join("");
}

async function submitAssignMentor(e) {
    e.preventDefault();
    const studentId = document.getElementById("assignMentorStudent").value;
    const facultyId = document.getElementById("assignMentorFaculty").value;
    const notes = document.getElementById("assignMentorNotes").value.trim();

    if (!studentId || !facultyId) {
        alert("Please select both a student and a faculty mentor.");
        return;
    }

    try {
        const res = await SmartEdu.api("/api/admin/mentors/assign", {
            method: "POST",
            body: JSON.stringify({ student_id: Number(studentId), faculty_id: Number(facultyId), notes })
        });

        if (res && res.success) {
            SmartEdu.showToast(res.message);
            bootstrap.Modal.getInstance(document.getElementById("assignMentorModal")).hide();
            loadMentorAssignments();
            if (document.getElementById("tab-students")?.classList.contains("active")) {
                loadStudents();
            }
        } else {
            alert(res?.message || "Failed to assign mentor.");
        }
    } catch (err) {
        alert("Server error assigning mentor.");
    }
}

async function unassignMentor(studentId, studentName) {
    if (!confirm(`Remove faculty mentor assignment for "${studentName}"?`)) return;
    try {
        const res = await SmartEdu.api(`/api/admin/mentors/${studentId}`, { method: "DELETE" });
        if (res && res.success) {
            SmartEdu.showToast(res.message);
            loadMentorAssignments();
        } else {
            alert(res?.message || "Failed to unassign mentor.");
        }
    } catch (e) {
        alert("Server error removing mentor assignment.");
    }
}
