# Implementation Plan — Python Coding Playground

## Goal and implementation

Recreate the supplied coding-practice screenshots as a reusable React playground, using a Node.js/Express-only application backend. The updated user requirement is real Python 3.10 execution rather than simulated output. Use a Pyodide release that embeds CPython 3.10 in a Web Worker in the browser; keep arbitrary user code away from the Express server. The worker accepts code and per-case input, captures stdout and exceptions, and is terminated/recreated if an execution exceeds its time limit. Express provides the demo submissions API and serves the frontend/Preview. This is a demo integration surface; production authentication, persistent storage, and other external backend integrations are out of scope.

The React `Playground` component will take a configuration object for title, language/runtime label, initial code, test cases, submission data, and callbacks. Separate components will own the header, tabs, submissions summary/history, editor, and test case panel. The editor starts with `print("Hello World")`. Run executes the code against the selected case and shows stdout/errors; Submit executes the configured cases, compares normalized output to expected output, and updates the visible accepted/rejected summary and local demo history. Cases can be added, edited, and removed. All user-facing interface copy follows the English-language screenshot.

Use Vite + React + TypeScript for the frontend, Node.js + Express for the server, and pnpm with an exact package-manager pin and checked-in script/build permission configuration. Express should host Vite in middleware mode in development and serve the built frontend in production, on the configured Preview listener. Keep the UI in English to match the screenshots; explain project status in Telugu when replying to the user.

## Project structure

- `src/main.tsx`: React entry point.
- `src/components/Playground.tsx`: reusable workspace shell, state orchestration, and configurable props.
- `src/components/CodeEditor.tsx`: line-numbered code editor and editor actions.
- `src/components/WorkspaceTabs.tsx`: Description, Submissions, Tutorial, Discuss, and submission-scope controls.
- `src/components/TestcasePanel.tsx`: editable test cases, expected output, and execution results.
- `src/config/defaultPlayground.ts`: reusable demo program configuration and submission fixtures.
- `public/python.worker.js`: browser-side Pyodide loading and bounded Python execution.
- `server/index.mjs`: Express API and Vite/static serving.
- `scripts/copy-pyodide.mjs`: make the pinned Pyodide distribution available as same-origin public assets.
- `public/manus-routes.json`: declared website routes.

## Visual design

Use the user-supplied screenshot as the design source; do not introduce another visual direction.

- **Design movement:** faithful recreation of a contemporary online coding-practice IDE.
- **Core principles:** compact information density; clear separation between workspace navigation, editor, and tests; restrained status colors; controls remain easy to locate.
- **Color philosophy:** near-white surfaces and pale dividers reproduce the app chrome; a deep navy editor provides a focused work surface; the reference's purple accent identifies selected tabs and the primary Submit action; green is reserved for accepted/passed status.
- **Layout paradigm:** a full-height desktop workspace split between a narrow submissions/navigation rail and a broad editor/testcase column. On small screens, stack the panes while preserving control order.
- **Signature elements:** thin lavender active-tab underline; rounded-but-subtle bordered submission cards; dark editor canvas with a distinct line-number gutter.
- **Interaction philosophy:** preserve the reference's tab and toggle organization; give Run and Submit explicit progress and result feedback; keep editable test cases adjacent to results.
- **Animation:** minimal, short transitions for tab selection, button loading, and result status; no decorative motion.
- **Typography system:** system sans-serif for application UI and a standard monospace stack for code, test input, and output; tight, readable hierarchy matching the compact reference.
- **Brand essence:** a practical, reusable coding workspace for programming practice; precise, approachable, reusable.
- **Brand voice:** concise coding-tool labels. Examples: “Run” and “1/1 Testcases Passed.”
- **Wordmark & logo:** retain the reference's simple text header and avoid inventing a prominent logo in the product surface.
- **Signature brand color:** reference-matched violet for active and primary actions.
