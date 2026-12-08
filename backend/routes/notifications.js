const express = require("express");
const db = require("../db");
const { authenticate } = require("../middleware/auth");

const router = express.Router();

router.use(authenticate);

// Get all notifications for the current user
router.get("/", async (req, res) => {
    try {
        const [notifications] = await db.execute(`
            SELECT id, title, message, type, link, is_read, created_at
            FROM notifications
            WHERE user_id = ?
            ORDER BY created_at DESC
            LIMIT 50
        `, [req.user.id]);

        const [[{ unreadCount }]] = await db.execute(`
            SELECT COUNT(*) as unreadCount
            FROM notifications
            WHERE user_id = ? AND is_read = 0
        `, [req.user.id]);

        res.json({
            success: true,
            unreadCount,
            notifications
        });
    } catch (error) {
        console.error("Fetch notifications error:", error);
        res.status(500).json({ success: false, message: "Failed to load notifications." });
    }
});

// Mark a single notification as read
router.patch("/:id/read", async (req, res) => {
    try {
        await db.execute(
            "UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?",
            [req.params.id, req.user.id]
        );
        res.json({ success: true, message: "Notification marked as read." });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to update notification." });
    }
});

// Mark all as read
router.post("/mark-all-read", async (req, res) => {
    try {
        await db.execute(
            "UPDATE notifications SET is_read = 1 WHERE user_id = ?",
            [req.user.id]
        );
        res.json({ success: true, message: "All notifications marked as read." });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to mark all as read." });
    }
});

// Clear/delete a notification
router.delete("/:id", async (req, res) => {
    try {
        await db.execute(
            "DELETE FROM notifications WHERE id = ? AND user_id = ?",
            [req.params.id, req.user.id]
        );
        res.json({ success: true, message: "Notification removed." });
    } catch (error) {
        res.status(500).json({ success: false, message: "Failed to delete notification." });
    }
});

module.exports = router;
