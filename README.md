# StudyNest AI

A responsive full-stack learning companion built with React + TypeScript + Vite and an Express AI backend.

## Included
- Student dashboard with streak, learning progress and daily sessions
- Subject management and syllabus entry
- AI learning planner with availability and daily capacity controls
- Multi-subject timetable UI with breaks, revisions and tests
- AI doubt-solving chatbox
- Assessment history, weak-topic tracking and revision session creation
- Local browser persistence so the demo works without Firebase
- Optional OpenAI or Gemini server-side integration

## Run locally

Requirements: Node.js 20+ and npm.

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173`. The API runs on `http://localhost:4000`.

The app runs in demo mode by default. It does not require an API key to explore the interface and local learning workflows.

## Enable live AI

Edit `.env`:

### OpenAI
```env
AI_PROVIDER=openai
OPENAI_API_KEY=your_key
OPENAI_MODEL=gpt-4o-mini
```

### Gemini
```env
AI_PROVIDER=gemini
GEMINI_API_KEY=your_key
GEMINI_MODEL=gemini-2.0-flash
```

Restart `npm run dev` after changing environment variables. API keys are used only by the Express server and must never be placed in `VITE_` variables.

## Production build

```bash
npm run build
npm start
```

For production, serve the built `dist` folder through a static host and deploy the Express API separately, or configure your hosting provider to serve both. Set CORS and HTTPS appropriately.

## Important implementation notes

- This deliverable is a standalone starter implementation because no existing StudyNest source repository was attached. It can be merged into an existing project once its source is provided.
- User data currently persists in browser localStorage. Authentication, Firestore sync, Firebase Storage uploads and push notifications are not connected yet.
- The current subject syllabus input is text-based. PDF/DOCX parsing and secure file upload are next integration steps.
- The planner's demo schedule is a sample heuristic, not a guaranteed optimal scheduler. A live AI plan is requested through the backend; production scheduling should validate every generated time slot and enforce availability constraints server-side.
- Daily streak increment is a demo interaction. A production streak must be computed from verified completed sessions using server timestamps and the student's timezone, with one qualifying daily goal per local calendar day.
- Test result entry currently records a score and user-entered weak topics. AI-generated timed quizzes, automatic marking and detailed per-question analytics are next steps.

## Suggested next integrations
1. Firebase Authentication and Firestore security rules.
2. Firebase Storage for syllabus PDF/DOCX uploads and server-side text extraction.
3. Server-side timetable validation and timezone-aware streak service.
4. AI-generated quizzes with answer keys, marking rubrics and feedback.
5. Notifications and calendar integration.

## Authentication and syllabus onboarding

The app now starts with an email/password registration or login screen. Passwords are stored as salted scrypt hashes in `server/data/users.json`; raw passwords are never written to disk. Each account's courses, study sessions, test results and streak are stored in a separate browser-local workspace. This starter authentication is suitable for local development, not production deployment; use a managed database, HTTPS, token expiry and rate limiting before deploying publicly.

After signing in, add a course by typing/pasting the syllabus or uploading a PDF/image. PDF text is extracted with `pdf-parse`; image text is extracted with Tesseract OCR. Uploads are limited to 15 MB. Review extracted text before saving the course.

### Install the added packages

Run `npm install` after replacing the project files. This installs Multer, pdf-parse and Tesseract.js used by syllabus extraction.

Keep your existing `server/.env` file locally. Do not commit or share it. The ZIP supplied for this update intentionally does not contain `server/.env` or `server/data/`.
