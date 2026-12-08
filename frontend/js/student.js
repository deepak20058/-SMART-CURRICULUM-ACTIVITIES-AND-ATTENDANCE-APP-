/**
 * SmartEdu Student Dashboard Controller
 */

let myEnrolledSubjects = [];
let studentEligibilityThreshold = 75;

function switchStudentTab(tabName, clickedBtn) {
    document.querySelectorAll(".module-tab-content").forEach(tab => tab.classList.remove("active"));
    const target = document.getElementById(`tab-${tabName}`);
    if (target) target.classList.add("active");

    if (clickedBtn) {
        document.querySelectorAll(".nav-link-custom").forEach(btn => btn.classList.remove("active"));
        clickedBtn.classList.add("active");
    }

    const titles = {
        overview: "Student Academic Dashboard",
        attendance: "My Attendance Breakdown & Log",
        predictor: "Smart Attendance Predictor (75% Criteria)",
        subjects: "My Enrolled Subjects",
        assignments: "Assignments & Submissions",
        materials: "Course Study Materials",
        performance: "Internal Assessment Scores",
        timetable: "Weekly Class Schedule",
        corrections: "Attendance Correction Requests",
        planner: "Personal Study Planner",
        mentor: "Your Assigned Faculty Mentor",
        profile: "My Student Profile"
    };
    document.getElementById("currentStudentSectionTitle").textContent = titles[tabName] || "Student Portal";

    if (tabName === "attendance") loadStudentAttendance();
    else if (tabName === "predictor") loadAttendancePredictor();
    else if (tabName === "subjects") renderStudentSubjects();
    else if (tabName === "assignments") loadStudentAssignments();
    else if (tabName === "materials") loadStudentMaterials();
    else if (tabName === "performance") loadStudentMarks();
    else if (tabName === "timetable") loadStudentTimetable();
    else if (tabName === "corrections") loadStudentCorrections();
    else if (tabName === "planner") loadPlannerTasks();
    else if (tabName === "mentor") loadStudentMentor();
    else if (tabName === "profile") loadStudentProfile();
}

document.addEventListener("DOMContentLoaded", async () => {
    const user = await SmartEdu.initAuth("student");
    if (!user) return;

    if (user.profileDetails && user.profileDetails.register_number) {
        const regEl = document.getElementById("navStudentRegNo");
        if (regEl) regEl.textContent = user.profileDetails.register_number;
    }

    await loadStudentOverview();
    await loadEnrolledSubjects();
});

// -------------------------------------------------------------
// 1. OVERVIEW & TODAY'S SCHEDULE
// -------------------------------------------------------------
async function loadStudentOverview() {
    try {
        const data = await SmartEdu.api("/api/student/dashboard-stats");
        if (!data || !data.success) return;

        const { stats, todayClasses, recentMarks } = data;

        document.getElementById("std-stat-subjects").textContent = stats.enrolledCount;
        document.getElementById("std-stat-attended").textContent = `${stats.totalAttended} / ${stats.totalConducted}`;
        document.getElementById("std-stat-open-assignments").textContent = stats.pendingAssignmentsCount;

        const overallAtt = stats.overallAttendance !== undefined ? stats.overallAttendance : 100;
        const threshold = Number(stats.eligibilityThreshold ?? studentEligibilityThreshold) || 75;
        studentEligibilityThreshold = threshold;
        document.getElementById("std-overall-att-header").textContent = `${overallAtt}%`;
        const attStatusEl = document.getElementById("std-overall-att-status");

        if (overallAtt >= Math.max(85, threshold + 10)) {
            attStatusEl.innerHTML = `<span class="badge bg-success"><i class="fa-solid fa-circle-check"></i> Eligible (Excellent)</span>`;
        } else if (overallAtt >= threshold) {
            attStatusEl.innerHTML = `<span class="badge bg-info"><i class="fa-solid fa-check"></i> Eligible (≥ ${threshold}%)</span>`;
        } else {
            attStatusEl.innerHTML = `<span class="badge bg-danger"><i class="fa-solid fa-triangle-exclamation"></i> Ineligible (&lt; ${threshold}%)</span>`;
        }

        // Prominent Attendance Eligibility / Shortage Alert on Dashboard
        const alertBox = document.getElementById("attendanceEligibilityAlert");
        if (alertBox) {
            const totalAtt = Number(stats.totalAttended) || 0;
            const totalCond = Number(stats.totalConducted) || 0;
            const classesNeeded = Number(stats.classesNeeded) || 0;
            const lowSubjects = stats.lowAttendanceSubjects || [];

            if (totalCond > 0 && overallAtt < threshold) {
                const newTotal = totalCond + classesNeeded;
                const newAttended = totalAtt + classesNeeded;
                const lowSubjListHtml = lowSubjects.length > 0
                    ? `<div class="mt-2 pt-2 border-top border-danger border-opacity-25">
                           <div class="small fw-semibold mb-1">Subjects below ${threshold}%:</div>
                           <div class="d-flex flex-wrap gap-2">
                               ${lowSubjects.map(s => `
                                   <span class="badge bg-white text-danger border border-danger">
                                       ${s.subjectCode}: ${s.attended}/${s.conducted} (${s.percentage}%) — attend next ${s.classesNeeded}
                                   </span>
                               `).join("")}
                           </div>
                       </div>`
                    : "";

                alertBox.className = "alert alert-danger border-danger shadow-sm mb-4";
                alertBox.innerHTML = `
                    <div class="d-flex align-items-start gap-3">
                        <div class="fs-2 text-danger mt-1"><i class="fa-solid fa-triangle-exclamation"></i></div>
                        <div class="flex-grow-1">
                            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                                <h5 class="alert-heading fw-bold mb-1">Attendance Shortage Warning — You are INELIGIBLE for Exams</h5>
                                <button class="btn btn-sm btn-danger" onclick="switchStudentTab('predictor')">Open Predictor</button>
                            </div>
                            <p class="mb-1">
                                Your current overall attendance is <strong>${overallAtt}%</strong> (attended <strong>${totalAtt}</strong> out of <strong>${totalCond}</strong> classes conducted; minimum ${threshold}% required).
                            </p>
                            <p class="mb-0 fw-semibold">
                                You have to attend the next <strong>${classesNeeded} consecutive class${classesNeeded > 1 ? 'es' : ''}</strong> (reaching <strong>${newAttended}</strong> out of <strong>${newTotal}</strong> total classes) to reach ${threshold}% eligibility.
                            </p>
                            ${lowSubjListHtml}
                        </div>
                    </div>
                `;
            } else {
                // Student meets or exceeds eligibility threshold — keep alert hidden
                alertBox.className = "d-none mb-4";
                alertBox.innerHTML = "";
            }
        }

        // Today's classes
        const scheduleContainer = document.getElementById("studentTodaySchedule");
        if (todayClasses && todayClasses.length > 0) {
            scheduleContainer.innerHTML = todayClasses.map(c => `
                <div class="d-flex align-items-center justify-content-between p-3 border rounded mb-2 bg-light">
                    <div class="d-flex align-items-center gap-3">
                        <div class="bg-primary text-white rounded p-2 text-center" style="min-width: 60px;">
                            <span class="fw-bold">${c.start_time.substring(0, 5)}</span>
                        </div>
                        <div>
                            <div class="fw-bold text-dark">${c.subject_name} (${c.subject_code})</div>
                            <small class="text-muted"><i class="fa-solid fa-user-tie me-1"></i> ${c.faculty_name || 'Faculty'} | <i class="fa-solid fa-location-dot me-1"></i> ${c.classroom || 'LH-201'}</small>
                        </div>
                    </div>
                    <button class="btn btn-sm btn-outline-primary" onclick="switchStudentTab('attendance')">Attendance</button>
                </div>
            `).join("");
        } else {
            scheduleContainer.innerHTML = `<div class="text-center text-muted py-4"><i class="fa-solid fa-sun fs-3 d-block mb-2"></i>No classes scheduled for today.</div>`;
        }

        // Pending assignments
        const asgContainer = document.getElementById("studentPendingAssignmentsList");
        if (stats.pendingAssignments && stats.pendingAssignments.length > 0) {
            asgContainer.innerHTML = stats.pendingAssignments.map(a => `
                <div class="p-2 border-bottom d-flex justify-content-between align-items-center">
                    <div>
                        <div class="fw-semibold small">${a.title}</div>
                        <small class="text-muted">${a.subject_name}</small>
                    </div>
                    <span class="badge bg-warning text-dark"><i class="fa-regular fa-clock me-1"></i> ${new Date(a.deadline).toLocaleDateString()}</span>
                </div>
            `).join("");
        } else {
            asgContainer.innerHTML = `<div class="text-center text-muted py-4">No pending assignments due!</div>`;
        }

    } catch (e) {
        console.error("Student overview error:", e);
    }
}

// -------------------------------------------------------------
// 2. ENROLLED SUBJECTS
// -------------------------------------------------------------
async function loadEnrolledSubjects() {
    try {
        const data = await SmartEdu.api("/api/student/my-subjects");
        if (data && data.success) {
            if (data.eligibilityThreshold !== undefined) {
                studentEligibilityThreshold = Number(data.eligibilityThreshold) || 75;
            }
            myEnrolledSubjects = data.subjects;
            populateSubjectDropdowns();
            renderStudentSubjects();
        }
    } catch (e) {
        console.error("Subjects error:", e);
    }
}

function populateSubjectDropdowns() {
    const selects = [
        document.getElementById("attLogSubjectFilter"),
        document.getElementById("corrSubject")
    ];

    selects.forEach(select => {
        if (!select) return;
        const isFilter = select.id.includes("Filter");
        select.innerHTML = isFilter ? `<option value="">All Enrolled Subjects</option>` : `<option value="">Select Subject</option>`;
        myEnrolledSubjects.forEach(s => {
            select.innerHTML += `<option value="${s.id}">${s.code} - ${s.name}</option>`;
        });
    });
}

function renderStudentSubjects() {
    const grid = document.getElementById("studentSubjectsGrid");
    if (!grid) return;

    if (myEnrolledSubjects.length === 0) {
        grid.innerHTML = `<div class="col-12 text-center text-muted py-4">No enrolled subjects found.</div>`;
        return;
    }

    grid.innerHTML = myEnrolledSubjects.map(s => {
        const pct = s.attendance_percentage !== null ? s.attendance_percentage : 100;
        return `
            <div class="col-md-6 col-lg-4">
                <div class="card h-100 border shadow-sm" style="cursor: pointer;" onclick="openSubjectAttendance(${s.id})" title="Click to view attendance for ${s.name}">
                    <div class="card-body">
                        <div class="d-flex justify-content-between align-items-start mb-2">
                            <span class="badge bg-primary-subtle text-primary font-monospace">${s.code}</span>
                            <span class="badge bg-secondary-subtle text-secondary">${s.credits} Credits</span>
                        </div>
                        <h5 class="fw-bold text-dark mb-1">${s.name}</h5>
                        <p class="text-muted smaller mb-2"><i class="fa-solid fa-chalkboard-user me-1"></i> ${s.faculty_names || 'Faculty Assigned'}</p>
                        
                        <div class="mb-3">
                            <div class="d-flex justify-content-between small mb-1">
                                <span class="text-muted">Attendance</span>
                                <span class="fw-bold ${pct < studentEligibilityThreshold ? 'text-danger' : 'text-success'}">${pct}%</span>
                            </div>
                            <div class="progress" style="height: 6px;">
                                <div class="progress-bar ${pct < studentEligibilityThreshold ? 'bg-danger' : 'bg-primary'}" style="width: ${pct}%;"></div>
                            </div>
                        </div>

                        <div class="border-top pt-2">
                            <small class="text-muted d-block mb-1 fw-semibold">Syllabus Overview:</small>
                            <p class="smaller text-muted mb-2">${s.syllabus || 'Curriculum units active'}</p>
                            <div class="text-primary smaller fw-semibold"><i class="fa-solid fa-clipboard-user me-1"></i> Click to view attendance <i class="fa-solid fa-arrow-right ms-1"></i></div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join("");
}

// -------------------------------------------------------------
// 3. ATTENDANCE & LOGS
// -------------------------------------------------------------
function openSubjectAttendance(subjectId) {
    const attNavLink = document.querySelector('.nav-link-custom[onclick*="\'attendance\'"]');
    switchStudentTab("attendance", attNavLink);
    const filterEl = document.getElementById("attLogSubjectFilter");
    if (filterEl) {
        filterEl.value = String(subjectId);
    }
    loadStudentAttendance(String(subjectId));
}

function selectAttendanceSubject(subjectId) {
    const filterEl = document.getElementById("attLogSubjectFilter");
    if (!filterEl) return;

    const nextVal = String(subjectId || "");
    // Clicking an already-selected subject box toggles back to showing all subjects
    filterEl.value = (filterEl.value === nextVal && nextVal !== "") ? "" : nextVal;
    loadStudentAttendance();
}

async function loadStudentAttendance(forcedSubjectId = null) {
    const filterEl = document.getElementById("attLogSubjectFilter");
    if (forcedSubjectId !== null && filterEl) {
        filterEl.value = String(forcedSubjectId);
    }
    const subjectId = filterEl?.value || "";
    let url = "/api/student/attendance";
    if (subjectId) url += `?subject_id=${subjectId}`;

    try {
        const data = await SmartEdu.api(url);
        if (!data || !data.success) return;
        const threshold = Number(data.eligibilityThreshold ?? studentEligibilityThreshold) || 75;
        studentEligibilityThreshold = threshold;

        // Toggle "Show All Subjects" button and active subject label
        const showAllBtn = document.getElementById("btnShowAllSubjectsAtt");
        const selectedLabel = document.getElementById("attSelectedSubjectLabel");
        const activeSubject = (data.summary || []).find(s => String(s.subject_id) === String(subjectId));

        if (showAllBtn) {
            showAllBtn.classList.toggle("d-none", !subjectId);
        }
        if (selectedLabel) {
            if (activeSubject) {
                selectedLabel.textContent = `Showing attendance for: ${activeSubject.subject_code} - ${activeSubject.subject_name} (${activeSubject.percentage !== null ? activeSubject.percentage : 100}%)`;
                selectedLabel.classList.remove("d-none");
            } else {
                selectedLabel.classList.add("d-none");
            }
        }

        // Render clickable subject summary cards
        const summaryContainer = document.getElementById("studentSubjectAttendanceCards");
        if (data.summary && data.summary.length > 0) {
            summaryContainer.innerHTML = `
                <div class="row g-3">
                    ${data.summary.map(item => {
                        const pct = item.percentage !== null ? item.percentage : 100;
                        const isShortage = pct < threshold;
                        const isSelected = String(item.subject_id) === String(subjectId);
                        const boxClass = isSelected
                            ? "border-primary border-2 bg-primary-subtle shadow-sm"
                            : (isShortage ? "border-danger bg-danger-subtle" : "bg-light");

                        return `
                            <div class="col-md-6 col-lg-3">
                                <div class="p-3 border rounded h-100 ${boxClass}" style="cursor: pointer; transition: all 0.2s;" onclick="selectAttendanceSubject(${item.subject_id})" title="Click to view attendance for ${item.subject_name}">
                                    <div class="d-flex justify-content-between align-items-center mb-1">
                                        <span class="badge ${isSelected ? 'bg-primary' : 'bg-dark'} font-monospace">${item.subject_code}</span>
                                        <span class="fw-bold ${isShortage ? 'text-danger' : 'text-success'}">${pct}%</span>
                                    </div>
                                    <div class="fw-semibold text-truncate small">${item.subject_name}</div>
                                    <div class="d-flex justify-content-between smaller text-muted mt-2">
                                        <span>Present: ${item.present_count}</span>
                                        <span>Late: ${item.late_count}</span>
                                        <span>Absent: ${item.absent_count}</span>
                                    </div>
                                    <div class="smaller mt-2 fw-semibold ${isSelected ? 'text-primary' : 'text-muted'}">
                                        ${isSelected ? '<i class="fa-solid fa-eye me-1"></i>Showing This Subject' : '<i class="fa-solid fa-hand-pointer me-1"></i>Click to filter'}
                                    </div>
                                </div>
                            </div>
                        `;
                    }).join("")}
                </div>
            `;
        }

        // Render daily logs
        const tbody = document.getElementById("studentAttendanceLogsBody");
        if (data.logs && data.logs.length > 0) {
            tbody.innerHTML = data.logs.map(log => `
                <tr>
                    <td class="fw-semibold">${new Date(log.date).toLocaleDateString()}</td>
                    <td>${log.subject_name} (${log.subject_code})</td>
                    <td>
                        <span class="badge-status ${log.status === 'P' ? 'badge-present' : (log.status === 'L' ? 'badge-late' : 'badge-absent')}">
                            <i class="fa-solid fa-circle small"></i> ${log.status === 'P' ? 'Present (P)' : (log.status === 'L' ? 'Late (L)' : 'Absent (A)')}
                        </span>
                    </td>
                    <td>
                        <span class="badge bg-light text-dark border text-uppercase">${log.marked_via || 'manual'}</span>
                    </td>
                    <td class="text-muted small">${log.remarks || '-'}</td>
                </tr>
            `).join("");
        } else {
            tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No daily attendance logs found.</td></tr>`;
        }

    } catch (e) {
        console.error("Attendance load error:", e);
    }
}

// -------------------------------------------------------------
// 4. SMART ATTENDANCE PREDICTOR (75% REGULATION)
// -------------------------------------------------------------
async function loadAttendancePredictor() {
    const container = document.getElementById("predictorResultsContainer");
    container.innerHTML = `<div class="col-12 text-center text-muted py-4">Calculating attendance predictions...</div>`;

    try {
        const data = await SmartEdu.api("/api/student/attendance/predictor");
        if (data && data.success && data.predictions.length > 0) {
            container.innerHTML = data.predictions.map(p => {
                const isShortage = p.status === "danger";
                const isSafe = p.status === "safe";

                return `
                    <div class="col-md-6">
                        <div class="card h-100 border ${isShortage ? 'border-danger' : (isSafe ? 'border-success' : 'border-warning')} shadow-sm">
                            <div class="card-body">
                                <div class="d-flex justify-content-between align-items-center mb-2">
                                    <span class="badge bg-dark font-monospace">${p.subjectCode}</span>
                                    <span class="badge ${isShortage ? 'bg-danger' : (isSafe ? 'bg-success' : 'bg-warning text-dark')} fs-6">
                                        Current: ${p.currentPercentage}%
                                    </span>
                                </div>
                                <h5 class="fw-bold text-dark mb-2">${p.subjectName}</h5>

                                <div class="p-3 rounded mb-3 ${isShortage ? 'bg-danger-subtle text-danger-emphasis' : (isSafe ? 'bg-success-subtle text-success-emphasis' : 'bg-warning-subtle')}">
                                    <div class="d-flex align-items-start gap-2">
                                        <i class="fa-solid ${isShortage ? 'fa-triangle-exclamation' : 'fa-circle-check'} fs-5 mt-1"></i>
                                        <div>
                                            <div class="fw-semibold">${p.message}</div>
                                            <small class="d-block mt-1 opacity-75">${p.disclaimer}</small>
                                        </div>
                                    </div>
                                </div>

                                <div class="row g-2 text-center smaller text-muted border-top pt-2">
                                    <div class="col-4 border-end">
                                        <span class="d-block fw-bold text-dark">${p.totalConducted}</span>
                                        <span>Conducted</span>
                                    </div>
                                    <div class="col-4 border-end">
                                        <span class="d-block fw-bold text-dark">${p.attendedClasses}</span>
                                        <span>Attended</span>
                                    </div>
                                    <div class="col-4">
                                        <span class="d-block fw-bold ${isShortage ? 'text-danger' : 'text-success'}">
                                            ${isShortage ? `Need +${p.classesNeeded}` : `Can Miss ${p.classesCanMiss}`}
                                        </span>
                                        <span>Status</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                `;
            }).join("");
        } else {
            container.innerHTML = `<div class="col-12 text-center text-muted py-4">No prediction records available.</div>`;
        }
    } catch (e) {
        container.innerHTML = `<div class="col-12 text-center text-danger py-4">Failed to calculate predictor data.</div>`;
    }
}

// -------------------------------------------------------------
// 5. ASSIGNMENTS
// -------------------------------------------------------------
async function loadStudentAssignments() {
    try {
        const data = await SmartEdu.api("/api/student/assignments");
        const tbody = document.getElementById("studentAssignmentsBody");
        if (data && data.success && data.assignments.length > 0) {
            tbody.innerHTML = data.assignments.map(a => `
                <tr>
                    <td><span class="badge bg-primary-subtle text-primary">${a.subject_code}</span></td>
                    <td>
                        <div class="fw-semibold">${a.title}</div>
                        <small class="text-muted">${a.description ? a.description.substring(0, 60) + '...' : ''}</small>
                        ${a.attachment_url ? `<a href="${a.attachment_url}" target="_blank" class="d-block smaller text-primary mt-1"><i class="fa-solid fa-paperclip me-1"></i> Reference File</a>` : ''}
                    </td>
                    <td><small class="text-muted">${a.faculty_name || 'Faculty'}</small></td>
                    <td><small class="text-muted">${new Date(a.deadline).toLocaleString()}</small></td>
                    <td>
                        <span class="badge bg-${a.submission_status === 'evaluated' ? 'success' : (a.submission_status === 'submitted' ? 'info' : (a.submission_status === 'late' ? 'danger' : 'warning'))} text-capitalize">
                            ${a.submission_status || 'Pending'}
                        </span>
                    </td>
                    <td>
                        ${a.marks_obtained !== null ? `<strong class="text-primary">${a.marks_obtained}</strong> / ${a.max_marks}` : '-'}
                        ${a.feedback ? `<small class="d-block text-muted smaller">"${a.feedback}"</small>` : ''}
                    </td>
                    <td class="text-end">
                        <button class="btn btn-sm btn-primary-custom" onclick="openSubmitModal(${a.id}, '${a.title}', '${new Date(a.deadline).toLocaleString()}')">
                            ${a.submission_id ? 'Resubmit' : 'Turn In'}
                        </button>
                    </td>
                </tr>
            `).join("");
        } else {
            tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No assignments published.</td></tr>`;
        }
    } catch (e) {
        console.error("Assignments error:", e);
    }
}

function openSubmitModal(id, title, deadline) {
    document.getElementById("submitAssignmentForm").reset();
    document.getElementById("submAssignmentId").value = id;
    document.getElementById("submAssignmentTitle").textContent = title;
    document.getElementById("submAssignmentDeadline").textContent = `Due by: ${deadline}`;
    new bootstrap.Modal(document.getElementById("submitAssignmentModal")).show();
}

async function submitAssignmentWork(e) {
    e.preventDefault();
    const id = document.getElementById("submAssignmentId").value;
    const text = document.getElementById("submText").value.trim();
    const fileInput = document.getElementById("submFile");

    if (!fileInput.files.length && !text) {
        alert("Please provide either a solution document or solution text.");
        return;
    }

    const formData = new FormData();
    if (text) formData.append("submission_text", text);
    if (fileInput.files.length) formData.append("submission_file", fileInput.files[0]);

    try {
        const res = await SmartEdu.api(`/api/student/assignments/${id}/submit`, {
            method: "POST",
            body: formData
        });

        if (res && res.success) {
            SmartEdu.showToast(res.message);
            bootstrap.Modal.getInstance(document.getElementById("submitAssignmentModal")).hide();
            loadStudentAssignments();
            loadStudentOverview();
        } else {
            alert(res.message || "Failed to submit assignment.");
        }
    } catch (err) {
        alert("Server error uploading assignment.");
    }
}

// -------------------------------------------------------------
// 7. STUDY MATERIALS
// -------------------------------------------------------------
async function loadStudentMaterials() {
    try {
        const data = await SmartEdu.api("/api/student/study-materials");
        const tbody = document.getElementById("studentMaterialsBody");
        if (data && data.success && data.materials.length > 0) {
            tbody.innerHTML = data.materials.map(m => `
                <tr>
                    <td><span class="badge bg-primary-subtle text-primary">${m.subject_code}</span></td>
                    <td class="fw-semibold">${m.title}</td>
                    <td><small class="text-muted">${m.faculty_name || 'Faculty'}</small></td>
                    <td><span class="badge bg-light text-dark border">${m.file_type ? m.file_type.split('/')[1] : 'Doc'}</span></td>
                    <td><small class="text-muted">${m.file_size || '-'}</small></td>
                    <td class="text-end">
                        <a href="${m.file_url}" target="_blank" class="btn btn-sm btn-outline-primary">
                            <i class="fa-solid fa-download me-1"></i> Download
                        </a>
                    </td>
                </tr>
            `).join("");
        } else {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No study materials uploaded for your enrolled subjects yet.</td></tr>`;
        }
    } catch (e) {
        console.error("Materials error:", e);
    }
}

// -------------------------------------------------------------
// 8. INTERNAL MARKS
// -------------------------------------------------------------
async function loadStudentMarks() {
    try {
        const data = await SmartEdu.api("/api/student/performance");
        const tbody = document.getElementById("studentMarksBody");
        if (data && data.success && data.marks.length > 0) {
            tbody.innerHTML = data.marks.map(m => {
                const pct = Math.round((m.marks_obtained / m.max_marks) * 100);
                return `
                    <tr>
                        <td class="fw-semibold">${m.subject_name} (${m.subject_code})</td>
                        <td><span class="badge bg-info-subtle text-info">${m.exam_type}</span></td>
                        <td class="fw-bold text-primary">${m.marks_obtained}</td>
                        <td>${m.max_marks}</td>
                        <td>
                            <div class="d-flex align-items-center gap-2">
                                <div class="progress flex-grow-1" style="height: 6px;">
                                    <div class="progress-bar ${pct >= 75 ? 'bg-success' : 'bg-warning'}" style="width: ${pct}%;"></div>
                                </div>
                                <span class="smaller fw-bold">${pct}%</span>
                            </div>
                        </td>
                        <td class="text-muted small">${m.remarks || '-'}</td>
                    </tr>
                `;
            }).join("");
        } else {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No internal marks recorded yet.</td></tr>`;
        }
    } catch (e) {
        console.error("Marks error:", e);
    }
}

// -------------------------------------------------------------
// 9. TIMETABLE
// -------------------------------------------------------------
async function loadStudentTimetable() {
    try {
        const data = await SmartEdu.api("/api/student/timetable");
        const container = document.getElementById("studentTimetableContainer");
        if (data && data.success && data.timetable.length > 0) {
            // Group by day of week
            const daysOrder = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
            const grouped = {};
            daysOrder.forEach(d => grouped[d] = []);

            data.timetable.forEach(t => {
                if (grouped[t.day_of_week]) grouped[t.day_of_week].push(t);
            });

            container.innerHTML = `
                <div class="row g-3">
                    ${daysOrder.map(day => `
                        <div class="col-md-6 col-lg-4">
                            <div class="card h-100 border">
                                <div class="card-header bg-light py-2 fw-bold text-primary">${day}</div>
                                <div class="card-body p-2">
                                    ${grouped[day].length > 0 ? grouped[day].map(c => `
                                        <div class="p-2 border-bottom">
                                            <div class="d-flex justify-content-between">
                                                <strong class="small text-dark">${c.subject_name}</strong>
                                                <span class="badge bg-primary-subtle text-primary">${c.start_time.substring(0, 5)} - ${c.end_time.substring(0, 5)}</span>
                                            </div>
                                            <small class="text-muted d-block">${c.classroom || 'LH-201'} | ${c.faculty_name || 'Faculty'}</small>
                                        </div>
                                    `).join("") : `<div class="text-muted smaller p-3 text-center">No classes</div>`}
                                </div>
                            </div>
                        </div>
                    `).join("")}
                </div>
            `;
        } else {
            container.innerHTML = `<div class="text-center text-muted py-4">Timetable not yet configured for your section.</div>`;
        }
    } catch (e) {
        console.error("Timetable error:", e);
    }
}

// -------------------------------------------------------------
// 10. ATTENDANCE CORRECTION REQUESTS
// -------------------------------------------------------------
async function loadStudentCorrections() {
    try {
        const data = await SmartEdu.api("/api/student/correction-requests");
        const tbody = document.getElementById("studentCorrectionsBody");
        if (data && data.success && data.requests.length > 0) {
            tbody.innerHTML = data.requests.map(r => `
                <tr>
                    <td class="fw-semibold">${r.subject_name} (${r.subject_code})</td>
                    <td>${new Date(r.attendance_date).toLocaleDateString()}</td>
                    <td><span class="badge-status badge-present">Requested ${r.requested_status}</span></td>
                    <td class="small text-muted">${r.reason}</td>
                    <td>
                        <span class="badge bg-${r.status === 'approved' ? 'success' : (r.status === 'rejected' ? 'danger' : 'warning')} text-capitalize">
                            ${r.status}
                        </span>
                    </td>
                    <td class="small text-muted">${r.faculty_remarks || '-'}</td>
                </tr>
            `).join("");
        } else {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No correction requests submitted yet.</td></tr>`;
        }
    } catch (e) {
        console.error("Corrections error:", e);
    }
}

function openSubmitCorrectionModal() {
    document.getElementById("submitCorrectionForm").reset();
    populateSubjectDropdowns();
    new bootstrap.Modal(document.getElementById("submitCorrectionModal")).show();
}

async function submitCorrectionRequest(e) {
    e.preventDefault();
    const payload = {
        subject_id: document.getElementById("corrSubject").value,
        attendance_date: document.getElementById("corrDate").value,
        requested_status: document.getElementById("corrStatus").value,
        reason: document.getElementById("corrReason").value.trim()
    };

    try {
        const res = await SmartEdu.api("/api/student/correction-requests", {
            method: "POST",
            body: JSON.stringify(payload)
        });

        if (res && res.success) {
            SmartEdu.showToast(res.message);
            bootstrap.Modal.getInstance(document.getElementById("submitCorrectionModal")).hide();
            loadStudentCorrections();
        } else {
            alert(res.message || "Failed to submit request.");
        }
    } catch (err) {
        alert("Server error submitting correction request.");
    }
}

// -------------------------------------------------------------
// 11. PERSONAL STUDY PLANNER
// -------------------------------------------------------------
async function loadPlannerTasks() {
    const container = document.getElementById("plannerTasksContainer");
    try {
        const data = await SmartEdu.api("/api/student/study-planner");
        if (data && data.success && data.tasks.length > 0) {
            container.innerHTML = `
                <div class="list-group">
                    ${data.tasks.map(t => `
                        <div class="list-group-item d-flex justify-content-between align-items-center p-3">
                            <div class="form-check">
                                <input class="form-check-input" type="checkbox" id="task_${t.id}" ${t.is_completed ? 'checked' : ''} onchange="togglePlannerTask(${t.id}, this.checked)">
                                <label class="form-check-label ${t.is_completed ? 'text-decoration-line-through text-muted' : 'fw-semibold'}" for="task_${t.id}">
                                    ${t.task_title}
                                </label>
                                ${t.description ? `<small class="d-block text-muted">${t.description}</small>` : ''}
                                ${t.deadline ? `<small class="text-danger smaller"><i class="fa-regular fa-calendar me-1"></i> Due: ${new Date(t.deadline).toLocaleDateString()}</small>` : ''}
                            </div>
                            <button class="btn btn-sm btn-outline-danger py-0" onclick="deletePlannerTask(${t.id})"><i class="fa-solid fa-trash-can"></i></button>
                        </div>
                    `).join("")}
                </div>
            `;
        } else {
            container.innerHTML = `<div class="text-center text-muted py-4">Your study planner is empty. Add a task to set learning goals!</div>`;
        }
    } catch (e) {
        container.innerHTML = `<div class="text-center text-danger py-4">Failed to load study planner.</div>`;
    }
}

function openAddPlannerTaskModal() {
    document.getElementById("addPlannerTaskForm").reset();
    new bootstrap.Modal(document.getElementById("addPlannerTaskModal")).show();
}

async function submitAddPlannerTask(e) {
    e.preventDefault();
    const payload = {
        task_title: document.getElementById("planTitle").value.trim(),
        deadline: document.getElementById("planDeadline").value || null,
        description: document.getElementById("planDesc").value.trim()
    };

    try {
        const res = await SmartEdu.api("/api/student/study-planner", {
            method: "POST",
            body: JSON.stringify(payload)
        });

        if (res && res.success) {
            SmartEdu.showToast("Task added to planner!");
            bootstrap.Modal.getInstance(document.getElementById("addPlannerTaskModal")).hide();
            loadPlannerTasks();
        }
    } catch (e) {
        alert("Failed to add task.");
    }
}

async function togglePlannerTask(taskId, isCompleted) {
    try {
        await SmartEdu.api(`/api/student/study-planner/${taskId}/toggle`, {
            method: "PATCH",
            body: JSON.stringify({ is_completed: isCompleted })
        });
        loadPlannerTasks();
    } catch (e) {}
}

async function deletePlannerTask(taskId) {
    try {
        await SmartEdu.api(`/api/student/study-planner/${taskId}`, { method: "DELETE" });
        loadPlannerTasks();
    } catch (e) {}
}

// -------------------------------------------------------------
// 12. MY PROFILE
// -------------------------------------------------------------
async function loadStudentProfile() {
    try {
        const data = await SmartEdu.api("/api/student/profile");
        if (data && data.success && data.profile) {
            const p = data.profile;
            document.getElementById("profName").value = p.name || '';
            document.getElementById("profRegNo").value = p.register_number || '';
            document.getElementById("profEmail").value = p.email || '';
            document.getElementById("profPhone").value = p.phone || '';
            document.getElementById("profDept").value = p.department_name ? `${p.department_name} (${p.department_code})` : '-';
            document.getElementById("profSem").value = p.semester_name || '-';
            document.getElementById("profSec").value = p.section_name ? `Section ${p.section_name}` : '-';
            document.getElementById("profDob").value = p.dob ? p.dob.substring(0, 10) : '';
            document.getElementById("profAcadYear").value = p.academic_year || '2026-2027';
            document.getElementById("profAddress").value = p.address || '';
        }
    } catch (e) {
        console.error("Profile error:", e);
    }
}

async function submitStudentProfile(e) {
    e.preventDefault();
    const payload = {
        phone: document.getElementById("profPhone").value.trim(),
        dob: document.getElementById("profDob").value || null,
        address: document.getElementById("profAddress").value.trim()
    };

    try {
        const res = await SmartEdu.api("/api/student/profile", {
            method: "PUT",
            body: JSON.stringify(payload)
        });

        if (res && res.success) {
            SmartEdu.showToast("Personal contact details updated!");
        } else {
            alert(res.message || "Failed to update profile.");
        }
    } catch (err) {
        alert("Server error updating profile.");
    }
}

// -------------------------------------------------------------
// 14. CHANGE PASSWORD
// -------------------------------------------------------------
async function submitStdChangePassword(e) {
    e.preventDefault();
    const currentPassword = document.getElementById("stdCurPassword").value;
    const newPassword = document.getElementById("stdNewPassword").value;

    try {
        const res = await SmartEdu.api("/api/auth/change-password", {
            method: "POST",
            body: JSON.stringify({ currentPassword, newPassword })
        });
        if (res && res.success) {
            SmartEdu.showToast("Password updated successfully!");
            bootstrap.Modal.getInstance(document.getElementById("stdChangePasswordModal")).hide();
        } else {
            alert(res.message || "Failed to update password.");
        }
    } catch (err) {
        alert("Server error updating password.");
    }
}

// -------------------------------------------------------------
// 15. YOUR ASSIGNED MENTOR
// -------------------------------------------------------------
async function loadStudentMentor() {
    const container = document.getElementById("studentMentorContainer");
    if (!container) return;

    container.innerHTML = `<div class="text-center text-muted py-4">Loading assigned mentor details...</div>`;

    try {
        const data = await SmartEdu.api("/api/student/mentor");
        if (!data || !data.success) {
            container.innerHTML = `<div class="text-center text-danger py-4">Unable to load mentor details.</div>`;
            return;
        }

        const m = data.mentor;
        if (!m) {
            container.innerHTML = `
                <div class="empty-state">
                    <i class="fa-solid fa-user-tie"></i>
                    <h5>No Mentor Assigned Yet</h5>
                    <p class="small mb-0">An administrator has not assigned a faculty mentor to your profile yet. Please check back later or contact your department office.</p>
                </div>
            `;
            return;
        }

        const initials = (m.mentor_name || "M").trim().charAt(0).toUpperCase();
        const subjectsBadges = (m.subjects && m.subjects.length > 0)
            ? m.subjects.map(s => `<span class="badge bg-primary-subtle text-primary me-1 mb-1">${s.code} - ${s.name}</span>`).join("")
            : `<span class="text-muted small">No subjects listed</span>`;

        container.innerHTML = `
            <div class="row g-4 align-items-start">
                <div class="col-md-4">
                    <div class="p-4 border rounded bg-light text-center h-100">
                        <div class="avatar-circle mx-auto mb-3" style="width: 78px; height: 78px; font-size: 2rem; background: linear-gradient(135deg, #1e3a8a, #2563eb);">
                            ${initials}
                        </div>
                        <h5 class="fw-bold text-dark mb-1">${m.mentor_name}</h5>
                        <div class="text-primary fw-medium small mb-2">${m.designation || 'Faculty Mentor'}</div>
                        <span class="badge bg-dark font-monospace mb-3">${m.faculty_id_code}</span>
                        <div class="d-grid gap-2 mt-2">
                            <a href="mailto:${m.mentor_email}" class="btn btn-sm btn-primary-custom justify-content-center">
                                <i class="fa-regular fa-envelope me-1"></i> Email Mentor
                            </a>
                            ${m.mentor_phone ? `
                                <a href="tel:${m.mentor_phone}" class="btn btn-sm btn-outline-primary">
                                    <i class="fa-solid fa-phone me-1"></i> Call ${m.mentor_phone}
                                </a>
                            ` : ''}
                        </div>
                    </div>
                </div>

                <div class="col-md-8">
                    <div class="card border h-100">
                        <div class="card-header bg-light fw-bold text-primary">
                            <i class="fa-solid fa-address-card me-2"></i>Mentor Profile &amp; Contact Information
                        </div>
                        <div class="card-body">
                            <table class="table table-sm table-borderless mb-3">
                                <tr><th class="text-muted" style="width: 34%;">Department:</th><td class="fw-semibold">${m.department_name || '-'} (${m.department_code || '-'})</td></tr>
                                <tr><th class="text-muted">Qualification:</th><td>${m.qualification || '-'}</td></tr>
                                <tr><th class="text-muted">Designation:</th><td>${m.designation || '-'}</td></tr>
                                <tr><th class="text-muted">Email Address:</th><td><a href="mailto:${m.mentor_email}">${m.mentor_email}</a></td></tr>
                                <tr><th class="text-muted">Phone Number:</th><td>${m.mentor_phone ? `<a href="tel:${m.mentor_phone}">${m.mentor_phone}</a>` : '-'}</td></tr>
                                <tr><th class="text-muted">Assigned Date:</th><td>${m.assigned_at ? new Date(m.assigned_at).toLocaleDateString() : '-'}</td></tr>
                                <tr><th class="text-muted">Mentorship Notes:</th><td class="text-muted small">${m.notes || 'Assigned academic mentor'}</td></tr>
                            </table>

                            <div class="border-top pt-3">
                                <div class="small fw-semibold text-muted mb-2"><i class="fa-solid fa-book-open me-1"></i> Subjects Taught by Mentor:</div>
                                <div>${subjectsBadges}</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    } catch (e) {
        console.error("Load mentor error:", e);
        container.innerHTML = `<div class="text-center text-danger py-4">Server error loading mentor details.</div>`;
    }
}
