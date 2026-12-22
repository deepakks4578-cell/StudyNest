export type Subject = { id: string; name: string; syllabus: string; level: string; days: number; color: string; };
export type Session = { id: string; day: string; time: string; subject: string; topic: string; minutes: number; kind: 'learn'|'break'|'test'|'revision'; done: boolean; };
export type Message = { role: 'user'|'assistant'; content: string; };
export type TestResult = { id: string; subject: string; score: number; total: number; weak: string[]; date: string; };
