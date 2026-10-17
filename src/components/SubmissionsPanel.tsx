import type { Submission } from '../types';

interface SubmissionsPanelProps {
  submissions: Submission[];
  language: string;
  latest?: Submission;
  selectedSubmissionId?: string;
  loading: boolean;
  error: string;
  onView: (submission: Submission) => void;
}

function displayStatus(status: Submission['status']) {
  return status === 'Accepted' ? 'Accepted' : status;
}

export function SubmissionsPanel({ submissions, language, latest, selectedSubmissionId, loading, error, onView }: SubmissionsPanelProps) {
  const ordered = submissions.map((submission, originalIndex) => ({ submission, originalIndex }))
    .sort((a, b) => (b.submission.createdAt ?? '').localeCompare(a.submission.createdAt ?? '') || a.originalIndex - b.originalIndex)
    .map(({ submission }) => submission);

  return <div className="submissions-panel">
    <article className="accepted-card">
      <div className="accepted-top"><strong className={latest ? (latest.status === 'Accepted' ? 'accepted-label' : 'rejected-label') : 'accepted-label'}>{latest && <span className="material-symbols-outlined summary-status-icon" aria-hidden="true">{latest.status === 'Accepted' ? 'check_circle' : 'cancel'}</span>}{latest ? (latest.status === 'Accepted' ? 'Yes' : 'No') : 'Not submitted'}</strong><span className={latest?.status === 'Accepted' ? 'pass-count' : 'pass-count muted-count'}>{latest ? `${latest.passed}/${latest.total} Testcases Passed` : '0 submissions'}</span></div>
      <div className="accepted-date">{latest?.date ?? 'Your latest result will appear here'}</div>
      <div className="accepted-meta"><div><span>Runtime</span><b>{latest ? `${latest.runtimeMs.toFixed(2)} ms` : '—'}</b></div><div><span>Language</span><b>{latest ? latest.language.replace(' 3.10', '') : language.replace(' 3.10', '')}</b></div></div>
    </article>

    <div className="submissions-heading"><h2>Submissions</h2><span className="count-badge">{ordered.length}</span></div>
    <section className="submissions-history-card" aria-label="Submission history">
      <div className="history-table" role="table" aria-label="Submissions, newest first">
        <div className="history-row history-header" role="row"><span role="columnheader">Date</span><span role="columnheader">Runtime</span><span role="columnheader">Language</span><span role="columnheader">Status</span><span role="columnheader">Cases</span></div>
        {ordered.map((submission) => {
          const caseCount = submission.cases?.length ?? submission.total;
          return <button key={submission.id} type="button" className={`history-row history-entry ${selectedSubmissionId === submission.id ? 'is-selected' : ''}`} role="row" aria-selected={selectedSubmissionId === submission.id} aria-label={`Open ${displayStatus(submission.status)} submission from ${submission.date}; ${caseCount} test cases`} title="Load this submission's code and test cases into the editor" onClick={() => onView(submission)}>
            <span className="history-date" role="cell">{submission.date}</span>
            <span className="history-runtime" role="cell">{submission.runtimeMs.toFixed(2)} ms</span>
            <span className="history-language" role="cell">{submission.language.replace(' 3.10', '')}</span>
            <span role="cell"><span className={`history-status ${submission.status === 'Accepted' ? 'history-status-good' : 'history-status-bad'}`} title={displayStatus(submission.status)} aria-label={displayStatus(submission.status)}><span className="material-symbols-outlined" aria-hidden="true">{submission.status === 'Accepted' ? 'check_circle' : 'cancel'}</span><span>{submission.status === 'Accepted' ? 'Yes' : 'No'}</span></span></span>
            <span className="history-case-count" role="cell">{caseCount}</span>
          </button>;
        })}
        {!loading && ordered.length === 0 && <div className="empty-submissions">No submissions yet.</div>}
        {loading && <div className="table-note"><span className="mini-spinner" /> Loading submissions…</div>}
        {error && <div className="table-note error-note">{error}</div>}
      </div>
      {ordered.length > 0 && <div className="table-note">Select a row to load its saved code and test cases.</div>}
    </section>
  </div>;
}
