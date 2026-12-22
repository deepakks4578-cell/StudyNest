
import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlarmClock,
  ArrowRight,
  Award,
  BookOpen,
  BrainCircuit,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Clock3,
  Flame,
  GraduationCap,
  LayoutDashboard,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Target,
  TrendingUp,
  X,
  Upload,
  FileText,
  Image as ImageIcon,
  LogOut
} from 'lucide-react';

import { askAI } from './api';
import type { Message, Session, Subject, TestResult } from './types';

type UserProfile = { id: string; name: string; email: string };

async function authRequest(path: string, body: unknown) {
  const response = await fetch(`/api/auth/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Authentication failed');
  return data;
}

const nav = [
  ['Overview', LayoutDashboard],
  ['My subjects', BookOpen],
  ['AI planner', BrainCircuit],
  ['Doubt solver', MessageCircle],
  ['Tests & results', Award],
  ['Progress', TrendingUp]
] as const;

const colors: Record<string, string> = {
  violet: '#9b8cff',
  blue: '#66a9ff',
  orange: '#ffad66',
  green: '#55c99a',
  pink: '#ed8bb7'
};

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

function makePlan(
  subjects: Subject[],
  availability = 'Morning and evening'
): Session[] {
  // Build dates from the student's local calendar, rather than assuming Monday.
  const dateLabel = (date: Date, offset: number) => {
    const weekday = new Intl.DateTimeFormat(undefined, {
      weekday: 'long'
    }).format(date);
    if (offset === 0) return `Today (${weekday})`;
    if (offset === 1) return `Tomorrow (${weekday})`;
    return `${weekday} (${new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric'
    }).format(date)})`;
  };

  // Every slot is stored in 24-hour minutes, then displayed in local 12-hour time.
  const allSlots: Array<[number, number]> = [
    [6 * 60 + 30, 45],
    [7 * 60 + 30, 45],
    [9 * 60, 45],
    [13 * 60, 45],
    [17 * 60 + 30, 45],
    [18 * 60 + 30, 45],
    [19 * 60 + 30, 45],
    [20 * 60 + 30, 30]
  ];

  let allowedSlots: Array<[number, number]>;
  if (availability === 'Morning only') {
    allowedSlots = allSlots.filter(([m]) => m < 12 * 60);
  } else if (availability === 'Evening only') {
    allowedSlots = allSlots.filter(([m]) => m >= 17 * 60 && m < 21 * 60);
  } else if (availability === 'Night only') {
    allowedSlots = allSlots.filter(([m]) => m >= 19 * 60);
  } else if (availability === 'Weekends only') {
    allowedSlots = allSlots.filter(([m]) => m >= 9 * 60 && m < 21 * 60);
  } else if (availability === 'Flexible schedule') {
    allowedSlots = allSlots;
  } else {
    allowedSlots = allSlots;
  }

  if (!allowedSlots.length) allowedSlots = [[18 * 60, 45]];

  const formatTime = (minutes: number) => {
    const hour24 = Math.floor(minutes / 60);
    const minute = minutes % 60;
    const suffix = hour24 >= 12 ? 'PM' : 'AM';
    const hour12 = hour24 % 12 || 12;
    return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
  };

  const sessions: Session[] = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  subjects.forEach((subject, subjectIndex) => {
    const topics = subject.syllabus
      .split(/[,\n]/)
      .map(topic => topic.trim())
      .filter(Boolean);

    const totalDays = Math.min(Math.max(subject.days, 1), 14);
    for (let offset = 0; offset < totalDays; offset++) {
      const date = new Date(today);
      date.setDate(today.getDate() + offset);

      // Weekend-only availability means Saturday/Sunday, not Monday-Friday.
      if (
        availability === 'Weekends only' &&
        date.getDay() !== 0 &&
        date.getDay() !== 6
      ) continue;

      const slot = allowedSlots[(subjectIndex + offset) % allowedSlots.length];
      const [startMinutes, duration] = slot;
      const topic = topics[offset % Math.max(topics.length, 1)] || 'Foundation concepts';

      sessions.push({
        id: `${subject.id}-${date.toISOString().slice(0, 10)}-${subjectIndex}`,
        day: dateLabel(date, offset),
        time: formatTime(startMinutes),
        subject: subject.name,
        topic,
        minutes: duration,
        kind: offset % 4 === 3 ? 'revision' : 'learn',
        done: false
      });
    }
  });

  return sessions.sort((a, b) => {
    const dayA = sessions.findIndex(item => item.day === a.day);
    const dayB = sessions.findIndex(item => item.day === b.day);
    return dayA - dayB;
  });
}

export default function App() {
  const [page, setPage] = useState('Overview');

  const [user, setUser] = useState<UserProfile | null>(() => read('sn-user', null));
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [subjects, setSubjects] = useState<Subject[]>(() => { const u = read<UserProfile | null>('sn-user', null); return u ? read(`sn-${u.id}-subjects`, []) : []; });

  const [sessions, setSessions] = useState<Session[]>(() => { const u = read<UserProfile | null>('sn-user', null); return u ? read(`sn-${u.id}-sessions`, []) : []; });

  const [results, setResults] = useState<TestResult[]>(() => { const u = read<UserProfile | null>('sn-user', null); return u ? read(`sn-${u.id}-results`, []) : []; });

  const [streak, setStreak] = useState(() => { const u = read<UserProfile | null>('sn-user', null); return u ? read(`sn-${u.id}-streak`, 0) : 0; });

  const [modal, setModal] = useState(false);
  const [subjectName, setSubjectName] = useState('');
  const [syllabus, setSyllabus] = useState('');
  const [duration, setDuration] = useState('30');
  const [level, setLevel] = useState('Beginner');

  const [availability, setAvailability] = useState('Morning and evening');
  const [dailyHours, setDailyHours] = useState('2');

  const [chat, setChat] = useState<Message[]>([]);

  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);

  const [testSubject, setTestSubject] = useState('');
  const [testScore, setTestScore] = useState('70');
  const [testWeak, setTestWeak] = useState('');
  type QuizQuestion = { id: string; question: string; options: string[]; concept: string };
  const [activeQuiz, setActiveQuiz] = useState<{ assessmentId: string; subject: string; topic: string; questions: QuizQuestion[] } | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizFeedback, setQuizFeedback] = useState<any>(null);

  const [toast, setToast] = useState('');

  const completed = sessions.filter(
    s => s.done && s.kind !== 'break'
  ).length;

  const total = sessions.filter(s => s.kind !== 'break').length;

  const progress = total
    ? Math.round((completed / total) * 100)
    : 0;

  useEffect(() => {
    if (!user) return;
    localStorage.setItem(`sn-${user.id}-subjects`, JSON.stringify(subjects));
  }, [subjects]);

  useEffect(() => {
    if (user) localStorage.setItem(`sn-${user.id}-sessions`, JSON.stringify(sessions));
  }, [sessions]);

  useEffect(() => {
    if (user) localStorage.setItem(`sn-${user.id}-results`, JSON.stringify(results));
  }, [results]);

  useEffect(() => {
    if (user) localStorage.setItem(`sn-${user.id}-streak`, JSON.stringify(streak));
  }, [streak]);

  const todaySessions = useMemo(
    () => sessions.filter(s => /^Today\b/.test(s.day)),
    [sessions]
  );

  async function submitAuth(e: React.FormEvent) {
    e.preventDefault(); setAuthBusy(true); setAuthError('');
    try {
      const data = await authRequest(authMode, { name: authName, email: authEmail, password: authPassword });
      const profile: UserProfile = data.user;
      localStorage.setItem('sn-user', JSON.stringify(profile));
      localStorage.setItem('sn-token', data.token);
      setUser(profile);
      setSubjects(read(`sn-${profile.id}-subjects`, []));
      setSessions(read(`sn-${profile.id}-sessions`, []));
      setResults(read(`sn-${profile.id}-results`, []));
      setStreak(read(`sn-${profile.id}-streak`, 0));
      setPage('Overview'); setChat([]); setAuthPassword('');
    } catch (err) { setAuthError(err instanceof Error ? err.message : 'Could not sign in.'); }
    finally { setAuthBusy(false); }
  }

  function logout() {
    localStorage.removeItem('sn-user'); localStorage.removeItem('sn-token');
    setUser(null); setSubjects([]); setSessions([]); setResults([]); setStreak(0);
    setChat([]); setPage('Overview');
  }

  function notify(t: string) {
    setToast(t);
    window.setTimeout(() => setToast(''), 2600);
  }

  async function handleSyllabusFile(file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData(); form.append('file', file);
      const response = await fetch('/api/syllabus/extract', { method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('sn-token') || ''}` }, body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not read this file.');
      setSyllabus(data.text || '');
      if (!subjectName.trim()) setSubjectName(file.name.replace(/\.[^.]+$/, '').replace(/[_-]/g, ' '));
      notify('Syllabus text extracted. Please review it before adding the course.');
    } catch (err) { notify(err instanceof Error ? err.message : 'File processing failed.'); }
    finally { setBusy(false); }
  }

  function addSubject() {
    if (!subjectName.trim() || !syllabus.trim()) return;

    const sub: Subject = {
      id: crypto.randomUUID(),
      name: subjectName.trim(),
      syllabus,
      level,
      days: Number(duration),
      color: ['green', 'pink', 'blue'][subjects.length % 3]
    };

    setSubjects(next => [...next, sub]);

    setSessions(p => [...p, ...makePlan([sub], availability)]);

    setModal(false);
    setSubjectName('');
    setSyllabus('');

    notify('Subject added and learning sessions created.');
  }

  // FIXED: Read the backend's response property.
  async function sendQuestion() {
    if (!question.trim() || busy) return;

    const q = question.trim();

    setChat(p => [
      ...p,
      { role: 'user', content: q }
    ]);

    setQuestion('');
    setBusy(true);

    try {
      const context = subjects
        .map(s => `${s.name}: ${s.syllabus}`)
        .join('\n');

      const out = await askAI('doubt', {
        question: q,
        context
      });

      const answer =
        out?.response ||
        out?.answer ||
        out?.message ||
        'I could not generate an answer. Please try again.';

      setChat(p => [
        ...p,
        {
          role: 'assistant',
          content:
            typeof answer === 'string'
              ? answer
              : JSON.stringify(answer, null, 2)
        }
      ]);
    } catch (error) {
      console.error('StudyNest AI error:', error);

      setChat(p => [
        ...p,
        {
          role: 'assistant',
          content:
            'Something went wrong while connecting to StudyNest AI. Please try again.'
        }
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function generatePlan() {
    setBusy(true);

    try {
      const out = await askAI('plan', {
        subjects,
        availability,
        dailyHours
      });

      const generated = out.sessions as Session[] | undefined;

      if (generated?.length) {
        setSessions(generated);
      } else {
        setSessions(makePlan(subjects, availability));
      }

      notify(
        out.demo
          ? 'Sample plan generated. Connect an AI key for personalised planning.'
          : 'Your learning plan is ready.'
      );

      setPage('AI planner');
    } catch (error) {
      console.error('Study plan error:', error);
      setSessions(makePlan(subjects, availability));
      notify('Could not generate AI plan. A sample plan was created.');
      setPage('AI planner');
    } finally {
      setBusy(false);
    }
  }

  async function analyseTest() {
    const score = Math.max(
      0,
      Math.min(100, Number(testScore) || 0)
    );

    const weak = testWeak
      .split(',')
      .map(x => x.trim())
      .filter(Boolean);

    const item: TestResult = {
      id: crypto.randomUUID(),
      subject: testSubject,
      score,
      total: 100,
      weak,
      date: 'Just now'
    };

    setResults(p => [item, ...p]);

    const revision: Session[] = (
      weak.length ? weak : ['Review key concepts']
    ).map((topic, i) => ({
      id: crypto.randomUUID(),
      day: 'Tomorrow',
      time: i === 0 ? '6:30 PM' : '7:30 PM',
      subject: testSubject,
      topic: `Revision: ${topic}`,
      minutes: 40,
      kind: 'revision',
      done: false
    }));

    setSessions(p => [...p, ...revision]);

    notify('Result saved. Weak-topic revision sessions added.');
  }

  async function startTopicTest(session: Session) {
    setQuizBusy(true); setQuizFeedback(null); setQuizAnswers({});
    try {
      const response = await fetch('/api/assessment/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('sn-token') || ''}` },
        body: JSON.stringify({ subject: session.subject, topic: session.topic, syllabus: subjects.find(x => x.name === session.subject)?.syllabus || '' })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not create the test.');
      setActiveQuiz({ assessmentId: data.assessmentId, subject: session.subject, topic: session.topic, questions: data.questions });
    } catch (e) { notify(e instanceof Error ? e.message : 'Test generation failed.'); }
    finally { setQuizBusy(false); }
  }

  async function submitTopicTest() {
    if (!activeQuiz) return;
    setQuizBusy(true);
    try {
      const response = await fetch('/api/assessment/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('sn-token') || ''}` },
        body: JSON.stringify({ assessmentId: activeQuiz.assessmentId, answers: quizAnswers })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not submit the test.');
      setQuizFeedback(data);
      const result: TestResult = { id: crypto.randomUUID(), subject: activeQuiz.subject, score: data.score, total: 100, weak: data.weakTopics || [], date: 'Just now' };
      setResults(old => [result, ...old]);
      const revisionSessions: Session[] = (data.revisionSchedule || []).map((r: any, i: number) => ({ id: crypto.randomUUID(), day: r.day, time: i % 2 ? '7:30 PM' : '6:30 PM', subject: activeQuiz.subject, topic: `Revision: ${r.topic}`, minutes: 35, kind: 'revision', done: false }));
      setSessions(old => [...old, ...revisionSessions]);
      notify('Test checked automatically. Your revision plan is ready.');
    } catch (e) { notify(e instanceof Error ? e.message : 'Submission failed.'); }
    finally { setQuizBusy(false); }
  }

  function toggleSession(id: string) {
    const target = sessions.find(s => s.id === id);
    if (!target) return;
    const nextDone = !target.done;
    setSessions(p => p.map(s => s.id === id ? { ...s, done: nextDone } : s));
    if (nextDone && target.kind === 'learn' && !results.some(r => r.subject === target.subject && r.weak.includes(target.topic))) {
      void startTopicTest(target);
    }
  }

  function completeGoal() {
    const pending = todaySessions.filter(
      s => s.kind !== 'break' && !s.done
    );

    if (pending.length) {
      notify(
        'Complete your planned learning sessions to earn today’s streak.'
      );
      return;
    }

    const today = new Date().toLocaleDateString('en-CA');

    if (localStorage.getItem('sn-last-streak-day') === today) {
      notify('Today’s learning streak has already been counted.');
      return;
    }

    localStorage.setItem('sn-last-streak-day', today);

    setStreak(s => s + 1);

    notify(
      'Daily goal completed. Your streak is now ' +
        (streak + 1) +
        ' days!'
    );
  }

  if (!user) return <AuthScreen mode={authMode} setMode={setAuthMode} name={authName} setName={setAuthName} email={authEmail} setEmail={setAuthEmail} password={authPassword} setPassword={setAuthPassword} busy={authBusy} error={authError} onSubmit={submitAuth} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <GraduationCap size={23} />
          </div>

          <div>
            <b>StudyNest</b>
            <small>AI LEARNING COMPANION</small>
          </div>
        </div>

        <div className="nav-label">WORKSPACE</div>

        <nav>
          {nav.map(([name, Icon]) => (
            <button
              key={name}
              className={`nav-item ${page === name ? 'active' : ''}`}
              onClick={() => setPage(name)}
            >
              <Icon size={18} />
              <span>{name}</span>

              {name === 'Doubt solver' && (
                <span className="new-pill">AI</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <Sparkles size={18} />
            <b>Learn smarter</b>

            <p>
              Your AI companion helps you stay consistent and improve every day.
            </p>

            <button onClick={() => setPage('AI planner')}>
              Explore planner <ArrowRight size={14} />
            </button>
          </div>

          <div className="profile">
            <div className="avatar">{user.name.slice(0, 1).toUpperCase()}</div>

            <div>
              <b>{user.name}</b>
              <small>{user.email}</small>
            </div>

            <button className="logout-btn" onClick={logout} title="Log out"><LogOut size={16}/></button>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="mobile-brand">
            <GraduationCap /> StudyNest
          </div>

          <div className="crumb">
            Workspace <ChevronRight size={14} /> <b>{page}</b>
          </div>

          <div className="top-actions">
            <div className="streak-chip">
              <Flame size={16} />
              <b>{streak}</b>
              <span>day streak</span>
            </div>

            <div className="avatar small">{user.name.slice(0, 1).toUpperCase()}</div>
          </div>
        </header>

        <div className="content">
          {page === 'Overview' && (
            <>
              <div className="welcome">
                <div>
                  <div className="eyebrow">YOUR LEARNING SPACE</div>
                  <h1>Good to see you again 👋</h1>
                  <p>
                    Small steps every day lead to big achievements. Keep your momentum going.
                  </p>
                </div>

                <button
                  className="primary"
                  onClick={() => setPage('AI planner')}
                >
                  <Sparkles size={16} /> Open AI planner
                </button>
              </div>

              {subjects.length === 0 ? <section className="panel empty-course-state"><div className="empty-course-icon"><BookOpen size={30}/></div><h2>Your learning space is ready</h2><p>You have no courses yet. Add your first syllabus as a PDF, image, or typed text to get started.</p><button className="primary" onClick={() => setModal(true)}><Plus size={16}/> Add your first course</button></section> : <><div className="stats-grid">
                <Stat
                  icon={<Flame />}
                  label="Current streak"
                  value={`${streak} days`}
                  sub="Keep showing up"
                  tone="orange"
                />

                <Stat
                  icon={<Clock3 />}
                  label="Study sessions"
                  value={`${completed}/${total}`}
                  sub="Sessions completed"
                  tone="blue"
                />

                <Stat
                  icon={<Target />}
                  label="Plan progress"
                  value={`${progress}%`}
                  sub="Across your schedule"
                  tone="green"
                />

                <Stat
                  icon={<BookOpen />}
                  label="Active subjects"
                  value={String(subjects.length)}
                  sub="In your learning plan"
                  tone="purple"
                />
              </div>

              <div className="dashboard-grid">
                <section className="panel schedule-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Today's schedule</h2>
                      <p>Your next steps, in one place</p>
                    </div>

                    <button
                      className="text-button"
                      onClick={() => setPage('AI planner')}
                    >
                      Full timetable <ArrowRight size={15} />
                    </button>
                  </div>

                  {todaySessions.slice(0, 5).map(s => (
                    <SessionRow
                      key={s.id}
                      s={s}
                      onToggle={toggleSession}
                    />
                  ))}

                  <button
                    className="wide-ghost"
                    onClick={completeGoal}
                  >
                    <CheckCircle2 size={16} />
                    Mark daily goal complete
                  </button>
                </section>

                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Learning progress</h2>
                      <p>Your consistency at a glance</p>
                    </div>

                    <Activity size={19} className="muted" />
                  </div>

                  <div
                    className="progress-ring"
                    style={{
                      '--progress': `${progress * 3.6}deg`
                    } as React.CSSProperties}
                  >
                    <div>
                      <strong>{progress}%</strong>
                      <small>completed</small>
                    </div>
                  </div>

                  <div className="mini-metrics">
                    <div>
                      <b>{completed}</b>
                      <small>Completed</small>
                    </div>

                    <div>
                      <b>{total - completed}</b>
                      <small>Remaining</small>
                    </div>
                  </div>

                  <div className="tip">
                    <Sparkles size={16} />
                    <span>
                      <b>Study tip</b> Try a 5-minute recap after each session to improve retention.
                    </span>
                  </div>
                </section>
              </div>

              <div className="section-title">
                <div>
                  <h2>Your subjects</h2>
                  <p>Pick up where you left off</p>
                </div>

                <button
                  className="outline"
                  onClick={() => setModal(true)}
                >
                  <Plus size={16} /> Add subject
                </button>
              </div>

              <div className="subject-grid">
                {subjects.map(s => (
                  <SubjectCard
                    key={s.id}
                    s={s}
                    onClick={() => setPage('My subjects')}
                  />
                ))}
              </div>
            </>}
            </>
          )}

          {page === 'My subjects' && (
            <>
              <PageTitle
                title="My subjects"
                sub="Manage your subjects, syllabus and learning goals."
                action={
                  <button
                    className="primary"
                    onClick={() => setModal(true)}
                  >
                    <Plus size={16} /> Add subject
                  </button>
                }
              />

              {subjects.length === 0 ? <section className="panel empty-course-state"><div className="empty-course-icon"><BookOpen size={28}/></div><h2>No courses yet</h2><p>Add your first syllabus to start building your learning workspace.</p><button className="primary" onClick={() => setModal(true)}><Plus size={16}/> Add your first course</button></section> : <div className="subject-grid">
                {subjects.map(s => (
                  <SubjectCard
                    key={s.id}
                    s={s}
                    onClick={() => {
                      setTestSubject(s.name);
                      setPage('Tests & results');
                    }}
                  />
                ))}
              </div>}

              <div className="panel info-panel">
                <BrainCircuit />

                <div>
                  <b>How StudyNest uses your syllabus</b>
                  <p>
                    Topics are split into learning sessions, revisions and assessments.
                    Add clear chapter names or paste your full syllabus for better planning.
                  </p>
                </div>
              </div>
            </>
          )}

          {page === 'AI planner' && (
            <>
              <PageTitle
                title="AI learning planner"
                sub="Turn your syllabus and available time into a realistic learning roadmap."
              />

              <div className="planner-layout">
                <section className="panel planner-form">
                  <div className="form-title">
                    <div className="icon-box purple">
                      <BrainCircuit />
                    </div>

                    <div>
                      <h2>Build your study plan</h2>
                      <p>
                        Set your availability and let StudyNest organise your learning.
                      </p>
                    </div>
                  </div>

                  <label>When can you study?</label>

                  <select
                    value={availability}
                    onChange={e => setAvailability(e.target.value)}
                  >
                    <option>Morning and evening</option>
                    <option>Morning only</option>
                    <option>Evening only</option>
                    <option>Night only</option>
                    <option>Weekends only</option>
                    <option>Flexible schedule</option>
                  </select>

                  <label>Daily study capacity</label>

                  <select
                    value={dailyHours}
                    onChange={e => setDailyHours(e.target.value)}
                  >
                    <option value="1">1 hour</option>
                    <option value="2">2 hours</option>
                    <option value="3">3 hours</option>
                    <option value="4">4 hours</option>
                    <option value="5">5 hours</option>
                  </select>

                  <div className="availability-note">
                    <AlarmClock size={18} />

                    <span>
                      Breaks are reserved between focused sessions. The planner avoids assigning two subjects to the same time slot.
                    </span>
                  </div>

                  <button
                    className="primary full"
                    disabled={!subjects.length || busy}
                    onClick={generatePlan}
                  >
                    {busy ? <span className="spinner" /> : <Sparkles size={16} />}
                    Generate learning roadmap
                  </button>
                </section>

                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Plan overview</h2>
                      <p>Subjects included in this roadmap</p>
                    </div>

                    <CalendarDays size={19} className="muted" />
                  </div>

                  {subjects.map(s => (
                    <div className="plan-subject" key={s.id}>
                      <span className={`dot ${s.color}`} />

                      <div>
                        <b>{s.name}</b>
                        <small>{s.days} day target · {s.level}</small>
                      </div>

                      <span className="topic-count">
                        {s.syllabus.split(/[,\n]/).filter(Boolean).length} topics
                      </span>
                    </div>
                  ))}

                  <div className="divider" />

                  <div className="availability-note">
                    <CheckCircle2 size={18} />

                    <span>
                      Generated plans are editable. If your available hours cannot fit the syllabus,
                      extend the deadline or increase your daily study time.
                    </span>
                  </div>
                </section>
              </div>

              <section className="panel timetable">
                <div className="panel-heading">
                  <div>
                    <h2>Learning timetable</h2>
                    <p>Complete sessions to update your progress.</p>
                  </div>

                  <button
                    className="outline"
                    onClick={() => setSessions(makePlan(subjects, availability))}
                  >
                    <RefreshCw size={15} /> Regenerate schedule
                  </button>
                </div>

                {[...new Set(sessions.map(session => session.day))].map(day => {
                  const rows = sessions.filter(s => s.day === day);

                  return rows.length ? (
                    <div className="day-group" key={day}>
                      <h3>{day}</h3>

                      {rows.map(s => (
                        <SessionRow
                          key={s.id}
                          s={s}
                          onToggle={toggleSession}
                        />
                      ))}
                    </div>
                  ) : null;
                })}
              </section>
            </>
          )}

          {page === 'Doubt solver' && (
            <>
              <PageTitle
                title="AI doubt solver"
                sub="Ask questions, explore concepts and learn at your own pace."
              />

              <div className="chat-layout">
                <section className="panel chat-panel">
                  <div className="chat-head">
                    <div className="ai-avatar">
                      <BrainCircuit />
                    </div>

                    <div>
                      <b>StudyNest AI Tutor</b>
                      <small>
                        <span className="online-dot" />
                        Ready to help you learn
                      </small>
                    </div>

                    <span className="context-badge">
                      Your syllabus context
                    </span>
                  </div>

                  <div className="messages">
                    {chat.map((m, i) => (
                      <div
                        className={`message ${m.role}`}
                        key={i}
                      >
                        <div className="message-avatar">
                          {m.role === 'assistant'
                            ? <Sparkles size={15} />
                            : 'S'}
                        </div>

                        <div className="bubble">
                          {m.content}
                        </div>
                      </div>
                    ))}

                    {busy && (
                      <div className="message assistant">
                        <div className="message-avatar">
                          <Sparkles size={15} />
                        </div>

                        <div className="bubble typing">
                          Thinking through your question…
                        </div>
                      </div>
                    )}
                  </div>

                  <form
                    className="chat-compose"
                    onSubmit={e => {
                      e.preventDefault();
                      sendQuestion();
                    }}
                  >
                    <input
                      value={question}
                      onChange={e => setQuestion(e.target.value)}
                      placeholder="Ask a doubt about any topic…"
                    />

                    <button
                      className="send-btn"
                      disabled={!question.trim() || busy}
                    >
                      <Send size={17} />
                    </button>
                  </form>
                </section>

                <aside className="panel chat-aside">
                  <h3>Try asking</h3>

                  {[
                    'Explain recursion with a simple example',
                    'Give me 5 practice questions on SQL joins',
                    'What are the prerequisites for binary trees?',
                    'Summarise the key points of CSS flexbox'
                  ].map(q => (
                    <button
                      className="suggestion"
                      key={q}
                      onClick={() => setQuestion(q)}
                    >
                      {q}
                      <ArrowRight size={14} />
                    </button>
                  ))}

                  <div className="tip">
                    <CircleHelp size={16} />
                    <span>
                      Ask follow-up questions whenever an explanation is unclear.
                    </span>
                  </div>
                </aside>
              </div>
            </>
          )}

          {page === 'Tests & results' && (
            <>
              <PageTitle
                title="Tests & results"
                sub="Record assessments, understand weak areas and plan your next revision."
              />

              <div className="test-layout">
                <section className="panel">
                  <div className="form-title"><div className="icon-box orange"><Award /></div><div><h2>Topic assessments</h2><p>Finish a learning session to unlock an AI-generated test.</p></div></div>
                  <p className="muted">StudyNest creates questions from your subject syllabus, marks your answers, identifies weak concepts and schedules revision automatically.</p>
                  <button className="primary full" onClick={() => { const next = sessions.find(x => x.kind === 'learn' && x.done); if (next) void startTopicTest(next); else notify('Complete a learning session first to take its topic test.'); }} disabled={quizBusy}><Sparkles size={16}/> {quizBusy ? 'Preparing test…' : 'Test a completed topic'}</button>
                </section>
                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Assessment history</h2>
                      <p>Recent performance</p>
                    </div>

                    <Award size={19} className="muted" />
                  </div>

                  {results.map(r => (
                    <div className="result-card" key={r.id}>
                      <div className="score-circle">{r.score}%</div>

                      <div className="result-main">
                        <b>{r.subject}</b>
                        <small>{r.date} · {r.total} marks</small>
                        <span>
                          Improve: {r.weak.join(', ') || 'Continue practising'}
                        </span>
                      </div>

                      <span className="result-status">
                        {r.score >= 75
                          ? 'Strong'
                          : r.score >= 50
                            ? 'Developing'
                            : 'Needs focus'}
                      </span>
                    </div>
                  ))}
                </section>
              </div>
            </>
          )}

          {page === 'Progress' && (
            <>
              <PageTitle
                title="Progress analytics"
                sub="See your consistency, learning activity and opportunities to improve."
              />

              <div className="stats-grid">
                <Stat
                  icon={<Flame />}
                  label="Learning streak"
                  value={`${streak} days`}
                  sub="Consecutive goal days"
                  tone="orange"
                />

                <Stat
                  icon={<CheckCircle2 />}
                  label="Sessions done"
                  value={String(completed)}
                  sub="Recorded in your plan"
                  tone="green"
                />

                <Stat
                  icon={<Award />}
                  label="Tests recorded"
                  value={String(results.length)}
                  sub="Assessment history"
                  tone="purple"
                />

                <Stat
                  icon={<TrendingUp />}
                  label="Average score"
                  value={`${Math.round(
                    results.reduce((a, r) => a + r.score, 0) /
                    (results.length || 1)
                  )}%`}
                  sub="Across recorded tests"
                  tone="blue"
                />
              </div>

              <div className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Areas to improve</h2>
                    <p>Based on your recorded test results</p>
                  </div>

                  <Target size={19} className="muted" />
                </div>

                {[...new Set(results.flatMap(r => r.weak))].map(w => (
                  <div className="improve-row" key={w}>
                    <div className="improve-icon">
                      <Target size={17} />
                    </div>

                    <div>
                      <b>{w}</b>
                      <small>
                        Recommended: revise fundamentals, solve practice questions and retest.
                      </small>
                    </div>

                    <span className="priority">Focus area</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </main>

      {activeQuiz && (
        <div className="modal-backdrop"><div className="modal" style={{maxWidth: '680px', maxHeight: '85vh', overflowY: 'auto'}}>
          <button className="icon-button" onClick={() => { setActiveQuiz(null); setQuizFeedback(null); }}><X size={18}/></button>
          <h2>{quizFeedback ? 'Your topic test results' : `Quick test: ${activeQuiz.topic}`}</h2>
          <p className="muted">{activeQuiz.subject} · Answer every question, then submit.</p>
          {!quizFeedback ? <>
            {activeQuiz.questions.map((q, i) => <div className="quiz-question" key={q.id} style={{margin: '18px 0'}}><b>{i+1}. {q.question}</b><small className="muted" style={{display:'block'}}>{q.concept}</small>{q.options.map((option, j) => <label key={j} style={{display:'block', margin:'9px 0'}}><input type="radio" name={q.id} checked={quizAnswers[q.id] === j} onChange={() => setQuizAnswers(a => ({...a, [q.id]: j}))}/> {option}</label>)}</div>)}
            <button className="primary full" disabled={quizBusy || Object.keys(quizAnswers).length !== activeQuiz.questions.length} onClick={submitTopicTest}>{quizBusy ? 'Checking answers…' : 'Submit test'}</button>
          </> : <>
            <h3>{quizFeedback.score}%</h3><p>{quizFeedback.summary}</p>
            <h3>Weak concepts to revise</h3><ul>{(quizFeedback.weakTopics || []).map((x: string) => <li key={x}>{x}</li>)}</ul>
            <h3>Answer review</h3>{(quizFeedback.review || []).map((x: any, i: number) => <p key={i}><b>{i+1}. {x.correct ? 'Correct' : 'Review'} — {x.concept}</b><br/>{x.explanation}</p>)}
            <h3>Revision schedule</h3><ul>{(quizFeedback.revisionSchedule || []).map((x: any, i: number) => <li key={i}>{x.day}: {x.topic}</li>)}</ul>
            <button className="primary full" onClick={() => {setActiveQuiz(null); setQuizFeedback(null);}}>Done</button>
          </>}
        </div></div>
      )}

      {modal && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setModal(false);
          }}
        >
          <div className="modal">
            <div className="modal-head">
              <div>
                <h2>Add a subject</h2>
                <p>
                  Enter your syllabus to add it to your learning space.
                </p>
              </div>

              <button
                className="icon-button"
                onClick={() => setModal(false)}
              >
                <X />
              </button>
            </div>

            <label>Subject name</label>

            <input
              value={subjectName}
              onChange={e => setSubjectName(e.target.value)}
              placeholder="e.g. Operating Systems"
            />

            <label>Syllabus / topics</label>

            <textarea
              rows={5}
              value={syllabus}
              onChange={e => setSyllabus(e.target.value)}
              placeholder="Paste chapters or topics, separated by commas or new lines…"
            />
            <div className="syllabus-upload"><label className="upload-choice"><FileText size={18}/> Choose PDF<input type="file" accept="application/pdf" onChange={e => handleSyllabusFile(e.target.files?.[0])}/></label><label className="upload-choice"><ImageIcon size={18}/> Choose image<input type="file" accept="image/*" onChange={e => handleSyllabusFile(e.target.files?.[0])}/></label><small>PDF and image text is extracted automatically. You can edit the extracted text above.</small></div>

            <div className="two-fields">
              <div>
                <label>Target duration</label>

                <select
                  value={duration}
                  onChange={e => setDuration(e.target.value)}
                >
                  <option value="14">14 days</option>
                  <option value="21">21 days</option>
                  <option value="30">30 days</option>
                  <option value="45">45 days</option>
                  <option value="60">60 days</option>
                </select>
              </div>

              <div>
                <label>Current level</label>

                <select
                  value={level}
                  onChange={e => setLevel(e.target.value)}
                >
                  <option>Beginner</option>
                  <option>Intermediate</option>
                  <option>Advanced</option>
                </select>
              </div>
            </div>

            <button
              className="primary full"
              disabled={!subjectName.trim() || !syllabus.trim()}
              onClick={addSubject}
            >
              Add subject and create plan <ArrowRight size={16} />
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast">
          <Check size={16} />
          {toast}
        </div>
      )}
    </div>
  );
}

function AuthScreen(props: { mode: 'login'|'register'; setMode: (v:'login'|'register')=>void; name:string; setName:(v:string)=>void; email:string; setEmail:(v:string)=>void; password:string; setPassword:(v:string)=>void; busy:boolean; error:string; onSubmit:(e:React.FormEvent)=>void }) {
  return <div className="auth-screen"><section className="auth-card"><div className="auth-brand"><div className="brand-icon"><GraduationCap size={24}/></div><div><b>StudyNest</b><small>AI LEARNING COMPANION</small></div></div><h1>{props.mode === 'register' ? 'Create your learning space' : 'Welcome back'}</h1><p>Sign in to organise your syllabus, study plan and progress.</p><div className="auth-tabs"><button className={props.mode==='register'?'selected':''} onClick={()=>props.setMode('register')}>Create account</button><button className={props.mode==='login'?'selected':''} onClick={()=>props.setMode('login')}>Log in</button></div><form onSubmit={props.onSubmit}>{props.mode==='register'&&<><label>Full name</label><input required value={props.name} onChange={e=>props.setName(e.target.value)} placeholder="Your name"/></>}<label>Email address</label><input required type="email" value={props.email} onChange={e=>props.setEmail(e.target.value)} placeholder="you@example.com"/><label>Password</label><input required minLength={8} type="password" value={props.password} onChange={e=>props.setPassword(e.target.value)} placeholder="At least 8 characters"/>{props.error&&<div className="auth-error">{props.error}</div>}<button className="primary full" disabled={props.busy}>{props.busy?'Please wait…':props.mode==='register'?'Create account':'Log in'} <ArrowRight size={16}/></button></form><small className="auth-footnote">Your courses and progress are kept in your own StudyNest workspace.</small></section></div>;
}

function PageTitle({
  title,
  sub,
  action
}: {
  title: string;
  sub: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      {action}
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
  sub,
  tone
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  tone: string;
}) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}>{icon}</div>

      <div>
        <small>{label}</small>
        <strong>{value}</strong>
        <span>{sub}</span>
      </div>
    </div>
  );
}

function SessionRow({
  s,
  onToggle
}: {
  s: Session;
  onToggle: (id: string) => void;
}) {
  return (
    <div className={`session-row ${s.done ? 'is-done' : ''}`}>
      <button
        className={`session-check ${s.done ? 'checked' : ''}`}
        onClick={() => onToggle(s.id)}
      >
        {s.done && <Check size={14} />}
      </button>

      <div className="session-time">
        {s.time}
        <small>{s.minutes} min</small>
      </div>

      <div className={`session-kind ${s.kind}`}>
        {s.kind === 'break' ? (
          <CoffeeIcon />
        ) : s.kind === 'test' ? (
          <Award size={16} />
        ) : s.kind === 'revision' ? (
          <RefreshCw size={16} />
        ) : (
          <BookOpen size={16} />
        )}
      </div>

      <div className="session-info">
        <b>{s.subject}</b>
        <small>{s.topic}</small>
      </div>

      <span className={`kind-label ${s.kind}`}>{s.kind}</span>
    </div>
  );
}

function CoffeeIcon() {
  return <span>☕</span>;
}

function SubjectCard({
  s,
  onClick
}: {
  s: Subject;
  onClick: () => void;
}) {
  return (
    <button className="subject-card" onClick={onClick}>
      <div className={`subject-symbol ${s.color}`}>
        <BookOpen size={19} />
      </div>

      <div className="subject-card-title">
        <b>{s.name}</b>
        <ChevronRight size={16} />
      </div>

      <p>{s.syllabus}</p>

      <div className="subject-foot">
        <span>{s.level}</span>
        <span>{s.days} day target</span>
      </div>
    </button>
  );
}
