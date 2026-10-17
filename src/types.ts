export type WorkspaceTab = 'Description' | 'Submissions';

export interface TestCase {
  id: string;
  name: string;
  input: string;
  inputPlaceholder?: string;
  expectedOutput: string;
}

export interface CaseResult {
  caseId: string;
  stdout: string;
  error: string;
  runtimeMs: number;
  passed: boolean;
}

export interface CodeDiagnostic {
  line: number;
  column?: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface Submission {
  id: string;
  createdAt?: string;
  date: string;
  runtimeMs: number;
  language: string;
  status: 'Accepted' | 'Wrong Answer' | 'Runtime Error';
  passed: number;
  total: number;
  code?: string;
  cases?: TestCase[];
}

export interface PlaygroundConfig {
  title: string;
  language: string;
  runtime: string;
  initialCode: string;
  initialCases: TestCase[];
  submissions: Submission[];
}
