/**
 * SmartEdu Authentication Controller
 */

function fillCreds(email, password) {
    document.getElementById("email").value = email;
    document.getElementById("password").value = password;
}

document.addEventListener("DOMContentLoaded", () => {
    const loginForm = document.getElementById("loginForm");
    const loginBtn = document.getElementById("loginBtn");
    const btnText = document.getElementById("btnText");
    const btnSpinner = document.getElementById("btnSpinner");
    const alertBox = document.getElementById("alertBox");

    function showAlert(msg, type = "danger") {
        alertBox.className = `alert alert-${type} py-2 px-3 small`;
        alertBox.innerHTML = `<i class="fa-solid ${type === 'danger' ? 'fa-triangle-exclamation' : 'fa-circle-check'} me-2"></i>${msg}`;
        alertBox.classList.remove("d-none");
    }

    loginForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        alertBox.classList.add("d-none");

        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value;

        if (!email || !password) {
            showAlert("Please enter both email and password.");
            return;
        }

        // Set loading state
        loginBtn.disabled = true;
        btnText.classList.add("d-none");
        btnSpinner.classList.remove("d-none");

        try {
            const response = await fetch("/api/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({ email, password })
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                showAlert(data.message || "Invalid credentials or account error.");
                return;
            }

            // Save JWT token in browser storage
            if (data.token) {
                localStorage.setItem("smartedu_token", data.token);
            }

            showAlert("Login successful! Redirecting to your dashboard...", "success");

            // Redirect automatically to the user's role-specific dashboard
            setTimeout(() => {
                window.location.href = data.redirectUrl || "/dashboard.html";
            }, 600);

        } catch (error) {
            console.error("Login request failed:", error);
            showAlert("Cannot connect to server. Please ensure the backend is running.");
        } finally {
            loginBtn.disabled = false;
            btnText.classList.remove("d-none");
            btnSpinner.classList.add("d-none");
        }
    });
});

function handlePasswordReset() {
    const email = document.getElementById("resetEmail").value.trim();
    const feedback = document.getElementById("resetFeedback");
    if (!email) {
        alert("Please enter your registered email address.");
        return;
    }
    feedback.classList.remove("d-none");
}
