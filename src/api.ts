import type { CaseResult, Submission, TestCase } from './types';

export interface SavedCodeRecord {
  code: string | null;
  cases: TestCase[] | null;
  language: string | null;
  savedAt: string | null;
}

const useBrowserStorage = import.meta.env.VITE_PERSISTENCE_MODE === 'browser';
const savedCodeStorageKey = 'python-playground:vercel:v1:saved-code';
const submissionsStorageKey = 'python-playground:vercel:v1:submissions';
const maxSubmissionHistory = 50;

function readLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') throw new Error('Browser storage is not available.');
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    throw new Error('Browser storage is unavailable or full; clear some local browser storage and try again.');
  }
}

function readLocalSavedCode(): SavedCodeRecord {
  const value = readLocalJson<unknown>(savedCodeStorageKey, {});
  const record = value && typeof value === 'object' ? value as Partial<SavedCodeRecord> : {};
  const language = record.language === 'Python 3.10' || record.language === 'JavaScript' ? record.language : null;
  return {
    code: typeof record.code === 'string' ? record.code : null,
    cases: Array.isArray(record.cases) ? record.cases : null,
    language,
    savedAt: typeof record.savedAt === 'string' ? record.savedAt : null,
  };
}

function isSubmission(value: unknown): value is Submission {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === 'string'
    && typeof item.date === 'string'
    && typeof item.runtimeMs === 'number'
    && typeof item.language === 'string'
    && ['Accepted', 'Wrong Answer', 'Runtime Error'].includes(String(item.status))
    && typeof item.passed === 'number'
    && typeof item.total === 'number';
}

function readLocalSubmissions(): Submission[] {
  const records = readLocalJson<unknown>(submissionsStorageKey, []);
  return Array.isArray(records) ? records.filter(isSubmission).slice(0, maxSubmissionHistory) : [];
}

function makeLocalSubmission(code: string, results: CaseResult[], cases: TestCase[], language: string): Submission {
  const now = new Date();
  const passed = results.filter((result) => result.passed).length;
  const total = results.length;
  const status: Submission['status'] = results.some((result) => result.error)
    ? 'Runtime Error'
    : total > 0 && passed === total
      ? 'Accepted'
      : 'Wrong Answer';
  const randomId = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return {
    id: `submission-${now.getTime()}-${randomId}`,
    createdAt: now.toISOString(),
    date: now.toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).replace(',', ''),
    runtimeMs: Number(results.reduce((sum, result) => sum + (Number(result.runtimeMs) || 0), 0).toFixed(2)),
    language,
    status,
    passed,
    total,
    code,
    cases,
  };
}

export async function fetchSavedCode(): Promise<SavedCodeRecord> {
  if (useBrowserStorage) return readLocalSavedCode();
  const response = await fetch('/api/saved-code');
  const payload = (await response.json()) as SavedCodeRecord & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? 'Could not load saved code.');
  return payload;
}

export async function persistSavedCode(code: string, cases: TestCase[], language: string): Promise<SavedCodeRecord> {
  if (useBrowserStorage) {
    const record: SavedCodeRecord = { code, cases, language, savedAt: new Date().toISOString() };
    writeLocalJson(savedCodeStorageKey, record);
    return record;
  }
  const response = await fetch('/api/saved-code', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, cases, language }),
  });
  const payload = (await response.json()) as SavedCodeRecord & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? 'Could not save code to the backend.');
  return payload;
}

export async function resetPlaygroundData(): Promise<void> {
  if (useBrowserStorage) {
    writeLocalJson(savedCodeStorageKey, {
      code: '',
      cases: [{ id: 'case-reset', name: 'Case 1', input: '', expectedOutput: '' }],
      language: 'Python 3.10',
      savedAt: null,
    } satisfies SavedCodeRecord);
    writeLocalJson(submissionsStorageKey, []);
    return;
  }
  const response = await fetch('/api/playground-data', { method: 'DELETE' });
  const payload = (await response.json()) as { ok?: boolean; error?: string };
  if (!response.ok || !payload.ok) throw new Error(payload.error ?? 'Could not clear saved playground data.');
}

export async function fetchSubmissions(): Promise<Submission[]> {
  if (useBrowserStorage) return readLocalSubmissions();
  const response = await fetch('/api/submissions');
  if (!response.ok) throw new Error('Could not load submissions.');
  const payload = (await response.json()) as { submissions: Submission[] };
  return payload.submissions;
}

export async function saveSubmission(code: string, results: CaseResult[], cases: TestCase[], language: string): Promise<Submission> {
  if (useBrowserStorage) {
    const submission = makeLocalSubmission(code, results, cases, language);
    writeLocalJson(submissionsStorageKey, [submission, ...readLocalSubmissions()].slice(0, maxSubmissionHistory));
    return submission;
  }
  const response = await fetch('/api/submissions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, results, cases, language }),
  });
  const payload = (await response.json()) as { submission?: Submission; error?: string };
  if (!response.ok || !payload.submission) throw new Error(payload.error ?? 'Could not save submission.');
  return payload.submission;
}
