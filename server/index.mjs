import express from 'express';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const port = Number(process.env.PORT ?? 3000);
const maxSubmissionHistory = 50;
const supportedLanguages = new Set(['Python 3.10', 'JavaScript']);
const savedCodeFile = process.env.PLAYGROUND_DATA_FILE
  ? resolve(process.env.PLAYGROUND_DATA_FILE)
  : resolve(projectRoot, '.data', 'saved-code.json');
app.use(express.json({ limit: '1mb' }));

let submissions = [];
let savedCode = null;
let savedCases = null;
let savedLanguage = null;
let savedAt = null;
let persistenceQueue = Promise.resolve();

async function loadSavedCode() {
  try {
    const record = JSON.parse(await readFile(savedCodeFile, 'utf8'));
    if (typeof record.code === 'string') {
      savedCode = record.code;
      if (Array.isArray(record.cases)) savedCases = normalizeSavedCases(record.cases);
      if (supportedLanguages.has(record.language)) savedLanguage = record.language;
      savedAt = typeof record.savedAt === 'string' ? record.savedAt : null;
    }
    submissions = normalizeStoredSubmissions(record.submissions);
  } catch (error) {
    if (error?.code !== 'ENOENT') console.error('Could not load saved playground code:', error);
  }
}

function normalizeSavedCases(cases) {
  if (!Array.isArray(cases) || cases.length === 0 || cases.length > 20) return null;
  const normalized = [];
  for (const item of cases) {
    if (!item || typeof item.id !== 'string' || item.id.length > 120
      || typeof item.name !== 'string' || item.name.length > 120
      || typeof item.input !== 'string' || item.input.length > 20_000
      || typeof item.expectedOutput !== 'string' || item.expectedOutput.length > 20_000
      || (item.inputPlaceholder !== undefined && (typeof item.inputPlaceholder !== 'string' || item.inputPlaceholder.length > 300))) return null;
    normalized.push({
      id: item.id,
      name: item.name,
      input: item.input,
      ...(item.inputPlaceholder !== undefined ? { inputPlaceholder: item.inputPlaceholder } : {}),
      expectedOutput: item.expectedOutput,
    });
  }
  return normalized;
}

function normalizeStoredSubmissions(items) {
  if (!Array.isArray(items)) return [];
  return items.filter((item) => item && typeof item.id === 'string' && typeof item.date === 'string'
    && typeof item.code === 'string' && typeof item.language === 'string'
    && ['Accepted', 'Wrong Answer', 'Runtime Error'].includes(item.status)
    && Number.isFinite(Number(item.runtimeMs)) && Number.isFinite(Number(item.passed)) && Number.isFinite(Number(item.total)))
    .slice(0, maxSubmissionHistory)
    .map((item) => ({
      id: item.id,
      ...(typeof item.createdAt === 'string' ? { createdAt: item.createdAt } : {}),
      date: item.date,
      runtimeMs: Number(item.runtimeMs),
      language: item.language,
      status: item.status,
      passed: Number(item.passed),
      total: Number(item.total),
      code: item.code,
      cases: normalizeSavedCases(item.cases) ?? [],
    }));
}

function persistStore() {
  const snapshot = JSON.stringify({ code: savedCode, cases: savedCases, language: savedLanguage, submissions, savedAt }, null, 2);
  const operation = persistenceQueue.catch(() => {}).then(async () => {
    await mkdir(dirname(savedCodeFile), { recursive: true });
    const temporaryFile = `${savedCodeFile}.${process.pid}.tmp`;
    await writeFile(temporaryFile, snapshot, 'utf8');
    await rename(temporaryFile, savedCodeFile);
  });
  persistenceQueue = operation;
  return operation;
}

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'python-playground-demo-api' }));
app.get('/api/submissions', (_req, res) => res.json({ submissions: [...submissions].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')) }));
app.get('/api/saved-code', (_req, res) => res.json({ code: savedCode, cases: savedCases, language: savedLanguage, savedAt }));
app.delete('/api/playground-data', async (_req, res) => {
  const previous = { savedCode, savedCases, savedLanguage, savedAt, submissions };
  savedCode = '';
  savedCases = [{ id: 'case-reset', name: 'Case 1', input: '', expectedOutput: '' }];
  savedLanguage = 'Python 3.10';
  savedAt = null;
  submissions = [];
  try {
    await persistStore();
    return res.json({ ok: true });
  } catch (error) {
    savedCode = previous.savedCode;
    savedCases = previous.savedCases;
    savedLanguage = previous.savedLanguage;
    savedAt = previous.savedAt;
    submissions = previous.submissions;
    console.error('Could not reset the saved playground data:', error);
    return res.status(500).json({ error: 'The backend could not clear saved code and submission history.' });
  }
});
app.put('/api/saved-code', async (req, res) => {
  const { code, cases, language } = req.body ?? {};
  if (typeof code !== 'string' || code.length > 20_000) {
    return res.status(400).json({ error: 'Saved code must be a string of 20,000 characters or fewer.' });
  }
  if (language !== undefined && !supportedLanguages.has(language)) {
    return res.status(400).json({ error: 'Choose Python 3.10 or JavaScript; compiled-language runners are not configured.' });
  }
  const normalizedCases = cases === undefined ? savedCases : normalizeSavedCases(cases);
  if (cases !== undefined && !normalizedCases) {
    return res.status(400).json({ error: 'Provide between 1 and 20 valid test cases.' });
  }
  const previousCode = savedCode;
  const previousCases = savedCases;
  const previousLanguage = savedLanguage;
  const previousSavedAt = savedAt;
  const thisSavedAt = new Date().toISOString();
  savedCode = code;
  savedCases = normalizedCases;
  savedLanguage = language ?? savedLanguage ?? 'Python 3.10';
  savedAt = thisSavedAt;
  try {
    await persistStore();
    return res.json({ code, cases: savedCases, language: savedLanguage, savedAt: thisSavedAt });
  } catch (error) {
    savedCode = previousCode;
    savedCases = previousCases;
    savedLanguage = previousLanguage;
    savedAt = previousSavedAt;
    console.error('Could not persist saved playground code:', error);
    return res.status(500).json({ error: 'The backend could not persist this code.' });
  }
});

app.post('/api/submissions', async (req, res) => {
  const { code, results, cases, language = 'Python 3.10' } = req.body ?? {};
  const normalizedCases = normalizeSavedCases(cases);
  if (typeof code !== 'string' || code.length > 20_000 || !Array.isArray(results) || results.length === 0 || results.length > 20
    || !normalizedCases || normalizedCases.length !== results.length || !supportedLanguages.has(language)) {
    return res.status(400).json({ error: 'A code string and matching snapshots of 1–20 test cases and results are required.' });
  }
  const total = results.length;
  const passed = results.filter((result) => result?.passed === true).length;
  const runtimeMs = results.reduce((sum, result) => sum + (Number(result?.runtimeMs) || 0), 0);
  const status = results.some((result) => result?.error)
    ? 'Runtime Error'
    : passed === total && total > 0
      ? 'Accepted'
      : 'Wrong Answer';
  const createdAt = new Date().toISOString();
  const submission = {
    id: `submission-${Date.now()}-${randomUUID()}`,
    createdAt,
    date: new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', ''),
    runtimeMs: Number(runtimeMs.toFixed(2)),
    language,
    status,
    passed,
    total,
    code,
    cases: normalizedCases,
  };
  const previousSubmissions = submissions;
  submissions = [submission, ...submissions].slice(0, maxSubmissionHistory);
  try {
    await persistStore();
  } catch (error) {
    submissions = previousSubmissions;
    console.error('Could not persist the submission record:', error);
    return res.status(500).json({ error: 'The backend could not persist this submission.' });
  }
  return res.status(201).json({ submission });
});

await loadSavedCode();

if (process.env.NODE_ENV === 'production') {
  const dist = resolve(projectRoot, 'dist');
  if (!existsSync(resolve(dist, 'index.html'))) {
    throw new Error('Production build not found. Run pnpm build first.');
  }
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) return res.sendFile(resolve(dist, 'index.html'));
    return next();
  });
} else {
  const server = createServer(app);
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    root: projectRoot,
    configFile: resolve(projectRoot, 'vite.config.ts'),
    server: { middlewareMode: true, hmr: { server } },
    appType: 'spa',
  });
  app.use(vite.middlewares);
  server.listen(port, '0.0.0.0', () => console.log(`Python playground listening on 0.0.0.0:${port}`));
}

if (process.env.NODE_ENV === 'production') {
  app.listen(port, '0.0.0.0', () => console.log(`Python playground listening on 0.0.0.0:${port}`));
}
