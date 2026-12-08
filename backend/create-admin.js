
const bcrypt = require("bcrypt");
const readline = require("readline/promises");
const { stdin, stdout } = require("process");
require("dotenv").config();

const db = require("./db");

const rl = readline.createInterface({
    input: stdin,
    output: stdout
});

async function createAdmin() {
    try {
        console.log("\n===== SmartEdu Admin Creation =====");

        const name = (await rl.question("Enter admin name: ")).trim();
        const email = (await rl.question("Enter admin email: ")).trim().toLowerCase();
        const password = await rl.question("Enter admin password: ");

        if (!name || !email || password.length < 8) {
            console.log("Name and email are required. Password must be at least 8 characters.");
            return;
        }

        const [existing] = await db.execute(
            "SELECT id FROM users WHERE email = ?",
            [email]
        );

        if (existing.length > 0) {
            console.log("This email already exists. Use another email.");
            return;
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        await db.execute(
            `INSERT INTO users (name, email, password, role)
             VALUES (?, ?, ?, 'admin')`,
            [name, email, hashedPassword]
        );

        console.log("\nAdmin account created successfully!");

    } catch (error) {
        console.error("Error creating admin:", error.message);
    } finally {
        rl.close();
        await db.end();
    }
}

createAdmin();
