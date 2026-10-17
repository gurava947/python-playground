import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { fetchSavedCode, fetchSubmissions, persistSavedCode, resetPlaygroundData, saveSubmission } from '../api';
import { defaultPlayground } from '../config/defaultPlayground';
import { inspectJavaScriptSyntax, runJavaScriptCases } from '../javascript-runtime';
import type { CaseResult, CodeDiagnostic, PlaygroundConfig, Submission, TestCase, WorkspaceTab } from '../types';
import { CodeEditor } from './CodeEditor';
import { SubmissionsPanel } from './SubmissionsPanel';
import { TestcasePanel } from './TestcasePanel';
import { WorkspaceTabs } from './WorkspaceTabs';

interface PlaygroundProps {
  config?: PlaygroundConfig;
}

interface WorkerResult {
  caseId: string;
  stdout: string;
  error: string;
  runtimeMs: number;
}

interface WorkerResponse {
  requestId: string;
  results?: WorkerResult[];
  diagnostics?: CodeDiagnostic[];
  error?: string;
}

interface PendingExecution {
  resolve: (results: WorkerResult[]) => void;
  reject: (error: Error) => void;
  timeoutId: number;
}
type CelebrationMode = 'submit' | 'save' | 'restart' | 'submit-error' | 'save-error';
type ExecutionLanguage = 'Python 3.10' | 'JavaScript';

const normalizeOutput = (value: string) => value.replace(/\r\n?/g, '\n').replace(/\n$/, '');
const celebrationEmojis = ['🎉', '✨', '🎊', '🥳', '⭐', '💫', '🎈'];
const celebrationSparks = ['✦', '★', '✧', '✺', '⋆', '✹'];

export function Playground({ config = defaultPlayground }: PlaygroundProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('Submissions');
  const [code, setCode] = useState(config.initialCode);
  const [language, setLanguage] = useState<ExecutionLanguage>(() => config.language === 'JavaScript' ? 'JavaScript' : 'Python 3.10');
  const [cases, setCases] = useState(config.initialCases);
  const [selectedCaseId, setSelectedCaseId] = useState(config.initialCases[0]?.id ?? 'case-1');
  const [caseResults, setCaseResults] = useState<Record<string, CaseResult>>({});
  const [diagnostics, setDiagnostics] = useState<CodeDiagnostic[]>([]);
  const [submissions, setSubmissions] = useState(config.submissions);
  const [latestSubmission, setLatestSubmission] = useState<Submission | undefined>(config.submissions[0]);
  const [selectedSubmissionId, setSelectedSubmissionId] = useState('');
  const [editorStatusMessage, setEditorStatusMessage] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingCode, setIsSavingCode] = useState(false);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [savedCodeLoaded, setSavedCodeLoaded] = useState(false);
  const [autoSaveVersion, setAutoSaveVersion] = useState(0);
  const [submissionsError, setSubmissionsError] = useState('');
  const [notice, setNotice] = useState('');
  const [completionSubmission, setCompletionSubmission] = useState<Submission | null>(null);
  const [showCelebration, setShowCelebration] = useState(false);
  const [celebrationMode, setCelebrationMode] = useState<CelebrationMode>('submit');
  const [celebrationDetailOverride, setCelebrationDetailOverride] = useState('');
  const [showSubmissionResults, setShowSubmissionResults] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try { return window.localStorage.getItem('python-playground-app-theme') === 'dark' ? 'dark' : 'light'; }
    catch { return 'light'; }
  });
  const [fontSize, setFontSize] = useState(17);
  const [testcaseExpanded, setTestcaseExpanded] = useState(false);
  const [leftPaneSize, setLeftPaneSize] = useState(38);
  const [focusPaneWidth, setFocusPaneWidth] = useState(52);
  const [editorHeightSize, setEditorHeightSize] = useState(68);
  const [focusMode, setFocusMode] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const pendingRef = useRef(new Map<string, PendingExecution>());
  const lintPendingRef = useRef(new Map<string, (diagnostics: CodeDiagnostic[]) => void>());
  const latestLintIdRef = useRef('');
  const codeHistoryRef = useRef<string[]>([]);
  const submitInFlightRef = useRef(false);
  const celebrationTimerRef = useRef<number | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const submissionsGenerationRef = useRef(0);
  const userEditedCodeRef = useRef(false);
  const workspaceRef = useRef<HTMLElement | null>(null);
  const rightPaneRef = useRef<HTMLElement | null>(null);
  const resizeModeRef = useRef<'width' | 'height' | null>(null);
  const activeCase = cases.find((item) => item.id === selectedCaseId) ?? cases[0];
  const activeError = activeCase ? caseResults[activeCase.id]?.error : undefined;
  const errorLineMatch = activeError?.match(/<playground>", line (\d+)/);
  const errorLine = errorLineMatch ? Number(errorLineMatch[1]) : undefined;
  const latest = latestSubmission ?? submissions[0];

  function showCelebrationPopup(mode: CelebrationMode, duration: number, detail = '') {
    if (celebrationTimerRef.current !== null) window.clearTimeout(celebrationTimerRef.current);
    setCelebrationMode(mode);
    setCelebrationDetailOverride(detail);
    setShowCelebration(true);
    celebrationTimerRef.current = window.setTimeout(() => {
      setShowCelebration(false);
      celebrationTimerRef.current = null;
    }, duration);
  }

  useEffect(() => {
    if (!notice) return;
    const timeoutId = window.setTimeout(() => setNotice(''), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [notice]);

  useEffect(() => {
    try { window.localStorage.setItem('python-playground-app-theme', theme); }
    catch { /* The selected theme still applies for this session. */ }
  }, [theme]);

  useEffect(() => () => {
    if (celebrationTimerRef.current !== null) window.clearTimeout(celebrationTimerRef.current);
  }, []);

  function beginResize(event: React.PointerEvent<HTMLDivElement>, mode: 'width' | 'height') {
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    resizeModeRef.current = mode;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveResize(event: React.PointerEvent<HTMLDivElement>) {
    if (resizeModeRef.current === 'width' && workspaceRef.current) {
      const bounds = workspaceRef.current.getBoundingClientRect();
      if (focusMode) {
        const maxWidth = Math.max(52, bounds.width - 284);
        setFocusPaneWidth(Math.min(maxWidth, Math.max(52, event.clientX - bounds.left - 22)));
      } else {
        const availableWidth = Math.max(1, bounds.width - 44);
        const ratio = ((event.clientX - bounds.left - 22) / availableWidth) * 100;
        setLeftPaneSize(Math.min(92, Math.max(5, ratio)));
      }
    }
    if (resizeModeRef.current === 'height' && rightPaneRef.current) {
      const bounds = rightPaneRef.current.getBoundingClientRect();
      const next = Math.min(80, Math.max(25, ((event.clientY - bounds.top) / bounds.height) * 100));
      setEditorHeightSize(next);
      setTestcaseExpanded(next < 55);
    }
  }

  function endResize() {
    resizeModeRef.current = null;
  }

  const getWorker = useCallback(() => {
    if (workerRef.current) return workerRef.current;
    const worker = new Worker('/python.worker.js');
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const lintPending = lintPendingRef.current.get(event.data.requestId);
      if (lintPending) {
        lintPendingRef.current.delete(event.data.requestId);
        if (event.data.requestId === latestLintIdRef.current) lintPending(event.data.error ? [{ line: 1, severity: 'error', message: event.data.error }] : event.data.diagnostics ?? []);
        return;
      }
      const pending = pendingRef.current.get(event.data.requestId);
      if (!pending) return;
      window.clearTimeout(pending.timeoutId);
      pendingRef.current.delete(event.data.requestId);
      if (event.data.error) pending.reject(new Error(event.data.error));
      else pending.resolve(event.data.results ?? []);
    };
    worker.onerror = (event) => {
      for (const [requestId, pending] of pendingRef.current) {
        window.clearTimeout(pending.timeoutId);
        pending.reject(new Error(event.message || 'The Python worker stopped unexpectedly.'));
        pendingRef.current.delete(requestId);
      }
      for (const [requestId, resolve] of lintPendingRef.current) {
        resolve([{ line: 1, severity: 'error', message: event.message || 'Python syntax checker stopped unexpectedly.' }]);
        lintPendingRef.current.delete(requestId);
      }
      worker.terminate();
      workerRef.current = null;
    };
    workerRef.current = worker;
    return worker;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (language === 'JavaScript') {
        if (!cancelled) setDiagnostics(inspectJavaScriptSyntax(code));
        return;
      }
      const worker = getWorker();
      const requestId = crypto.randomUUID();
      latestLintIdRef.current = requestId;
      lintPendingRef.current.set(requestId, (items) => { if (!cancelled) setDiagnostics(items); });
      worker.postMessage({ action: 'lint', requestId, code });
    }, 450);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [code, getWorker, language]);

  const executePython = useCallback((source: string, selectedCases: TestCase[]) => new Promise<WorkerResult[]>((resolve, reject) => {
    const worker = getWorker();
    const requestId = crypto.randomUUID();
    const timeoutId = window.setTimeout(() => {
      pendingRef.current.delete(requestId);
      worker.terminate();
      workerRef.current = null;
      reject(new Error('Execution timed out after 60 seconds. The Python worker was stopped.'));
    }, 60_000);
    pendingRef.current.set(requestId, { resolve, reject, timeoutId });
    worker.postMessage({ requestId, code: source, cases: selectedCases.map(({ id, input }) => ({ id, input })) });
  }), [getWorker]);

  useEffect(() => () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    for (const pending of pendingRef.current.values()) {
      window.clearTimeout(pending.timeoutId);
      pending.reject(new Error('Playground closed.'));
    }
    pendingRef.current.clear();
    lintPendingRef.current.clear();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const generation = submissionsGenerationRef.current;
    setLoadingSubmissions(true);
    setSubmissionsError('');
    fetchSubmissions().then((items) => {
      if (cancelled || generation !== submissionsGenerationRef.current) return;
      setSubmissions(items);
      if (items[0]) setLatestSubmission(items[0]);
    }).catch((error: unknown) => {
      if (!cancelled) setSubmissionsError(error instanceof Error ? error.message : 'Could not load submissions.');
    }).finally(() => {
      if (!cancelled && generation === submissionsGenerationRef.current) setLoadingSubmissions(false);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchSavedCode().then((record) => {
      if (!cancelled && !userEditedCodeRef.current) {
        if (record.code !== null) setCode(record.code);
        if (record.language === 'JavaScript' || record.language === 'Python 3.10') setLanguage(record.language);
        if (record.cases?.length) {
          setCases(record.cases);
          setSelectedCaseId(record.cases[0].id);
        }
      }
    }).catch((error: unknown) => {
      if (!cancelled) setNotice(error instanceof Error ? error.message : 'Could not restore code saved on the backend.');
    }).finally(() => { if (!cancelled) setSavedCodeLoaded(true); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!savedCodeLoaded || autoSaveVersion === 0) return;
    const timer = window.setTimeout(async () => {
      autoSaveTimerRef.current = null;
      setIsSavingCode(true);
      setEditorStatusMessage('Auto-saving…');
      try {
        await persistSavedCode(code, cases, language);
        setEditorStatusMessage('Auto-saved');
      } catch (error) {
        setEditorStatusMessage('Auto-save failed');
        setNotice(error instanceof Error ? `Auto-save failed: ${error.message}` : 'Auto-save failed.');
      } finally {
        setIsSavingCode(false);
      }
    }, 700);
    autoSaveTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (autoSaveTimerRef.current === timer) autoSaveTimerRef.current = null;
    };
  }, [savedCodeLoaded, autoSaveVersion, code, cases, language]);

  const addResult = useCallback((testCase: TestCase, result: WorkerResult): CaseResult => ({
    ...result,
    passed: !result.error && normalizeOutput(result.stdout) === normalizeOutput(testCase.expectedOutput),
  }), []);

  async function handleRun() {
    if (!activeCase) return;
    setEditorStatusMessage('');
    setShowSubmissionResults(false);
    setTestcaseExpanded(true);
    setEditorHeightSize(52);
    setNotice('');
    setIsRunning(true);
    try {
      const results = language === 'JavaScript' ? await runJavaScriptCases(code, [activeCase]) : await executePython(code, [activeCase]);
      const [result] = results;
      if (!result) throw new Error(`The ${language} runtime returned no result.`);
      const checkedResult = addResult(activeCase, result);
      setCaseResults((current) => ({ ...current, [activeCase.id]: checkedResult }));
      setNotice(result.error ? `${language} finished with a runtime error.` : checkedResult.passed ? 'Run passed · output matches expected output.' : 'Output mismatch · spaces and punctuation must match exactly.');
    } catch (error) {
      const message = error instanceof Error ? error.message : `${language} execution failed.`;
      setCaseResults((current) => ({ ...current, [activeCase.id]: { caseId: activeCase.id, stdout: '', error: message, runtimeMs: 0, passed: false } }));
      setNotice(message);
    } finally {
      setIsRunning(false);
    }
  }

  async function handleSubmit() {
    if (submitInFlightRef.current) return;
    if (!code.trim() || !cases.length) {
      const detail = !code.trim() ? `Add ${language} code in the editor before submitting.` : 'Add at least one test case before submitting.';
      setCompletionSubmission(null);
      setShowSubmissionResults(false);
      setNotice('Your test case is not passed.');
      showCelebrationPopup('submit-error', 3200, detail);
      return;
    }
    submitInFlightRef.current = true;
    setShowCelebration(false);
    if (celebrationTimerRef.current !== null) { window.clearTimeout(celebrationTimerRef.current); celebrationTimerRef.current = null; }
    setEditorStatusMessage('');
    setNotice('');
    setIsSubmitting(true);
    let testsEvaluated = false;
    let allCasesPassed = false;
    try {
      const rawResults = language === 'JavaScript' ? await runJavaScriptCases(code, cases) : await executePython(code, cases);
      const results = rawResults.map((result) => addResult(cases.find((item) => item.id === result.caseId) ?? cases[0], result));
      testsEvaluated = true;
      allCasesPassed = results.length === cases.length && results.length > 0 && results.every((result) => result.passed && !result.error);
      setCaseResults((current) => ({ ...current, ...Object.fromEntries(results.map((result) => [result.caseId, result])) }));
      const submission = await saveSubmission(code, results, cases, language);
      const accepted = allCasesPassed && submission.status === 'Accepted';
      setSubmissions((current) => [submission, ...current]);
      setLatestSubmission(submission);
      setCompletionSubmission(accepted ? submission : null);
      setShowSubmissionResults(true);
      setTestcaseExpanded(true);
      setEditorHeightSize(58);
      setActiveTab(accepted ? 'Description' : 'Submissions');
      if (accepted) showCelebrationPopup('submit', 3000);
      else {
        const failedNames = results.filter((result) => !result.passed || result.error).map((result) => cases.find((item) => item.id === result.caseId)?.name ?? result.caseId);
        const detail = allCasesPassed ? `The submission service returned ${submission.status}.` : `Failed test case(s): ${failedNames.join(', ') || 'one or more cases'}.`;
        showCelebrationPopup('submit-error', 3200, detail);
      }
      setNotice(accepted
        ? `Accepted · ${submission.passed}/${submission.total} test cases passed.`
        : allCasesPassed
          ? `Submission was not accepted (${submission.status}).`
          : `Your test case is not passed · ${submission.passed}/${submission.total} test cases passed.`);
    } catch (error) {
      setShowCelebration(false);
      const message = error instanceof Error ? error.message : 'Could not submit this program.';
      if (!testsEvaluated || !allCasesPassed) {
        showCelebrationPopup('submit-error', 3200, `Check your code and expected output. ${message}`);
        setNotice('Your test case is not passed.');
      } else setNotice(`Could not submit: ${message}`);
    } finally {
      setIsSubmitting(false);
      submitInFlightRef.current = false;
    }
  }

  function updateCase(id: string, patch: Partial<TestCase>) {
    setEditorStatusMessage('');
    userEditedCodeRef.current = true;
    setAutoSaveVersion((version) => version + 1);
    setShowSubmissionResults(false);
    setTestcaseExpanded(false);
    setEditorHeightSize(68);
    setCases((current) => current.map((item) => {
      if (item.id !== id) return item;
      if (patch.input !== undefined && (item.expectedOutput === item.input || item.expectedOutput === '')) {
        return { ...item, ...patch, expectedOutput: patch.input };
      }
      return { ...item, ...patch };
    }));
    setCaseResults((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function handleCodeChange(value: string) {
    if (value !== code) {
      setEditorStatusMessage('');
      userEditedCodeRef.current = true;
      setShowSubmissionResults(false);
      setTestcaseExpanded(false);
      setEditorHeightSize(68);
      codeHistoryRef.current.push(code);
      if (codeHistoryRef.current.length > 500) codeHistoryRef.current.shift();
      setCode(value);
      setAutoSaveVersion((version) => version + 1);
      setCaseResults({});
    }
  }

  function handleLanguageChange(next: string) {
    if (next !== 'JavaScript' && next !== 'Python 3.10') return;
    if (next === language) return;
    setLanguage(next);
    setEditorStatusMessage('');
    setDiagnostics([]);
    setCaseResults({});
    setShowSubmissionResults(false);
    setCompletionSubmission(null);
    setNotice(`${next} selected. Test cases remain unchanged.`);
    userEditedCodeRef.current = true;
    setAutoSaveVersion((version) => version + 1);
  }

  function handleUndo() {
    const previous = codeHistoryRef.current.pop();
    if (previous !== undefined) {
      userEditedCodeRef.current = true;
      setShowSubmissionResults(false);
      setTestcaseExpanded(false);
      setEditorHeightSize(68);
      setCode(previous);
      setAutoSaveVersion((version) => version + 1);
      setCaseResults({});
      setNotice('Last code edit undone.');
    } else setNotice('There are no code edits to undo.');
  }

  async function handleSaveCode(formattedCode: string) {
    if (!formattedCode.trim()) {
      setNotice('Your code is not filled.');
      showCelebrationPopup('save-error', 3200, `Add ${language} code in the editor before saving.`);
      return;
    }
    userEditedCodeRef.current = true;
    if (autoSaveTimerRef.current !== null) { window.clearTimeout(autoSaveTimerRef.current); autoSaveTimerRef.current = null; }
    setIsSavingCode(true);
    setEditorStatusMessage('Saving code…');
    try {
      await persistSavedCode(formattedCode, cases, language);
      setEditorStatusMessage('Saved to this playground');
      setNotice('');
      showCelebrationPopup('save', 2700);
    } catch (error) {
      setNotice(error instanceof Error ? `Could not save code: ${error.message}` : 'Could not save code to the backend.');
    } finally {
      setIsSavingCode(false);
    }
  }

  async function handleRestart() {
    if (isRunning || isSubmitting || isSavingCode) return;
    userEditedCodeRef.current = true;
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    setIsSavingCode(true);
    setEditorStatusMessage('Restarting playground…');
    try {
      await resetPlaygroundData();
      submissionsGenerationRef.current += 1;
      setAutoSaveVersion(0);
      const blankCase: TestCase = { id: 'case-reset', name: 'Case 1', input: '', expectedOutput: '' };
      setCode('');
      setLanguage('Python 3.10');
      setCases([blankCase]);
      setSelectedCaseId(blankCase.id);
      setCaseResults({});
      setDiagnostics([]);
      setSubmissions([]);
      setLatestSubmission(undefined);
      setSelectedSubmissionId('');
      setCompletionSubmission(null);
      setShowSubmissionResults(false);
      setShowCelebration(false);
      if (celebrationTimerRef.current !== null) { window.clearTimeout(celebrationTimerRef.current); celebrationTimerRef.current = null; }
      setLoadingSubmissions(false);
      setSubmissionsError('');
      setActiveTab('Submissions');
      setTestcaseExpanded(false);
      setEditorHeightSize(68);
      setFocusMode(false);
      setNotice('');
      setEditorStatusMessage('Fresh workspace');
      showCelebrationPopup('restart', 2700);
    } catch (error) {
      setNotice(error instanceof Error ? `Restart failed: ${error.message}` : 'Could not restart the playground.');
      setEditorStatusMessage('Restart failed');
    } finally {
      setIsSavingCode(false);
    }
  }

  function addCase() {
    if (cases.length >= 20) return;
    setShowSubmissionResults(false);
    setEditorHeightSize(68);
    userEditedCodeRef.current = true;
    setAutoSaveVersion((version) => version + 1);
    const number = cases.length + 1;
    const defaultInput = activeCase?.input ?? '';
    const testCase: TestCase = { id: `case-${crypto.randomUUID()}`, name: `Case ${number}`, input: defaultInput, inputPlaceholder: activeCase?.inputPlaceholder, expectedOutput: defaultInput };
    setCases((current) => [...current, testCase]);
    setSelectedCaseId(testCase.id);
    setTestcaseExpanded(false);
  }

  function removeCase(id: string) {
    if (cases.length <= 1) return;
    setShowSubmissionResults(false);
    setTestcaseExpanded(false);
    setEditorHeightSize(68);
    userEditedCodeRef.current = true;
    setAutoSaveVersion((version) => version + 1);
    const next = cases.filter((item) => item.id !== id).map((item, index) => ({ ...item, name: `Case ${index + 1}` }));
    setCases(next);
    if (selectedCaseId === id) setSelectedCaseId(next[0].id);
    setCaseResults((current) => { const copy = { ...current }; delete copy[id]; return copy; });
  }

  const submittedResults = cases.map((testCase) => ({ testCase, result: caseResults[testCase.id] })).filter((item) => item.result);
  const submittedPassCount = submittedResults.filter((item) => item.result?.passed).length;
  const allSubmittedPassed = submittedResults.length === cases.length && cases.length > 0 && submittedPassCount === cases.length;
  const noticeIsError = /error|wrong|failed|mismatch|not passed|not filled|could not|not accepted/i.test(notice);
  const isPartyCelebration = celebrationMode === 'submit' || celebrationMode === 'save';
  const celebrationTitle = celebrationMode === 'save' ? 'Your code has been saved!' : celebrationMode === 'restart' ? 'Your data is completely cleared' : celebrationMode === 'submit-error' ? 'Your test case is not passed' : celebrationMode === 'save-error' ? 'Your code is not filled' : 'All test cases passed!';
  const celebrationMessage = celebrationMode === 'save' ? 'Your latest code and test cases are safely stored.' : celebrationMode === 'restart' ? 'The playground has been reset after your confirmation.' : celebrationMode === 'submit-error' ? 'One or more test cases did not match the expected output.' : celebrationMode === 'save-error' ? `Add ${language} code in the editor before saving.` : 'Brilliant work — your solution is accepted!';
  const celebrationDetail = celebrationDetailOverride || (celebrationMode === 'save' ? 'Saved just now' : celebrationMode === 'restart' ? 'Saved code, test cases and submission history: cleared' : celebrationMode === 'submit-error' ? 'Review the failing case and try again.' : celebrationMode === 'save-error' ? 'Nothing was saved.' : `✓ ${completionSubmission?.passed ?? cases.length}/${completionSubmission?.total ?? cases.length} test cases passed`);
  const celebrationLeftIcon = celebrationMode === 'restart' ? '😔' : celebrationMode.endsWith('error') ? '❌' : '🎉';
  const celebrationRightIcon = celebrationMode === 'restart' ? '🥀' : celebrationMode.endsWith('error') ? '⚠️' : '🥳';

  function renderLeftContent() {
    if (activeTab === 'Submissions') return <SubmissionsPanel
      submissions={submissions}
      language={language}
      latest={latest}
      selectedSubmissionId={selectedSubmissionId}
      loading={loadingSubmissions}
      error={submissionsError}
      onView={(submission) => {
        const loadedCaseCount = submission.cases?.length ?? 0;
        userEditedCodeRef.current = true;
        setAutoSaveVersion((version) => version + 1);
        setSelectedSubmissionId(submission.id);
        if (submission.code !== undefined) setCode(submission.code);
        if (submission.language === 'JavaScript' || submission.language === 'Python 3.10') setLanguage(submission.language);
        if (submission.cases?.length) {
          setCases(submission.cases);
          setSelectedCaseId(submission.cases[0].id);
          setCaseResults({});
        }
        setShowSubmissionResults(false);
        setTestcaseExpanded(false);
        setEditorHeightSize(68);
        setEditorStatusMessage(`Loaded ${loadedCaseCount} test ${loadedCaseCount === 1 ? 'case' : 'cases'} · Ready`);
        setNotice(`Loaded this submission with ${loadedCaseCount} saved test ${loadedCaseCount === 1 ? 'case' : 'cases'}.`);
      }}
    />;
    if (activeTab === 'Description') return <section className="detail-pane">
      {completionSubmission && <article className="completion-card" role="status">
        <div className="completion-icon"><span className="material-symbols-outlined" aria-hidden="true">celebration</span></div>
        <div className="completion-copy"><strong>All test cases passed!</strong><span>Accepted · {completionSubmission.passed}/{completionSubmission.total} test cases completed</span><small>Your solution is looking good. Keep it up!</small></div>
        <button type="button" className="completion-close" aria-label="Close completion card" title="Close" onClick={() => setCompletionSubmission(null)}><span className="material-symbols-outlined" aria-hidden="true">close</span></button>
      </article>}
      <div className="detail-kicker">Problem description</div>
      <h2>Hello World</h2>
      <p>Read the sample input and print it back exactly as shown.</p>
      <h3>Requirements</h3><ul className="problem-points"><li>Read one line of text from standard input.</li><li>Print the same text without changing it.</li></ul>
      <h3>Sample input</h3><pre className="example-box">Hello World</pre>
      <h3>Expected output</h3><pre className="example-box">Hello World</pre>
      <div className="detail-divider" />
      <p className="muted-copy">Your program is evaluated against the test cases in the panel on the right.</p>
    </section>;
    return null;
  }

  return <div className={`app-shell theme-${theme} ${focusMode ? 'focus-mode' : ''}`}>
    <header className="top-header">
      <div className="course-title"><button className="back-button" type="button" aria-label="Back to problem description" title="Back to problem description" onClick={() => { setActiveTab('Description'); setFocusMode(false); }}><span className="material-symbols-outlined" aria-hidden="true">home</span><span>Back</span></button></div>
      <div className="theme-toggle" aria-label="Color theme"><button type="button" className="active" onClick={() => setTheme((current) => current === 'light' ? 'dark' : 'light')} aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`} title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}><span className="material-symbols-outlined" aria-hidden="true">palette</span></button></div>
    </header>

    <main className={`workspace ${focusMode || leftPaneSize <= 14 ? 'sidebar-compact' : ''}`} ref={workspaceRef} style={{ gridTemplateColumns: `${focusMode ? `${focusPaneWidth}px` : `minmax(64px, ${leftPaneSize}fr)`} 14px ${focusMode ? 'minmax(240px, 1fr)' : `minmax(240px, ${100 - leftPaneSize}fr)`}` }}>
      <aside className="left-pane">
        <WorkspaceTabs activeTab={activeTab} onChange={setActiveTab} compact={focusMode || leftPaneSize <= 14} />
        <div className="left-content" key={activeTab}>{renderLeftContent()}</div>
      </aside>
      <div className="resize-handle resize-width" role="separator" aria-label="Resize description and editor panes" aria-orientation="vertical" tabIndex={0} onPointerDown={(event) => beginResize(event, 'width')} onPointerMove={moveResize} onPointerUp={endResize} onPointerCancel={endResize} onKeyDown={(event) => {
        if (focusMode) {
          const maxWidth = Math.max(52, (workspaceRef.current?.getBoundingClientRect().width ?? 600) - 284);
          if (event.key === 'ArrowLeft') setFocusPaneWidth((value) => Math.max(52, value - 24));
          if (event.key === 'ArrowRight') setFocusPaneWidth((value) => Math.min(maxWidth, value + 24));
          if (event.key === 'Home') setFocusPaneWidth(52);
          if (event.key === 'End') setFocusPaneWidth(maxWidth);
        } else {
          if (event.key === 'ArrowLeft') setLeftPaneSize((value) => Math.max(5, value - 2));
          if (event.key === 'ArrowRight') setLeftPaneSize((value) => Math.min(92, value + 2));
          if (event.key === 'Home') setLeftPaneSize(5);
          if (event.key === 'End') setLeftPaneSize(92);
        }
      }}><span /></div>

      <section className="right-pane" ref={rightPaneRef} aria-label="Editor and test cases" style={{ gridTemplateRows: `minmax(180px, ${editorHeightSize}fr) 12px minmax(${showSubmissionResults ? 180 : 130}px, ${100 - editorHeightSize}fr)` }}>
        <CodeEditor
          code={code}
          submissionLoadKey={selectedSubmissionId}
          statusMessage={editorStatusMessage}
          language={language}
          onLanguageChange={handleLanguageChange}
          isRunning={isRunning}
        isSubmitting={isSubmitting}
        isSavingCode={isSavingCode}
          fontSize={fontSize}
          errorLine={errorLine}
          errorMessage={activeError}
          diagnostics={diagnostics}
          focusMode={focusMode}
          onCodeChange={handleCodeChange}
          onRun={handleRun}
          onSubmit={handleSubmit}
          onFontSizeChange={setFontSize}
          onSave={handleSaveCode}
          onUndo={handleUndo}
          onReset={handleRestart}
          onToggleFocus={() => setFocusMode((value) => !value)}
        />
        <div className="resize-handle resize-height" role="separator" aria-label="Resize editor and test cases" aria-orientation="horizontal" tabIndex={0} onPointerDown={(event) => beginResize(event, 'height')} onPointerMove={moveResize} onPointerUp={endResize} onPointerCancel={endResize} onKeyDown={(event) => { if (event.key === 'ArrowUp') { setEditorHeightSize((value) => { const next = Math.min(80, value + 2); setTestcaseExpanded(next < 55); return next; }); } if (event.key === 'ArrowDown') { setEditorHeightSize((value) => { const next = Math.max(25, value - 2); setTestcaseExpanded(next < 55); return next; }); } if (event.key === 'Home') { setEditorHeightSize(25); setTestcaseExpanded(true); } if (event.key === 'End') { setEditorHeightSize(80); setTestcaseExpanded(false); } }}><span /></div>
        <TestcasePanel
          cases={cases}
          selectedCaseId={selectedCaseId}
          isExpanded={testcaseExpanded}
          isSubmitted={showSubmissionResults}
          results={caseResults}
          allPassed={allSubmittedPassed}
          onCancelSubmission={() => { setShowSubmissionResults(false); setTestcaseExpanded(false); setEditorHeightSize(68); setNotice('Submission results dismissed.'); }}
          onToggleExpanded={() => setTestcaseExpanded((value) => { const next = !value; setEditorHeightSize(next ? 42 : 68); return next; })}
          onSelect={setSelectedCaseId}
          onAdd={addCase}
          onRemove={removeCase}
          onChange={updateCase}
        />
        <div className={`toast-message ${notice ? 'shown' : ''}`} role={noticeIsError ? 'alert' : 'status'} aria-live={noticeIsError ? 'assertive' : 'polite'} onContextMenu={(event) => { event.preventDefault(); setNotice(''); }}>
          <span className={noticeIsError ? 'toast-error-icon' : 'toast-success-icon'}><span className="material-symbols-outlined" aria-hidden="true">{noticeIsError ? 'error' : 'check_circle'}</span></span>
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss message" title="Dismiss message" onClick={() => setNotice('')}><span className="material-symbols-outlined" aria-hidden="true">close</span></button>
        </div>
      </section>
    </main>
    {showCelebration && <div className={`celebration-overlay celebration-${celebrationMode}`} role={celebrationMode.endsWith('error') ? 'alert' : 'status'} aria-live={celebrationMode.endsWith('error') ? 'assertive' : 'polite'} aria-label={celebrationTitle}>
      {isPartyCelebration && <div className="celebration-particles" aria-hidden="true">{Array.from({ length: 32 }, (_, index) => <span key={index} style={{ left: `${(index * 37 + 13) % 100}%`, animationDelay: `${(index % 8) * .035}s`, fontSize: `${20 + ((index * 7) % 4) * 5}px` }}>{celebrationEmojis[index % celebrationEmojis.length]}</span>)}</div>}
      {isPartyCelebration && <div className="celebration-star-burst" aria-hidden="true">{Array.from({ length: 20 }, (_, index) => <span key={index} style={{ '--spark-angle': `${index * 18}deg`, '--spark-distance': `${105 + (index % 4) * 26}px`, animationDelay: `${(index % 5) * .035}s`, fontSize: `${20 + (index % 3) * 8}px` } as CSSProperties}>{celebrationSparks[index % celebrationSparks.length]}</span>)}</div>}
      <div className={`celebration-card celebration-card-${celebrationMode}`}><span className="celebration-card-emoji" aria-hidden="true">{celebrationLeftIcon}</span><div><strong>{celebrationTitle}</strong><span>{celebrationMessage}</span><small>{celebrationDetail}</small></div><span className="celebration-card-emoji" aria-hidden="true">{celebrationRightIcon}</span></div>
    </div>}
  </div>;
}
