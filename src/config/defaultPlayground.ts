import type { PlaygroundConfig } from '../types';

export const defaultPlayground: PlaygroundConfig = {
  title: 'CODING PRACTICE - I',
  language: 'Python 3.10',
  runtime: 'Python',
  initialCode: 'text = input()\nprint(text)',
  initialCases: [
    { id: 'case-1', name: 'Case 1', input: 'Hello World', inputPlaceholder: 'Sample input for this problem', expectedOutput: 'Hello World' },
  ],
  // Submission history starts empty and is populated only by submissions made in this session.
  submissions: [],
};
