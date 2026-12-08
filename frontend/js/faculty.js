/**
 * SmartEdu Faculty Dashboard Controller
 */

let myAssignedSubjects = [];
let currentRoster = [];
let cachedMentees = [];
let facultyEligibilityThreshold = 75;

function switchFacultyTab(tabName, clickedBtn) {
    document.querySelectorAll(".module-tab-content").forEach(tab => tab.classList.remove("active"));
    const target = document.getElementById(`tab-${tabName}`);
    if (target) target.classList.add("active");

    if (clickedBtn) {
        document.querySelectorAll(".nav-link-custom").forEach(btn => btn.classList.remove("active"));
        clickedBtn.classList.add("active");
    }

    const titles = {
        overview: "Faculty Teaching Dashboard",
        subjects: "My Assigned Subjects",
        attendance: "Take Class Attendance",
        assignments: "Assignments & Submissions Review",
        curriculum: "Curriculum & Syllabus Progress",
        materials: "Course Study Materials & Notes",
        marks: "Internal Assessment Marks",
        corrections: "Attendance Correction Requests",
        mentees: "My Assigned Mentees (Mentor View)"
    };
    document.getElementById("currentFacultySectionTitle").textContent = titles[tabName] || "Faculty Portal";

    if (tabName === "subjects") renderSubjectsGrid();
    else if (tabName === "attendance") {
        if (!document.getElementById("attSessionDate").value) {
            document.getElementById("attSessionDate").value = new Date().toISOString().split("T")[0];
        }
        loadStudentRoster();
    }
    else if (tabName === "assignments") loadAssignments();
    else if (tabName === "curriculum") loadCurriculumUnits();
    else if (tabName === "materials") loadStudyMaterials();
    else if (tabName === "marks") loadInternalMarks();
    else if (tabName === "corrections") loadCorrectionRequests();
    else if (tabName === "mentees") loadMyMentees();
}

document.addEventListener("DOMContentLoaded", async () => {
    const user = await SmartEdu.initAuth("faculty");
    if (!user) return;

    await loadFacultyOverview();
    await loadMySubjects();
});

// -------------------------------------------------------------
// 1. OVERVIEW & SCHEDULE
// -------------------------------------------------------------
async function loadFacultyOverview() {
    try {
        const data = await SmartEdu.api("/api/faculty/dashboard-stats");
        if (!data || !data.success) return;

        const { stats, todayClasses } = data;
        document.getElementById("fac-stat-subjects").textContent = stats.totalSubjects;
        document.getElementById("fac-stat-students").textContent = stats.totalStudents;
        document.getElementById("fac-stat-pending-evals").textContent = stats.pendingEvaluations;
        document.getElementById("fac-stat-pending-corrections").textContent = stats.pendingCorrections;

        const mCount = stats.menteesCount || 0;
        const navBadge = document.getElementById("fac-nav-mentees-badge");
        const quickCount = document.getElementById("fac-quick-mentees-count");
        if (navBadge) navBadge.textContent = mCount;
        if (quickCount) quickCount.textContent = mCount;

        // Render today's classes
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        document.getElementById("todayDayBadge").textContent = days[new Date().getDay()];

        const scheduleContainer = document.getElementById("todayScheduleContainer");
        if (todayClasses && todayClasses.length > 0) {
            scheduleContainer.innerHTML = todayClasses.map(c => `
                <div class="d-flex align-items-center justify-content-between p-3 border rounded mb-2 bg-light">
                    <div class="d-flex align-items-center gap-3">
                        <div class="bg-primary text-white rounded p-2 text-center" style="min-width: 65px;">
                            <small class="d-block text-uppercase fw-bold" style="font-size: 0.65rem;">Class</small>
                            <span class="fw-bold">${c.start_time.substring(0, 5)}</span>
                        </div>
                        <div>
                            <div class="fw-bold text-dark">${c.subject_name} (${c.subject_code})</div>
                            <small class="text-muted"><i class="fa-solid fa-location-dot me-1"></i> ${c.classroom || 'Room 101'} | ${c.department_name || 'Dept'}</small>
                        </div>
                    </div>
                    <button class="btn btn-sm btn-primary-custom" onclick="quickTakeAttendance(${c.subject_id})">
                        <i class="fa-solid fa-clipboard-user me-1"></i> Take Attendance
                    </button>
                </div>
            `).join("");
        } else {
            scheduleContainer.innerHTML = `<div class="text-center text-muted py-4"><i class="fa-solid fa-mug-hot fs-3 d-block mb-2"></i>No classes scheduled for today. Enjoy your day!</div>`;
        }

    } catch (e) {
        console.error("Faculty overview error:", e);
    }
}

// -------------------------------------------------------------
// 2. ASSIGNED SUBJECTS
// -------------------------------------------------------------
async function loadMySubjects() {
    try {
        const data = await SmartEdu.api("/api/faculty/my-subjects");
        if (data && data.success) {
            myAssignedSubjects = data.subjects;
            populateFacultySubjectDropdowns();
            renderSubjectsGrid();
        }
    } catch (e) {
        console.error("Load assigned subjects error:", e);
    }
}

function populateFacultySubjectDropdowns() {
    const selects = [
        document.getElementById("attSubjectSelect"),
        document.getElementById("asgSubject"),
        document.getElementById("curriculumSubjectSelect"),
        document.getElementById("matSubject"),
        document.getElementById("marksSubjectSelect"),
        document.getElementById("marksModalSubject")
    ];

    selects.forEach(select => {
        if (!select) return;
        const currentVal = select.value;
        select.innerHTML = "";
        myAssignedSubjects.forEach(s => {
            select.innerHTML += `<option value="${s.id}">${s.code} - ${s.name} (${s.department_code || 'Dept'})</option>`;
        });
        if (currentVal) select.value = currentVal;
    });
}

function renderSubjectsGrid() {
    const grid = document.getElementById("facultySubjectsGrid");
    if (!grid) return;

    if (myAssignedSubjects.length === 0) {
        grid.innerHTML = `<div class="col-12 text-center text-muted py-4">No subjects currently assigned. Contact administrator.</div>`;
        return;
    }

    grid.innerHTML = myAssignedSubjects.map(s => `
        <div class="col-md-6 col-lg-4">
            <div class="card h-100 border shadow-sm">
                <div class="card-body">
                    <div class="d-flex justify-content-between align-items-start mb-2">
                        <span class="badge bg-primary-subtle text-primary font-monospace">${s.code}</span>
                        <span class="badge bg-secondary-subtle text-secondary">${s.credits} Credits</span>
                    </div>
                    <h5 class="fw-bold text-dark mb-1">${s.name}</h5>
                    <p class="text-muted smaller mb-3">${s.department_name || 'Engineering'} | ${s.semester_name || 'Semester 5'}</p>
                    <div class="d-flex justify-content-between align-items-center border-top pt-2 mt-auto">
                        <span class="small text-muted"><i class="fa-solid fa-users me-1"></i> ${s.enrolled_students_count || 0} Students</span>
                        <button class="btn btn-sm btn-outline-primary" onclick="quickTakeAttendance(${s.id})">Take Attendance</button>
                    </div>
                </div>
            </div>
        </div>
    `).join("");
}

function quickTakeAttendance(subjectId) {
    switchFacultyTab("attendance");
    const select = document.getElementById("attSubjectSelect");
    if (select) {
        select.value = subjectId;
        loadStudentRoster();
    }
}

// -------------------------------------------------------------
// 3. ATTENDANCE MANAGEMENT (P/L/A)
// -------------------------------------------------------------
async function loadStudentRoster() {
    const subjectId = document.getElementById("attSubjectSelect").value;
    const date = document.getElementById("attSessionDate").value || new Date().toISOString().split("T")[0];
    const tbody = document.getElementById("attendanceRosterBody");

    if (!subjectId) return;

    tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">Loading student roster...</td></tr>`;

    try {
        // Fetch enrolled students
        const stRes = await SmartEdu.api(`/api/faculty/subjects/${subjectId}/students`);
        // Fetch existing attendance for this date
        const histRes = await SmartEdu.api(`/api/faculty/attendance/history?subject_id=${subjectId}&date=${date}`);

        if (stRes && stRes.success) {
            if (stRes.eligibilityThreshold !== undefined) {
                facultyEligibilityThreshold = Number(stRes.eligibilityThreshold) || 75;
            }
            const existingMap = {};
            if (histRes && histRes.success) {
                histRes.history.forEach(h => {
                    existingMap[h.student_id] = { status: h.status, remarks: h.remarks };
                });
            }

            currentRoster = stRes.students.map(st => {
                const existing = existingMap[st.student_id];
                return {
                    student_id: st.student_id,
                    register_number: st.register_number,
                    student_name: st.student_name,
                    attendance_percentage: st.attendance_percentage,
                    status: existing ? existing.status : 'P', // Default to Present
                    remarks: existing ? existing.remarks : ''
                };
            });

            renderRosterTable();
        }
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-danger py-4">Failed to load roster.</td></tr>`;
    }
}

function renderRosterTable() {
    const tbody = document.getElementById("attendanceRosterBody");
    if (currentRoster.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No students enrolled in this subject.</td></tr>`;
        return;
    }

    tbody.innerHTML = currentRoster.map((st, idx) => `
        <tr>
            <td><span class="badge bg-light text-dark border font-monospace">${st.register_number}</span></td>
            <td class="fw-semibold">${st.student_name}</td>
            <td>
                <span class="fw-bold ${(st.attendance_percentage || 0) < facultyEligibilityThreshold ? 'text-danger' : 'text-success'}">
                    ${st.attendance_percentage !== null ? st.attendance_percentage + '%' : '100%'}
                </span>
            </td>
            <td class="text-center">
                <div class="btn-group btn-group-sm" role="group">
                    <button type="button" class="btn ${st.status === 'P' ? 'btn-success fw-bold' : 'btn-outline-secondary'}" onclick="setStudentStatus(${idx}, 'P')">
                        <i class="fa-solid fa-check"></i> Present
                    </button>
                    <button type="button" class="btn ${st.status === 'L' ? 'btn-warning text-dark fw-bold' : 'btn-outline-secondary'}" onclick="setStudentStatus(${idx}, 'L')">
                        <i class="fa-solid fa-clock"></i> Late
                    </button>
                    <button type="button" class="btn ${st.status === 'A' ? 'btn-danger fw-bold' : 'btn-outline-secondary'}" onclick="setStudentStatus(${idx}, 'A')">
                        <i class="fa-solid fa-xmark"></i> Absent
                    </button>
                </div>
            </td>
            <td>
                <input type="text" class="form-control form-control-sm" placeholder="Optional remark" value="${st.remarks || ''}" onchange="updateStudentRemark(${idx}, this.value)">
            </td>
        </tr>
    `).join("");
}

function setStudentStatus(index, status) {
    if (currentRoster[index]) {
        currentRoster[index].status = status;
        renderRosterTable();
    }
}

function updateStudentRemark(index, val) {
    if (currentRoster[index]) {
        currentRoster[index].remarks = val;
    }
}

function markAllPresent() {
    currentRoster.forEach(st => st.status = 'P');
    renderRosterTable();
    SmartEdu.showToast("All students set to Present.");
}

async function saveAttendance() {
    const subjectId = document.getElementById("attSubjectSelect").value;
    const date = document.getElementById("attSessionDate").value;

    if (!subjectId || !date || currentRoster.length === 0) {
        alert("Please load a student roster before saving.");
        return;
    }

    const payload = {
        subject_id: subjectId,
        date,
        records: currentRoster.map(st => ({
            student_id: st.student_id,
            status: st.status,
            remarks: st.remarks
        }))
    };

    try {
        const res = await SmartEdu.api("/api/faculty/attendance/save", {
            method: "POST",
            body: JSON.stringify(payload)
        });

        if (res && res.success) {
            SmartEdu.showToast(res.message);
            loadStudentRoster(); // refresh percentages
        } else {
            alert(res.message || "Failed to save attendance.");
        }
    } catch (e) {
        alert("Server error saving attendance.");
    }
}

// -------------------------------------------------------------
// 4. ASSIGNMENTS
// -------------------------------------------------------------
async function loadAssignments() {
    try {
        const data = await SmartEdu.api("/api/faculty/assignments");
        const tbody = document.getElementById("facultyAssignmentsBody");
        if (data && data.success && data.assignments.length > 0) {
            tbody.innerHTML = data.assignments.map(a => `
                <tr>
                    <td><span class="badge bg-primary-subtle text-primary">${a.subject_code}</span></td>
                    <td class="fw-semibold">${a.title}</td>
                    <td><small class="text-muted">${new Date(a.deadline).toLocaleString()}</small></td>
                    <td><span class="badge bg-light text-dark border">${a.max_marks} pts</span></td>
                    <td>
                        <span class="badge bg-success-subtle text-success">${a.total_submissions || 0} Submissions</span>
                    </td>
                    <td class="text-end">
                        <button class="btn btn-sm btn-outline-primary" onclick="viewSubmissions(${a.id}, '${a.title}')">
                            <i class="fa-solid fa-list-check me-1"></i> Review Submissions
                        </button>
                    </td>
                </tr>
            `).join("");
        } else {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No assignments published yet.</td></tr>`;
        }
    } catch (e) {
        console.error("Assignments error:", e);
    }
}

function openCreateAssignmentModal() {
    document.getElementById("createAssignmentForm").reset();
    new bootstrap.Modal(document.getElementById("createAssignmentModal")).show();
}

async function submitCreateAssignment(e) {
    e.preventDefault();
    const formData = new FormData();
    formData.append("title", document.getElementById("asgTitle").value.trim());
    formData.append("subject_id", document.getElementById("asgSubject").value);
    formData.append("deadline", document.getElementById("asgDeadline").value);
    formData.append("max_marks", document.getElementById("asgMaxMarks").value);
    formData.append("description", document.getElementById("asgDesc").value.trim());

    const fileInput = document.getElementById("asgAttachment");
    if (fileInput.files.length) {
        formData.append("attachment", fileInput.files[0]);
    }

    try {
        const res = await SmartEdu.api("/api/faculty/assignments", {
            method: "POST",
            body: formData
        });

        if (res && res.success) {
            SmartEdu.showToast("Assignment published!");
            bootstrap.Modal.getInstance(document.getElementById("createAssignmentModal")).hide();
            loadAssignments();
        } else {
            alert(res.message || "Failed to create assignment.");
        }
    } catch (err) {
        alert("Server error creating assignment.");
    }
}

async function viewSubmissions(assignmentId, title) {
    try {
        const res = await SmartEdu.api(`/api/faculty/assignments/${assignmentId}/submissions`);
        const tbody = document.getElementById("submissionsTableBody");

        if (res && res.success && res.submissions.length > 0) {
            tbody.innerHTML = res.submissions.map(sub => `
                <tr>
                    <td><span class="badge bg-light text-dark border font-monospace">${sub.register_number}</span></td>
                    <td class="fw-semibold">${sub.student_name}</td>
                    <td class="small text-muted">${new Date(sub.submitted_at).toLocaleString()}</td>
                    <td>
                        ${sub.file_url ? `<a href="${sub.file_url}" target="_blank" class="btn btn-sm btn-outline-primary py-0"><i class="fa-solid fa-download me-1"></i> Download File</a>` : ''}
                        ${sub.submission_text ? `<div class="small text-muted mt-1 p-2 bg-light rounded">${sub.submission_text}</div>` : ''}
                    </td>
                    <td>
                        <span class="badge bg-${sub.status === 'evaluated' ? 'success' : (sub.status === 'late' ? 'danger' : 'warning')} text-capitalize">
                            ${sub.status}
                        </span>
                    </td>
                    <td style="width: 120px;">
                        <input type="number" id="subMarks_${sub.id}" class="form-control form-control-sm" value="${sub.marks_obtained !== null ? sub.marks_obtained : ''}" placeholder="Score">
                    </td>
                    <td>
                        <input type="text" id="subFeedback_${sub.id}" class="form-control form-control-sm" value="${sub.feedback || ''}" placeholder="Remarks">
                    </td>
                    <td>
                        <button class="btn btn-sm btn-success" onclick="evaluateSubmission(${sub.id})">Save Grade</button>
                    </td>
                </tr>
            `).join("");
        } else {
            tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted py-4">No submissions received yet for this assignment.</td></tr>`;
        }

        new bootstrap.Modal(document.getElementById("submissionsModal")).show();
    } catch (e) {
        alert("Failed to load submissions.");
    }
}

async function evaluateSubmission(submissionId) {
    const marks = document.getElementById(`subMarks_${submissionId}`).value;
    const feedback = document.getElementById(`subFeedback_${submissionId}`).value.trim();

    if (marks === "") {
        alert("Please enter a numeric score.");
        return;
    }

    try {
        const res = await SmartEdu.api(`/api/faculty/submissions/${submissionId}/evaluate`, {
            method: "POST",
            body: JSON.stringify({ marks_obtained: parseFloat(marks), feedback })
        });

        if (res && res.success) {
            SmartEdu.showToast("Evaluation saved and student notified!");
        } else {
            alert(res.message || "Failed to save evaluation.");
        }
    } catch (e) {
        alert("Server error evaluating submission.");
    }
}

// -------------------------------------------------------------
// 6. CURRICULUM
// -------------------------------------------------------------
async function loadCurriculumUnits() {
    const subjectId = document.getElementById("curriculumSubjectSelect")?.value;
    const container = document.getElementById("curriculumUnitsContainer");
    if (!subjectId) return;

    container.innerHTML = `<div class="text-center text-muted py-4">Loading curriculum...</div>`;

    try {
        const data = await SmartEdu.api(`/api/faculty/curriculum/${subjectId}`);
        if (data && data.success && data.units.length > 0) {
            container.innerHTML = data.units.map(u => {
                const totalTopics = u.topics?.length || 0;
                const completedTopics = u.topics?.filter(t => t.is_completed)?.length || 0;
                const pct = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;

                return `
                    <div class="card mb-3 border">
                        <div class="card-header bg-light d-flex justify-content-between align-items-center">
                            <span class="fw-bold">Unit ${u.unit_number}: ${u.unit_title}</span>
                            <div class="d-flex align-items-center gap-2">
                                <span class="badge bg-primary">${pct}% Completed</span>
                                <button class="btn btn-sm btn-outline-primary py-0" onclick="promptAddTopic(${u.id})"><i class="fa-solid fa-plus"></i> Add Topic</button>
                            </div>
                        </div>
                        <div class="card-body">
                            <p class="small text-muted mb-2">${u.description || ''}</p>
                            <ul class="list-group list-group-flush">
                                ${u.topics && u.topics.length > 0 ? u.topics.map(t => `
                                    <li class="list-group-item d-flex justify-content-between align-items-center py-2">
                                        <div class="form-check">
                                            <input class="form-check-input" type="checkbox" id="topicCheck_${t.id}" ${t.is_completed ? 'checked' : ''} onchange="toggleTopicCompletion(${t.id}, this.checked)">
                                            <label class="form-check-label ${t.is_completed ? 'text-decoration-line-through text-muted' : 'fw-medium'}" for="topicCheck_${t.id}">
                                                ${t.topic_name}
                                            </label>
                                        </div>
                                        <small class="text-muted smaller">${t.is_completed ? 'Completed' : 'Pending'}</small>
                                    </li>
                                `).join("") : `<li class="list-group-item text-muted small">No topics added under this unit yet.</li>`}
                            </ul>
                        </div>
                    </div>
                `;
            }).join("");
        } else {
            container.innerHTML = `
                <div class="text-center text-muted py-4">
                    <p>No syllabus units added yet for this subject.</p>
                    <button class="btn btn-sm btn-primary-custom" onclick="openAddUnitModal()"><i class="fa-solid fa-plus me-1"></i> Add First Unit</button>
                </div>
            `;
        }
    } catch (e) {
        container.innerHTML = `<div class="text-center text-danger py-4">Failed to load curriculum.</div>`;
    }
}

async function toggleTopicCompletion(topicId, isCompleted) {
    try {
        const res = await SmartEdu.api(`/api/faculty/curriculum/topics/${topicId}/toggle`, {
            method: "PATCH",
            body: JSON.stringify({ is_completed: isCompleted })
        });
        if (res && res.success) {
            SmartEdu.showToast("Topic status updated!");
            loadCurriculumUnits();
        }
    } catch (e) {
        alert("Failed to update topic status.");
    }
}

async function promptAddTopic(unitId) {
    const topicName = prompt("Enter topic name to add to this unit:");
    if (!topicName || !topicName.trim()) return;

    try {
        const res = await SmartEdu.api("/api/faculty/curriculum/topics", {
            method: "POST",
            body: JSON.stringify({ curriculum_id: unitId, topic_name: topicName.trim() })
        });
        if (res && res.success) {
            SmartEdu.showToast("Topic added!");
            loadCurriculumUnits();
        }
    } catch (e) {
        alert("Failed to add topic.");
    }
}

function openAddUnitModal() {
    const subjectId = document.getElementById("curriculumSubjectSelect")?.value;
    const unitNo = prompt("Enter Unit Number (e.g. 1, 2, 3):");
    if (!unitNo) return;
    const unitTitle = prompt("Enter Unit Title:");
    if (!unitTitle) return;

    SmartEdu.api("/api/faculty/curriculum/units", {
        method: "POST",
        body: JSON.stringify({ subject_id: subjectId, unit_number: parseInt(unitNo), unit_title: unitTitle.trim() })
    }).then(res => {
        if (res && res.success) {
            SmartEdu.showToast("Unit created!");
            loadCurriculumUnits();
        }
    });
}

// -------------------------------------------------------------
// 7. STUDY MATERIALS
// -------------------------------------------------------------
async function loadStudyMaterials() {
    try {
        const data = await SmartEdu.api("/api/faculty/study-materials");
        const tbody = document.getElementById("materialsTableBody");
        if (data && data.success && data.materials.length > 0) {
            tbody.innerHTML = data.materials.map(m => `
                <tr>
                    <td><span class="badge bg-primary-subtle text-primary">${m.subject_code}</span></td>
                    <td class="fw-semibold">${m.title}</td>
                    <td><span class="badge bg-light text-dark border">${m.file_type ? m.file_type.split('/')[1] : 'Doc'}</span></td>
                    <td><small class="text-muted">${m.file_size || '-'}</small></td>
                    <td><small class="text-muted">${new Date(m.created_at).toLocaleDateString()}</small></td>
                    <td class="text-end">
                        <a href="${m.file_url}" target="_blank" class="btn btn-sm btn-outline-primary me-1"><i class="fa-solid fa-download"></i></a>
                        <button class="btn btn-sm btn-outline-danger" onclick="deleteStudyMaterial(${m.id})"><i class="fa-solid fa-trash-can"></i></button>
                    </td>
                </tr>
            `).join("");
        } else {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No study materials uploaded yet.</td></tr>`;
        }
    } catch (e) {
        console.error("Materials error:", e);
    }
}

function openUploadMaterialModal() {
    document.getElementById("uploadMaterialForm").reset();
    new bootstrap.Modal(document.getElementById("uploadMaterialModal")).show();
}

async function submitUploadMaterial(e) {
    e.preventDefault();
    const formData = new FormData();
    formData.append("title", document.getElementById("matTitle").value.trim());
    formData.append("subject_id", document.getElementById("matSubject").value);
    formData.append("description", document.getElementById("matDesc").value.trim());
    formData.append("file", document.getElementById("matFile").files[0]);

    try {
        const res = await SmartEdu.api("/api/faculty/study-materials", {
            method: "POST",
            body: formData
        });

        if (res && res.success) {
            SmartEdu.showToast("Study material uploaded!");
            bootstrap.Modal.getInstance(document.getElementById("uploadMaterialModal")).hide();
            loadStudyMaterials();
        } else {
            alert(res.message || "Failed to upload file.");
        }
    } catch (err) {
        alert("Server error uploading material.");
    }
}

async function deleteStudyMaterial(id) {
    if (!confirm("Delete this study material?")) return;
    try {
        const res = await SmartEdu.api(`/api/faculty/study-materials/${id}`, { method: "DELETE" });
        if (res && res.success) {
            SmartEdu.showToast("Material removed.");
            loadStudyMaterials();
        }
    } catch (e) {
        alert("Failed to delete material.");
    }
}

// -------------------------------------------------------------
// 8. INTERNAL MARKS
// -------------------------------------------------------------
async function loadInternalMarks() {
    const subjectId = document.getElementById("marksSubjectSelect")?.value;
    const tbody = document.getElementById("internalMarksTableBody");
    if (!subjectId) return;

    tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">Loading marks...</td></tr>`;

    try {
        const data = await SmartEdu.api(`/api/faculty/internal-marks?subject_id=${subjectId}`);
        if (data && data.success && data.marks.length > 0) {
            tbody.innerHTML = data.marks.map(m => `
                <tr>
                    <td><span class="badge bg-light text-dark border font-monospace">${m.register_number}</span></td>
                    <td class="fw-semibold">${m.student_name}</td>
                    <td><span class="badge bg-info-subtle text-info">${m.exam_type}</span></td>
                    <td class="fw-bold text-primary">${m.marks_obtained}</td>
                    <td>${m.max_marks}</td>
                    <td class="text-muted small">${m.remarks || '-'}</td>
                </tr>
            `).join("");
        } else {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No internal marks recorded for this subject yet.</td></tr>`;
        }
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">Failed to load marks.</td></tr>`;
    }
}

function openAddMarksModal() {
    document.getElementById("addMarksForm").reset();
    populateFacultySubjectDropdowns();
    loadStudentsForMarksModal();
    new bootstrap.Modal(document.getElementById("addMarksModal")).show();
}

async function loadStudentsForMarksModal() {
    const subjectId = document.getElementById("marksModalSubject").value;
    const select = document.getElementById("marksModalStudent");
    if (!subjectId) return;

    select.innerHTML = `<option value="">Loading students...</option>`;
    const data = await SmartEdu.api(`/api/faculty/subjects/${subjectId}/students`);
    if (data && data.success) {
        select.innerHTML = data.students.map(s => `
            <option value="${s.student_id}">${s.register_number} - ${s.student_name}</option>
        `).join("");
    }
}

async function submitAddMarks(e) {
    e.preventDefault();
    const payload = {
        subject_id: document.getElementById("marksModalSubject").value,
        student_id: document.getElementById("marksModalStudent").value,
        exam_type: document.getElementById("marksModalType").value,
        marks_obtained: parseFloat(document.getElementById("marksModalScore").value),
        max_marks: parseFloat(document.getElementById("marksModalMax").value),
        remarks: document.getElementById("marksModalRemarks").value.trim()
    };

    try {
        const res = await SmartEdu.api("/api/faculty/internal-marks", {
            method: "POST",
            body: JSON.stringify(payload)
        });

        if (res && res.success) {
            SmartEdu.showToast("Internal marks recorded!");
            bootstrap.Modal.getInstance(document.getElementById("addMarksModal")).hide();
            loadInternalMarks();
        } else {
            alert(res.message || "Failed to record marks.");
        }
    } catch (err) {
        alert("Server error recording marks.");
    }
}

// -------------------------------------------------------------
// 9. CORRECTION REQUESTS REVIEW
// -------------------------------------------------------------
async function loadCorrectionRequests() {
    try {
        const data = await SmartEdu.api("/api/faculty/correction-requests");
        const tbody = document.getElementById("correctionsTableBody");
        if (data && data.success && data.requests.length > 0) {
            tbody.innerHTML = data.requests.map(r => `
                <tr>
                    <td><span class="badge bg-light text-dark border font-monospace">${r.register_number}</span></td>
                    <td class="fw-semibold">${r.student_name}</td>
                    <td>${r.subject_name}</td>
                    <td>${new Date(r.attendance_date).toLocaleDateString()}</td>
                    <td><span class="badge-status badge-present">Request ${r.requested_status}</span></td>
                    <td class="small text-muted">${r.reason}</td>
                    <td>
                        <span class="badge bg-${r.status === 'approved' ? 'success' : (r.status === 'rejected' ? 'danger' : 'warning')} text-capitalize">
                            ${r.status}
                        </span>
                    </td>
                    <td class="text-end">
                        ${r.status === 'pending' ? `
                            <button class="btn btn-sm btn-success me-1" onclick="reviewCorrection(${r.id}, 'approved')"><i class="fa-solid fa-check"></i> Approve</button>
                            <button class="btn btn-sm btn-outline-danger" onclick="reviewCorrection(${r.id}, 'rejected')"><i class="fa-solid fa-xmark"></i> Reject</button>
                        ` : `<small class="text-muted">${r.faculty_remarks || 'Reviewed'}</small>`}
                    </td>
                </tr>
            `).join("");
        } else {
            tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted py-4">No pending attendance correction requests.</td></tr>`;
        }
    } catch (e) {
        console.error("Corrections error:", e);
    }
}

async function reviewCorrection(requestId, decision) {
    const remarks = prompt(`Enter optional remarks for ${decision.toUpperCase()} decision:`) || "";
    try {
        const res = await SmartEdu.api(`/api/faculty/correction-requests/${requestId}/review`, {
            method: "POST",
            body: JSON.stringify({ status: decision, faculty_remarks: remarks })
        });
        if (res && res.success) {
            SmartEdu.showToast(res.message);
            loadCorrectionRequests();
            loadFacultyOverview();
        } else {
            alert(res.message || "Failed to submit review.");
        }
    } catch (e) {
        alert("Server error reviewing correction.");
    }
}

// -------------------------------------------------------------
// 10. CHANGE PASSWORD
// -------------------------------------------------------------
async function submitFacChangePassword(e) {
    e.preventDefault();
    const currentPassword = document.getElementById("facCurPassword").value;
    const newPassword = document.getElementById("facNewPassword").value;

    try {
        const res = await SmartEdu.api("/api/auth/change-password", {
            method: "POST",
            body: JSON.stringify({ currentPassword, newPassword })
        });
        if (res && res.success) {
            SmartEdu.showToast("Password updated successfully!");
            bootstrap.Modal.getInstance(document.getElementById("facChangePasswordModal")).hide();
        } else {
            alert(res.message || "Failed to update password.");
        }
    } catch (err) {
        alert("Server error updating password.");
    }
}

// -------------------------------------------------------------
// 11. MENTORSHIP - MY MENTEES & FULL DOSSIER
// -------------------------------------------------------------
async function loadMyMentees() {
    const tbody = document.getElementById("menteesTableBody");
    if (!tbody) return;
    tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">Loading assigned mentees...</td></tr>`;

    try {
        const data = await SmartEdu.api("/api/faculty/mentees");
        if (data && data.success) {
            if (data.eligibilityThreshold !== undefined) {
                facultyEligibilityThreshold = Number(data.eligibilityThreshold) || 75;
            }
            cachedMentees = data.mentees || [];
            document.getElementById("menteesTotalBadge").textContent = cachedMentees.length;
            const navBadge = document.getElementById("fac-nav-mentees-badge");
            if (navBadge) navBadge.textContent = cachedMentees.length;
            renderMenteesTable(cachedMentees);
        }
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">Failed to load assigned mentees.</td></tr>`;
    }
}

function filterMentees() {
    const q = (document.getElementById("menteeSearchInput")?.value || "").trim().toLowerCase();
    const filtered = cachedMentees.filter(m =>
        !q ||
        (m.student_name && m.student_name.toLowerCase().includes(q)) ||
        (m.register_number && m.register_number.toLowerCase().includes(q)) ||
        (m.parent_name && m.parent_name.toLowerCase().includes(q))
    );
    renderMenteesTable(filtered);
}

function renderMenteesTable(mentees) {
    const tbody = document.getElementById("menteesTableBody");
    if (!mentees || mentees.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4"><i class="fa-solid fa-user-shield fs-3 d-block mb-2"></i>No mentees assigned to you yet. Contact the administrator.</td></tr>`;
        return;
    }

    tbody.innerHTML = mentees.map(m => {
        const attPct = m.attendance_percentage !== null ? Number(m.attendance_percentage) : 100;
        const isShortage = attPct < facultyEligibilityThreshold;
        const marksPct = m.avg_marks_percentage !== null ? `${m.avg_marks_percentage}%` : "N/A";

        return `
            <tr class="${isShortage ? 'table-warning' : ''}">
                <td><span class="badge bg-light text-dark border font-monospace">${m.register_number}</span></td>
                <td>
                    <div class="fw-semibold text-dark">${m.student_name}</div>
                    <div class="smaller text-muted">${m.department_code || ''} | ${m.semester_name || ''} ${m.section_name ? `Sec ${m.section_name}` : ''}</div>
                    <div class="smaller text-muted"><i class="fa-solid fa-phone me-1"></i>${m.student_phone || '-'}</div>
                </td>
                <td>
                    <div class="fw-medium small">${m.parent_name || 'Not Recorded'} <span class="badge bg-secondary-subtle text-secondary">${m.parent_relation || 'Parent'}</span></div>
                    <div class="smaller text-primary"><i class="fa-solid fa-phone me-1"></i>${m.parent_phone || '-'}</div>
                </td>
                <td>
                    <span class="fw-bold ${isShortage ? 'text-danger' : 'text-success'}">${attPct}%</span>
                    <div class="smaller">
                        ${isShortage
                            ? `<span class="badge bg-danger">Shortage (&lt;${facultyEligibilityThreshold}%)</span>`
                            : '<span class="badge bg-success-subtle text-success">Eligible</span>'}
                    </div>
                </td>
                <td>
                    <span class="badge bg-primary-subtle text-primary fs-6">${marksPct}</span>
                </td>
                <td class="text-end">
                    <button class="btn btn-sm btn-primary-custom" onclick="openMenteeDossier(${m.student_id})">
                        <i class="fa-solid fa-folder-open me-1"></i> View Details
                    </button>
                </td>
            </tr>
        `;
    }).join("");
}

async function openMenteeDossier(studentId) {
    try {
        const data = await SmartEdu.api(`/api/faculty/mentees/${studentId}`);
        if (!data || !data.success) {
            alert(data?.message || "Unable to load mentee dossier.");
            return;
        }

        const { student, overallAttendance, subjectAttendance, recentAttendanceLogs, internalMarks, assignmentGrades } = data;
        const threshold = Number(data.eligibilityThreshold ?? facultyEligibilityThreshold) || 75;
        facultyEligibilityThreshold = threshold;

        document.getElementById("dossierModalTitle").innerHTML = `<i class="fa-solid fa-id-card-clip me-2"></i>${student.student_name}`;
        document.getElementById("dossierModalSubtitle").textContent = `${student.register_number} • ${student.department_name || ''} (${student.semester_name || ''} ${student.section_name ? 'Sec ' + student.section_name : ''})`;

        // Summary strip
        document.getElementById("dossierOverallAtt").textContent = `${overallAttendance.percentage}%`;
        document.getElementById("dossierOverallAtt").className = `fw-bold mb-0 ${overallAttendance.isEligible ? 'text-success' : 'text-danger'}`;
        document.getElementById("dossierAttBadge").textContent = overallAttendance.isEligible ? `Eligible (≥ ${threshold}%)` : `Shortage (< ${threshold}%)`;
        document.getElementById("dossierAttBadge").className = `badge ${overallAttendance.isEligible ? 'bg-success' : 'bg-danger'}`;
        document.getElementById("dossierAttCount").textContent = `${overallAttendance.totalAttended} / ${overallAttendance.totalConducted} classes attended`;

        document.getElementById("dossierDeptSec").textContent = `${student.department_code || '-'} • Sec ${student.section_name || '-'}`;
        document.getElementById("dossierAcadYear").textContent = `Academic Year: ${student.academic_year || '2026-2027'}`;

        document.getElementById("dossierParentQuick").textContent = `${student.parent_name || 'N/A'} (${student.parent_relation || 'Parent'})`;
        document.getElementById("dossierParentPhoneQuick").textContent = student.parent_phone || 'No phone listed';

        // Student Info Card
        document.getElementById("dossierStudentDetails").innerHTML = `
            <table class="table table-sm table-borderless mb-0">
                <tr><th class="text-muted" style="width: 38%;">Full Name:</th><td class="fw-semibold">${student.student_name}</td></tr>
                <tr><th class="text-muted">Register No:</th><td><span class="badge bg-light text-dark border font-monospace">${student.register_number}</span></td></tr>
                <tr><th class="text-muted">Email:</th><td><a href="mailto:${student.student_email}">${student.student_email}</a></td></tr>
                <tr><th class="text-muted">Phone:</th><td>${student.student_phone ? `<a href="tel:${student.student_phone}">${student.student_phone}</a>` : '-'}</td></tr>
                <tr><th class="text-muted">Department:</th><td>${student.department_name || '-'}</td></tr>
                <tr><th class="text-muted">Semester / Sec:</th><td>${student.semester_name || '-'} / Section ${student.section_name || '-'}</td></tr>
                <tr><th class="text-muted">Date of Birth:</th><td>${student.dob ? new Date(student.dob).toLocaleDateString() : '-'}</td></tr>
                <tr><th class="text-muted">Address:</th><td class="small">${student.address || '-'}</td></tr>
            </table>
        `;

        // Parent Info Card
        document.getElementById("dossierParentDetails").innerHTML = `
            <table class="table table-sm table-borderless mb-0">
                <tr><th class="text-muted" style="width: 38%;">Parent Name:</th><td class="fw-semibold">${student.parent_name || 'Not Recorded'}</td></tr>
                <tr><th class="text-muted">Relationship:</th><td><span class="badge bg-success-subtle text-success">${student.parent_relation || 'Parent'}</span></td></tr>
                <tr><th class="text-muted">Parent Phone:</th><td>${student.parent_phone ? `<a href="tel:${student.parent_phone}" class="fw-semibold">${student.parent_phone}</a>` : '-'}</td></tr>
                <tr><th class="text-muted">Parent Email:</th><td>${student.parent_email ? `<a href="mailto:${student.parent_email}">${student.parent_email}</a>` : '-'}</td></tr>
                <tr><th class="text-muted">Occupation:</th><td>${student.parent_occupation || '-'}</td></tr>
            </table>
        `;

        // Subject-wise Attendance Table
        const subjAttBody = document.getElementById("dossierSubjectAttendanceBody");
        if (subjectAttendance && subjectAttendance.length > 0) {
            subjAttBody.innerHTML = subjectAttendance.map(s => {
                const pct = s.percentage !== null ? Number(s.percentage) : 100;
                return `
                    <tr>
                        <td><span class="badge bg-light text-dark border font-monospace">${s.subject_code}</span></td>
                        <td class="fw-medium">${s.subject_name}</td>
                        <td>${s.total_conducted || 0}</td>
                        <td class="text-success fw-semibold">${s.present_count || 0}</td>
                        <td class="text-warning fw-semibold">${s.late_count || 0}</td>
                        <td class="text-danger fw-semibold">${s.absent_count || 0}</td>
                        <td><strong class="${pct < 75 ? 'text-danger' : 'text-success'}">${pct}%</strong></td>
                    </tr>
                `;
            }).join("");
        } else {
            subjAttBody.innerHTML = `<tr><td colspan="7" class="text-center text-muted">No subject attendance data found.</td></tr>`;
        }

        // Recent Attendance Logs
        const logsBody = document.getElementById("dossierRecentLogsBody");
        if (recentAttendanceLogs && recentAttendanceLogs.length > 0) {
            logsBody.innerHTML = recentAttendanceLogs.map(l => `
                <tr>
                    <td>${new Date(l.date).toLocaleDateString()}</td>
                    <td>${l.subject_code} - ${l.subject_name}</td>
                    <td><span class="badge-status ${l.status === 'P' ? 'badge-present' : (l.status === 'L' ? 'badge-late' : 'badge-absent')}">${l.status}</span></td>
                    <td><span class="badge bg-light text-dark border text-uppercase">${l.marked_via || 'manual'}</span></td>
                    <td class="small text-muted">${l.remarks || '-'}</td>
                </tr>
            `).join("");
        } else {
            logsBody.innerHTML = `<tr><td colspan="5" class="text-center text-muted">No recent attendance logs found.</td></tr>`;
        }

        // Internal Marks
        const marksBody = document.getElementById("dossierInternalMarksBody");
        if (internalMarks && internalMarks.length > 0) {
            marksBody.innerHTML = internalMarks.map(m => `
                <tr>
                    <td class="fw-medium">${m.subject_code} - ${m.subject_name}</td>
                    <td><span class="badge bg-info-subtle text-info">${m.exam_type}</span></td>
                    <td class="fw-bold text-primary">${m.marks_obtained}</td>
                    <td>${m.max_marks}</td>
                    <td><span class="fw-semibold ${m.percentage < 50 ? 'text-danger' : 'text-success'}">${m.percentage}%</span></td>
                    <td class="small text-muted">${m.remarks || '-'}</td>
                </tr>
            `).join("");
        } else {
            marksBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted">No internal marks recorded yet.</td></tr>`;
        }

        // Assignment Grades
        const asgBody = document.getElementById("dossierAssignmentMarksBody");
        if (assignmentGrades && assignmentGrades.length > 0) {
            asgBody.innerHTML = assignmentGrades.map(a => `
                <tr>
                    <td>${a.subject_code} - ${a.subject_name}</td>
                    <td class="fw-medium">${a.assignment_title}</td>
                    <td><span class="badge bg-secondary-subtle text-secondary text-capitalize">${a.status}</span></td>
                    <td>${a.marks_obtained !== null ? `<strong>${a.marks_obtained}</strong> / ${a.max_marks}` : 'Pending'}</td>
                    <td class="small text-muted">${a.feedback || '-'}</td>
                </tr>
            `).join("");
        } else {
            asgBody.innerHTML = `<tr><td colspan="5" class="text-center text-muted">No assignment submissions recorded yet.</td></tr>`;
        }

        // Reset inner modal tab to Profile tab
        const firstTab = document.querySelector('#dossierTabs button[data-bs-target="#dossier-profile-pane"]');
        if (firstTab) bootstrap.Tab.getOrCreateInstance(firstTab).show();

        new bootstrap.Modal(document.getElementById("menteeDossierModal")).show();
    } catch (e) {
        console.error("Mentee dossier error:", e);
        alert("Failed to load mentee dossier.");
    }
}
