const express = require("express");
const db = require("../db");
const { authenticate } = require("../middleware/auth");

const router = express.Router();

router.use(authenticate);

/**
 * AI Study Assistant endpoint
 * Securely uses GEMINI_API_KEY if configured in backend/.env
 * Never exposes API keys to client JavaScript
 */
router.post("/chat", async (req, res) => {
    try {
        const { question, subject, mode = "explain" } = req.body;
        // mode: 'explain' | 'questions' | 'tips' | 'summary'

        if (!question) {
            return res.status(400).json({ success: false, message: "Question or topic is required." });
        }

        const apiKey = process.env.GEMINI_API_KEY;

        if (apiKey && apiKey.trim() !== "") {
            // Real Gemini API Call via HTTPS
            const prompt = `You are SmartEdu AI, a knowledgeable and friendly academic tutor for college students.
Subject context: ${subject || "General Engineering / Computer Science"}
Mode: ${mode}
Student query: "${question}"

Provide a structured, easy-to-understand, academic answer with bullet points, examples, and key revision takeaways.`;

            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }]
                })
            });

            if (!response.ok) {
                const errData = await response.text();
                console.error("Gemini API error:", errData);
                return res.json({
                    success: true,
                    isAiGenerated: false,
                    answer: generateAcademicResponse(question, subject, mode),
                    note: "AI service quota exceeded or unavailable. Showing SmartEdu Knowledge Base response."
                });
            }

            const data = await response.json();
            const reply = data.candidates?.[0]?.content?.parts?.[0]?.text || "No response received.";

            return res.json({
                success: true,
                isAiGenerated: true,
                answer: reply
            });
        }

        // Smart Knowledge Base Fallback when API key is not configured
        const fallbackAnswer = generateAcademicResponse(question, subject, mode);
        res.json({
            success: true,
            isAiGenerated: false,
            answer: fallbackAnswer,
            note: "GEMINI_API_KEY is not configured in backend/.env. Using offline academic knowledge engine."
        });

    } catch (error) {
        console.error("AI Assistant error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to generate study assistance.",
            answer: generateAcademicResponse(req.body.question, req.body.subject, req.body.mode)
        });
    }
});

// Structured Academic Knowledge Engine
function generateAcademicResponse(query, subject, mode) {
    const q = (query || "").toLowerCase();

    if (mode === "questions") {
        return `### 📚 Practice & Revision Questions for "${query}" (${subject || "Computer Science"}):

1. **Conceptual**: Explain the foundational architecture and key principles of **${query}**.
2. **Comparison**: Compare and contrast **${query}** with standard alternative approaches in terms of time and space complexity.
3. **Application**: How is **${query}** applied in production cloud and enterprise database architectures?
4. **Numerical/Scenario**: Given an input size of $N=10^6$, analyze worst-case vs average-case behavior for **${query}**.
5. **Exam Tip**: Highlight the 3 most common edge cases and error conditions examiners test for on this topic.`;
    }

    if (mode === "tips") {
        return `### 💡 Smart Study Strategy for "${query}":

- **Core Concept First**: Focus on understanding *why* ${query} is used rather than memorizing syntax.
- **Active Recall**: After reading about ${query}, close your notes and write out the main workflow diagram or formula from memory.
- **Spaced Repetition**: Review this topic after 24 hours, then again after 4 days to lock it into long-term memory.
- **Connect to Practical Lab**: Implement a mini demonstration or run queries related to this topic in your practical session.`;
    }

    // Default 'explain'
    return `### 📖 Academic Explanation: **${query}** (${subject || "Core Curriculum"})

#### 1. Definition & Core Concept
**${query}** is a critical topic in **${subject || "modern engineering"}**. It provides the fundamental mechanism for managing data integrity, process coordination, and resource optimization.

#### 2. Key Characteristics
- **Efficiency**: Designed to minimize latency and maximize throughput across computing resources.
- **Modularity**: Decouples dependencies to ensure high maintainability and fault tolerance.
- **Predictability**: Follows deterministic mathematical and algorithmic bounds.

#### 3. Real-World Industry Application
In modern software engineering, ${query} is implemented in high-scale distributed backends, transaction managers, operating system schedulers, and relational storage engines.

#### 4. Quick Exam Summary
- Ensure you memorize standard definitions and properties.
- Practice drawing the component block diagram.
- State time/space complexities clearly in your answer sheet.`;
}

module.exports = router;
