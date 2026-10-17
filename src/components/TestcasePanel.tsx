import { useLayoutEffect, useRef } from 'react';
import type { CaseResult, TestCase } from '../types';

interface TestcasePanelProps {
  cases: TestCase[];
  selectedCaseId: string;
  isExpanded: boolean;
  isSubmitted: boolean;
  results: Record<string, CaseResult>;
  allPassed: boolean;
  onCancelSubmission: () => void;
  onToggleExpanded: () => void;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onChange: (id: string, patch: Partial<TestCase>) => void;
}

export function TestcasePanel({ cases, selectedCaseId, isExpanded, isSubmitted, results, allPassed, onCancelSubmission, onToggleExpanded, onSelect, onAdd, onRemove, onChange }: TestcasePanelProps) {
  const activeCase = cases.find((item) => item.id === selectedCaseId) ?? cases[0];
  const passedCount = cases.filter((item) => results[item.id]?.passed).length;
  const allCasesPassed = cases.length > 0 && passedCount === cases.length;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const expectedRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    for (const area of [inputRef.current, expectedRef.current]) {
      if (!area) continue;
      area.style.height = 'auto';
      const maxHeight = Math.min(420, Math.max(160, window.innerHeight * .42));
      area.style.height = `${Math.min(maxHeight, Math.max(76, area.scrollHeight))}px`;
    }
  }, [activeCase?.input, activeCase?.expectedOutput, selectedCaseId]);

  const activeResult = activeCase ? results[activeCase.id] : undefined;
  return (
    <section className={`testcase-panel ${isExpanded ? 'is-expanded' : ''} ${isSubmitted ? 'is-submitted' : ''}`} aria-label="Test cases">
      <button className="testcase-heading" type="button" onClick={onToggleExpanded} aria-expanded={isExpanded}>
        <span className="testcase-title"><span className={`testcase-check${allCasesPassed ? ' is-passed' : ''}`} aria-hidden="true">✓</span> Testcases{isSubmitted ? ' · submitted' : ''}</span>
        <span className="testcase-heading-actions"><span aria-hidden="true">⛶</span><span aria-hidden="true">{isExpanded ? '⌄' : '⌃'}</span></span>
      </button>
      {isSubmitted ? <div className="submitted-testcase-view" aria-label="Submitted test case results">
        <div className="submitted-case-list">
          {cases.map((testCase) => {
            const result = results[testCase.id];
            const passed = Boolean(result?.passed);
            return <article key={testCase.id} className={`submitted-case-card ${passed ? 'submitted-case-passed' : 'submitted-case-failed'}`}>
              <div className="submitted-case-heading">
                <span className="material-symbols-outlined" aria-hidden="true">{passed ? 'check_circle' : 'error'}</span>
                <strong>{testCase.name}</strong>
                <span className="submitted-case-status">{result?.error ? 'Runtime error' : passed ? 'Passed' : 'Failed'}</span>
                <small>{result ? `${result.runtimeMs.toFixed(2)} ms` : 'Not run'}</small>
              </div>
              <div className="submitted-case-values">
                <div><span>Input</span><pre>{testCase.input || '(empty input)'}</pre></div>
                <div><span>Expected</span><pre>{testCase.expectedOutput || '(empty output)'}</pre></div>
                <div className={!passed ? 'submitted-actual-mismatch' : ''}><span>Actual</span><pre>{result?.error || result?.stdout || '(no output)'}</pre></div>
              </div>
            </article>;
          })}
        </div>
        <div className={`submitted-testcase-summary ${allPassed ? 'summary-all-passed' : 'summary-has-failures'}`}>
          <span className="material-symbols-outlined" aria-hidden="true">{allPassed ? 'check_circle' : 'error'}</span>
          <strong>{allPassed ? 'All test cases passed!' : `${passedCount} of ${cases.length} test cases passed`}</strong>
          <button type="button" className="cancel-submission-results" onClick={onCancelSubmission}>Cancel</button>
        </div>
      </div> : activeCase && <div className="testcase-body">
        <div className="case-tabs" role="tablist" aria-label="Test cases">
          {cases.map((item) => {
            const result = results[item.id];
            const passed = Boolean(result?.passed);
            const failed = Boolean(result && !result.passed);
            return <div className="case-tab-wrap" key={item.id}>
            <button className={`case-tab ${item.id === activeCase.id ? 'active' : ''}${passed ? ' case-tab-passed' : failed ? (result?.error ? ' case-tab-error' : ' case-tab-failed') : ''}`} type="button" role="tab" aria-selected={item.id === activeCase.id} title={`${item.name}${passed ? ' — passed' : failed ? ' — failed' : ''}`} onClick={() => onSelect(item.id)}>{passed && <span className="material-symbols-outlined case-tab-mark" aria-hidden="true">check_circle</span>}{failed && <span className="material-symbols-outlined case-tab-mark" aria-hidden="true">error</span>}{item.name}</button>
            {cases.length > 1 && <button className="case-remove" type="button" aria-label={`Remove ${item.name}`} title={`Remove ${item.name}`} onClick={() => onRemove(item.id)}>×</button>}
          </div>;
          })}
          <button className="add-case" type="button" onClick={onAdd} aria-label={cases.length >= 20 ? 'Maximum of 20 test cases reached' : 'Add test case'} title={cases.length >= 20 ? 'Maximum of 20 test cases' : 'Add test case'} disabled={cases.length >= 20}>+</button>
        </div>
        <div className="case-input-area">
          <label className="case-label" htmlFor="testcase-input">Input</label>
          <textarea ref={inputRef} id="testcase-input" className="testcase-textarea" value={activeCase.input} onChange={(event) => onChange(activeCase.id, { input: event.target.value })} placeholder={activeCase.inputPlaceholder ?? 'Enter input required by this question'} spellCheck={false} />
          <label className="case-label expected-label" htmlFor="testcase-expected">Expected output</label>
          <textarea ref={expectedRef} id="testcase-expected" className="testcase-textarea expected-textarea" value={activeCase.expectedOutput} onChange={(event) => onChange(activeCase.id, { expectedOutput: event.target.value })} placeholder="Enter expected output" spellCheck={false} />
          {activeResult && <article className={`case-result output-review ${activeResult.error ? 'result-error' : activeResult.passed ? '' : 'result-fail'}`} role="status" aria-live="polite">
            <div className="result-heading"><strong>Output review</strong><span>{activeResult.error ? 'Runtime error' : activeResult.passed ? 'Matches expected output' : 'Does not match expected output'}</span><small>{activeResult.runtimeMs.toFixed(2)} ms</small></div>
            <pre>{activeResult.error || activeResult.stdout || '(no output)'}</pre>
          </article>}
        </div>
      </div>}
    </section>
  );
}
