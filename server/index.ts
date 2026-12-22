
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import pdfParse from 'pdf-parse';
import { createWorker } from 'tesseract.js';
import { z } from 'zod';

dotenv.config({
  path: path.resolve(process.cwd(), 'server/.env'),
});

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const PORT = Number(process.env.PORT || 4000);

const requestSchema = z.object({
  action: z.enum(['doubt', 'plan', 'analyse']),
  payload: z.any(),
});

// -----------------------------
// OpenAI
// -----------------------------
async function callOpenAI(system: string, user: unknown) {
  const key = process.env.OPENAI_API_KEY;

  if (!key) {
    throw new Error('OPENAI_API_KEY is missing from server/.env');
  }

  const response = await fetch(
    'https://api.openai.com/v1/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: JSON.stringify(user) },
        ],
        temperature: 0.5,
        max_tokens: 2048,
      }),
    }
  );

  if (!response.ok) {
    const details = await response.text();
    console.error('OpenAI API error:', response.status, details);
    throw new Error(`OpenAI request failed: ${response.status}`);
  }

  const data: any = await response.json();

  return data.choices?.[0]?.message?.content || 'No response generated.';
}

// -----------------------------
// Gemini
// -----------------------------
async function callGemini(system: string, user: unknown) {
  const key = process.env.GEMINI_API_KEY;

  if (!key) {
    throw new Error('GEMINI_API_KEY is missing from server/.env');
  }

  const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: system }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: JSON.stringify(user) }],
          },
        ],
        generationConfig: {
          temperature: 0.5,
          maxOutputTokens: 2048,
        },
      }),
    }
  );

  if (!response.ok) {
    const details = await response.text();
    console.error('Gemini API error:', response.status, details);
    throw new Error(`Gemini request failed: ${response.status}`);
  }

  const data: any = await response.json();

  return (
    data.candidates?.[0]?.content?.parts
      ?.map((part: any) => part.text || '')
      .join('') || 'No response generated.'
  );
}

// -----------------------------
// Groq
// -----------------------------
async function callGroq(system: string, user: unknown) {
  const key = process.env.GROQ_API_KEY;

  if (!key) {
    throw new Error('GROQ_API_KEY is missing from server/.env');
  }

  const model =
    process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

  const response = await fetch(
    'https://api.groq.com/openai/v1/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: JSON.stringify(user) },
        ],
        temperature: 0.5,
        max_completion_tokens: 2048,
      }),
    }
  );

  if (!response.ok) {
    const details = await response.text();
    console.error('Groq API error:', response.status, details);
    throw new Error(`Groq request failed: ${response.status}`);
  }

  const data: any = await response.json();

  return data.choices?.[0]?.message?.content || 'No response generated.';
}

// -----------------------------
// AI provider selection
// -----------------------------
async function askModel(system: string, payload: unknown) {
  const provider = process.env.AI_PROVIDER || 'demo';

  if (provider === 'groq') {
    return callGroq(system, payload);
  }

  if (provider === 'openai') {
    return callOpenAI(system, payload);
  }

  if (provider === 'gemini') {
    return callGemini(system, payload);
  }

  return null;
}

// -----------------------------
// Basic account authentication and syllabus file processing
// -----------------------------
const dataDir = path.resolve(process.cwd(), 'server/data');
const usersFile = path.join(dataDir, 'users.json');
fs.mkdirSync(dataDir, { recursive: true });
if (!fs.existsSync(usersFile)) fs.writeFileSync(usersFile, JSON.stringify({ users: [], tokens: {} }, null, 2));
const readAuthStore = () => JSON.parse(fs.readFileSync(usersFile, 'utf8')) as { users: any[]; tokens: Record<string, string> };
const saveAuthStore = (store: { users: any[]; tokens: Record<string, string> }) => fs.writeFileSync(usersFile, JSON.stringify(store, null, 2));
const hashPassword = (password: string, salt = crypto.randomBytes(16).toString('hex')) => ({ salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') });
const verifyPassword = (password: string, salt: string, expected: string) => crypto.timingSafeEqual(Buffer.from(hashPassword(password, salt).hash, 'hex'), Buffer.from(expected, 'hex'));
const issueToken = (userId: string) => { const store = readAuthStore(); const token = crypto.randomBytes(32).toString('hex'); store.tokens[token] = userId; saveAuthStore(store); return token; };
const requireAuth = (req: any, res: any, next: any) => {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const store = readAuthStore(); const userId = store.tokens[token];
  const user = store.users.find((item: any) => item.id === userId);
  if (!user) return res.status(401).json({ error: 'Please log in again.' });
  req.studyUser = user; next();
};

app.post('/api/auth/register', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (name.length < 2 || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) return res.status(400).json({ error: 'Enter a name, valid email, and password with at least 8 characters.' });
  const store = readAuthStore();
  if (store.users.some((u: any) => u.email === email)) return res.status(409).json({ error: 'An account with this email already exists.' });
  const credentials = hashPassword(password);
  const user = { id: crypto.randomUUID(), name, email, ...credentials, createdAt: new Date().toISOString() };
  store.users.push(user); const token = crypto.randomBytes(32).toString('hex'); store.tokens[token] = user.id; saveAuthStore(store);
  res.status(201).json({ token, user: { id: user.id, name, email } });
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(); const password = String(req.body?.password || '');
  const store = readAuthStore(); const user = store.users.find((u: any) => u.email === email);
  if (!user || !verifyPassword(password, user.salt, user.hash)) return res.status(401).json({ error: 'Email or password is incorrect.' });
  const token = crypto.randomBytes(32).toString('hex'); store.tokens[token] = user.id; saveAuthStore(store);
  res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
});

app.post('/api/auth/logout', requireAuth, (req: any, res) => {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''); const store = readAuthStore(); delete store.tokens[token]; saveAuthStore(store); res.json({ success: true });
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 }, fileFilter: (_req: any, file: any, cb: any) => {
  const ok = file.mimetype === 'application/pdf' || file.mimetype.startsWith('image/');
  cb(ok ? null : new Error('Upload a PDF or image file.'), ok);
} });

app.post('/api/syllabus/extract', requireAuth, upload.single('file'), async (req: any, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a PDF or image file.' });
    let text = '';
    if (req.file.mimetype === 'application/pdf') {
      const parsed = await pdfParse(req.file.buffer); text = parsed.text || '';
    } else {
      const worker = await createWorker('eng');
      try { const result = await worker.recognize(req.file.buffer); text = result.data.text || ''; }
      finally { await worker.terminate(); }
    }
    if (!text.trim()) return res.status(422).json({ error: 'No readable text was found. Try a clearer image or paste the syllabus manually.' });
    res.json({ text: text.trim() });
  } catch (error: any) { console.error('Syllabus extraction failed:', error); res.status(500).json({ error: error.message || 'Could not extract syllabus text.' }); }
});

// -----------------------------
// Health check
// -----------------------------
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    provider: process.env.AI_PROVIDER || 'demo',
  });
});

// -----------------------------
// Main AI endpoint
// -----------------------------
app.post('/api/ai', requireAuth, async (req, res) => {
  try {
    const parsed = requestSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid request',
        details: parsed.error.flatten(),
      });
    }

    const { action, payload } = parsed.data;

    let system = '';

    // -------------------------
    // Doubt solving
    // -------------------------
    if (action === 'doubt') {
      system = `
You are StudyNest AI, a friendly and patient study assistant.

Help students understand their doubts clearly.

Rules:
- Explain concepts in simple language.
- Break difficult concepts into small steps.
- Give examples wherever useful.
- Use headings and bullet points when appropriate.
- Be accurate and encouraging.
- If the question is unclear, ask for clarification.
`;
    }

    // -------------------------
    // Study plan generation
    // -------------------------
    if (action === 'plan') {
      system = `
You are StudyNest AI, an expert study planner.

Create a practical and balanced study timetable using the student's information.

Return ONLY valid JSON in this exact structure:

{
  "plan": [
    {
      "time": "9:00 AM - 10:00 AM",
      "subject": "Mathematics",
      "task": "Study algebra",
      "duration": "1 hour"
    }
  ],
  "tips": [
    "Take short breaks between sessions"
  ]
}

Rules:
- Make the plan realistic.
- Include breaks where appropriate.
- Prioritize difficult subjects.
- Use the student's available study time.
- Return valid JSON only, without markdown code fences.
`;
    }

    // -------------------------
    // Study analysis
    // -------------------------
    if (action === 'analyse') {
      system = `
You are StudyNest AI, a student performance analyst.

Analyze the student's study information.

Provide:
1. Overall performance summary.
2. Strengths.
3. Weak areas.
4. Subjects needing more attention.
5. Practical improvement suggestions.
6. A short action plan.

Use simple language, clear headings, and bullet points.
Be supportive and constructive.
`;
    }

    // -------------------------
    // Call selected AI provider
    // -------------------------
    const aiResponse = await askModel(system, payload);

    // Demo response when no provider is configured
    if (!aiResponse) {
      return res.json({
        success: true,
        response:
          'StudyNest AI demo mode is active. Configure AI_PROVIDER and the corresponding API key in server/.env to enable AI responses.',
      });
    }

    // Convert study plan JSON response into an object
    if (action === 'plan') {
      try {
        const cleaned = aiResponse
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/, '')
          .trim();

        return res.json({
          success: true,
          response: JSON.parse(cleaned),
        });
      } catch {
        return res.json({
          success: true,
          response: aiResponse,
        });
      }
    }

    return res.json({
      success: true,
      response: aiResponse,
    });
  } catch (error: any) {
    console.error('AI endpoint error:', error);

    return res.status(500).json({
      success: false,
      error: error.message || 'Something went wrong',
    });
  }
});


// -----------------------------
// AI topic assessments and automatic marking
// -----------------------------
const assessmentsFile = path.join(dataDir, 'assessments.json');
if (!fs.existsSync(assessmentsFile)) fs.writeFileSync(assessmentsFile, JSON.stringify({ assessments: {} }, null, 2));
const readAssessments = () => JSON.parse(fs.readFileSync(assessmentsFile, 'utf8')) as { assessments: Record<string, any> };
const saveAssessments = (value: { assessments: Record<string, any> }) => fs.writeFileSync(assessmentsFile, JSON.stringify(value, null, 2));
const parseAIJson = (raw: string) => JSON.parse(raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim());

app.post('/api/assessment/generate', requireAuth, async (req: any, res) => {
  try {
    const subject = String(req.body?.subject || '').trim();
    const topic = String(req.body?.topic || '').trim();
    const syllabus = String(req.body?.syllabus || '').slice(0, 12000);
    if (!subject || !topic) return res.status(400).json({ error: 'Subject and topic are required.' });
    const raw = await askModel(
      'You are an expert tutor. Create exactly 5 multiple-choice questions to assess the given topic. Use four options per question. Questions must be answerable from the topic and syllabus context. Return ONLY JSON: {"questions":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"concept":"short concept name","explanation":"clear explanation"}]}. correctIndex is zero-based. Avoid ambiguous questions.',
      { subject, topic, syllabus }
    );
    if (!raw) return res.status(503).json({ error: 'AI is not configured. Set your AI provider and key in server/.env to generate real assessments.' });
    const parsed = parseAIJson(raw);
    if (!Array.isArray(parsed.questions) || parsed.questions.length < 3) throw new Error('AI returned an invalid question set. Please try again.');
    const questions = parsed.questions.slice(0, 5).map((q: any) => ({ id: crypto.randomUUID(), question: String(q.question), options: q.options.slice(0, 4).map(String), correctIndex: Number(q.correctIndex), concept: String(q.concept || topic), explanation: String(q.explanation || '') }));
    if (questions.some((q: any) => q.options.length !== 4 || q.correctIndex < 0 || q.correctIndex > 3)) throw new Error('AI returned invalid answer choices. Please try again.');
    const assessmentId = crypto.randomUUID();
    const store = readAssessments(); store.assessments[assessmentId] = { userId: req.studyUser.id, subject, topic, questions, createdAt: Date.now() }; saveAssessments(store);
    res.json({ assessmentId, questions: questions.map(({ correctIndex, explanation, ...q }: any) => q) });
  } catch (error: any) { console.error('Assessment generation failed:', error); res.status(500).json({ error: error.message || 'Could not generate assessment.' }); }
});

app.post('/api/assessment/submit', requireAuth, (req: any, res) => {
  try {
    const assessmentId = String(req.body?.assessmentId || '');
    const answers = req.body?.answers || {};
    const store = readAssessments();
    const assessment = store.assessments[assessmentId];
    if (!assessment || assessment.userId !== req.studyUser.id) return res.status(404).json({ error: 'Assessment not found. Please generate a new test.' });
    if (assessment.submitted) return res.status(409).json({ error: 'This test has already been submitted.' });
    const review = assessment.questions.map((q: any) => ({ concept: q.concept, correct: Number(answers[q.id]) === q.correctIndex, explanation: q.explanation }));
    const correct = review.filter((x: any) => x.correct).length;
    const score = Math.round(correct / assessment.questions.length * 100);
    const weakTopics = [...new Set(review.filter((x: any) => !x.correct).map((x: any) => x.concept))] as string[];
    assessment.submitted = true; saveAssessments(store);
    const revisionSchedule = weakTopics.length ? weakTopics.slice(0, 4).map((topic, i) => ({ day: ['Tomorrow', 'In 2 days', 'In 4 days', 'In 7 days'][i], topic })) : [{ day: 'In 3 days', topic: `Retest: ${assessment.topic}` }];
    res.json({ score, correct, total: assessment.questions.length, weakTopics, summary: `You answered ${correct} of ${assessment.questions.length} questions correctly. ${score >= 80 ? 'Great understanding—keep it fresh with a short review.' : 'Focus on the concepts below and use the revision schedule.'}`, review, revisionSchedule });
  } catch (error: any) { console.error('Assessment submission failed:', error); res.status(500).json({ error: 'Could not mark this assessment.' }); }
});

// -----------------------------
// Start server
// -----------------------------
app.listen(PORT, () => {
  console.log(`StudyNest server running on port ${PORT}`);
  console.log(`AI provider: ${process.env.AI_PROVIDER || 'demo'}`);
});
