const multer = require("multer");
const path = require("path");
const fs = require("fs");

// Ensure upload directories exist
const uploadDirs = [
    path.join(__dirname, "../uploads"),
    path.join(__dirname, "../uploads/assignments"),
    path.join(__dirname, "../uploads/submissions"),
    path.join(__dirname, "../uploads/materials"),
    path.join(__dirname, "../uploads/temp")
];

uploadDirs.forEach(dir => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
});

// Configure dynamic storage
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        let dest = path.join(__dirname, "../uploads");
        if (req.baseUrl.includes("/materials") || req.originalUrl.includes("materials")) {
            dest = path.join(__dirname, "../uploads/materials");
        } else if (req.baseUrl.includes("/submissions") || req.originalUrl.includes("submissions")) {
            dest = path.join(__dirname, "../uploads/submissions");
        } else if (req.baseUrl.includes("/assignments") || req.originalUrl.includes("assignments")) {
            dest = path.join(__dirname, "../uploads/assignments");
        } else {
            dest = path.join(__dirname, "../uploads/temp");
        }
        cb(null, dest);
    },
    filename: (req, file, cb) => {
        // Sanitize filename and prepend unique timestamp
        const sanitized = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
        const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
        cb(null, `${uniqueSuffix}-${sanitized}`);
    }
});

// File filter for general document uploads
const docFilter = (req, file, cb) => {
    const allowedExtensions = /pdf|docx?|pptx?|txt|zip|rar|png|jpe?g|xlsx?|csv/i;
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedExtensions.test(ext)) {
        cb(null, true);
    } else {
        cb(new Error("File type not allowed. Allowed: PDF, Word, PPT, Text, Images, ZIP, Excel."));
    }
};

// Multer upload instances
const uploadDoc = multer({
    storage,
    limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
    fileFilter: docFilter
});

const uploadExcel = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB
});

module.exports = {
    uploadDoc,
    uploadExcel
};
