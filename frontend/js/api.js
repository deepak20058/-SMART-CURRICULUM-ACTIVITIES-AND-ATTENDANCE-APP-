/**
 * SmartEdu Unified Frontend API & State Manager
 */

// Global state
window.SmartEdu = {
    user: null,
    token: localStorage.getItem("smartedu_token") || null,
    
    // Core Fetch Wrapper
    async api(endpoint, options = {}) {
        const headers = options.headers || {};
        
        // Attach JWT token if available
        if (this.token) {
            headers["Authorization"] = `Bearer ${this.token}`;
        }
        
        // Attach JSON header unless sending FormData
        if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
            headers["Content-Type"] = "application/json";
        }
        
        options.headers = headers;
        options.credentials = "same-origin";
        options.cache = "no-store";
        
        try {
            const response = await fetch(endpoint, options);
            
            // Check session expiry / unauth
            if (response.status === 401) {
                console.warn("Session expired or unauthorized. Redirecting to login...");
                this.logout();
                return null;
            }
            
            const data = await response.json();
            return data;
        } catch (error) {
            console.error(`API Error on ${endpoint}:`, error);
            throw error;
        }
    },
    
    // Check authentication and load user
    async initAuth(expectedRole) {
        try {
            const data = await this.api("/api/auth/me", { method: "GET" });
            if (!data || !data.success || !data.user) {
                window.location.replace("/");
                return null;
            }
            
            this.user = data.user;
            
            // Validate expected role if specified
            if (expectedRole && this.user.role !== expectedRole) {
                alert(`Access Denied: This dashboard is reserved for ${expectedRole} accounts.`);
                window.location.replace("/dashboard.html");
                return null;
            }
            
            this.renderUserUI();
            this.initNotifications();
            return this.user;
        } catch (err) {
            window.location.replace("/");
            return null;
        }
    },
    
    // Render user profile info into common navbar elements
    renderUserUI() {
        if (!this.user) return;
        
        const nameElements = document.querySelectorAll(".user-name-display");
        nameElements.forEach(el => el.textContent = this.user.name);
        
        const roleElements = document.querySelectorAll(".user-role-display");
        roleElements.forEach(el => el.textContent = this.user.role.toUpperCase());
        
        const avatarElements = document.querySelectorAll(".user-avatar-display");
        avatarElements.forEach(el => {
            el.textContent = (this.user.name || "U").charAt(0).toUpperCase();
        });
    },
    
    // Notifications system
    async initNotifications() {
        const bell = document.getElementById("notificationBell");
        const badge = document.getElementById("notificationCount");
        const list = document.getElementById("notificationList");
        if (!bell || !badge || !list) return;
        
        try {
            const data = await this.api("/api/notifications");
            if (data && data.success) {
                const count = data.unreadCount || 0;
                badge.textContent = count;
                badge.style.display = count > 0 ? "inline-block" : "none";
                
                if (data.notifications.length === 0) {
                    list.innerHTML = `<div class="p-3 text-center text-muted small">No notifications yet.</div>`;
                } else {
                    list.innerHTML = data.notifications.map(n => `
                        <a href="${n.link || '#'}" class="dropdown-item d-flex align-items-start gap-2 py-2 border-bottom ${n.is_read ? 'opacity-75' : 'bg-light'}" onclick="SmartEdu.markNotificationRead(${n.id})">
                            <i class="fa-solid ${this.getNotificationIcon(n.type)} text-primary mt-1"></i>
                            <div class="flex-grow-1">
                                <div class="fw-semibold small">${n.title}</div>
                                <div class="text-muted smaller">${n.message}</div>
                                <div class="text-muted text-end smaller mt-1">${new Date(n.created_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</div>
                            </div>
                        </a>
                    `).join("");
                }
            }
        } catch (e) {
            console.error("Notifications load error:", e);
        }
    },
    
    getNotificationIcon(type) {
        switch (type) {
            case 'attendance': return 'fa-clipboard-user';
            case 'assignment': return 'fa-book';
            case 'announcement': return 'fa-bullhorn';
            case 'calendar': return 'fa-calendar-days';
            case 'correction': return 'fa-pen-to-square';
            default: return 'fa-bell';
        }
    },
    
    async markNotificationRead(id) {
        await this.api(`/api/notifications/${id}/read`, { method: "PATCH" });
    },
    
    async markAllNotificationsRead() {
        await this.api("/api/notifications/mark-all-read", { method: "POST" });
        this.initNotifications();
    },
    
    // Global Logout
    async logout() {
        try {
            await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
        } catch (e) {}
        localStorage.removeItem("smartedu_token");
        window.location.replace("/");
    },
    
    // Toast notification
    showToast(message, type = "success") {
        let toastContainer = document.getElementById("toastContainer");
        if (!toastContainer) {
            toastContainer = document.createElement("div");
            toastContainer.id = "toastContainer";
            toastContainer.className = "toast-container position-fixed bottom-0 end-0 p-3";
            toastContainer.style.zIndex = 1090;
            document.body.appendChild(toastContainer);
        }
        
        const toastEl = document.createElement("div");
        const bgClass = type === "success" ? "bg-success" : (type === "error" ? "bg-danger" : "bg-primary");
        toastEl.className = `toast align-items-center text-white ${bgClass} border-0 show mb-2`;
        toastEl.setAttribute("role", "alert");
        toastEl.innerHTML = `
            <div class="d-flex">
                <div class="toast-body d-flex align-items-center gap-2">
                    <i class="fa-solid ${type === 'success' ? 'fa-circle-check' : 'fa-circle-exclamation'}"></i>
                    ${message}
                </div>
                <button type="button" class="btn-close btn-close-white me-2 m-auto" onclick="this.parentElement.parentElement.remove()"></button>
            </div>
        `;
        toastContainer.appendChild(toastEl);
        setTimeout(() => toastEl.remove(), 4000);
    }
};

// Sidebar Toggle Functionality
document.addEventListener("DOMContentLoaded", () => {
    const toggleBtn = document.getElementById("sidebarToggle");
    const sidebar = document.querySelector(".sidebar");
    if (toggleBtn && sidebar) {
        toggleBtn.addEventListener("click", () => {
            if (window.innerWidth <= 992) {
                sidebar.classList.toggle("mobile-open");
            } else {
                sidebar.classList.toggle("collapsed");
            }
        });
    }
});
