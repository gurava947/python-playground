# Python and JavaScript Coding Playground

A code editor that runs and tests Python 3.10 and JavaScript in the browser.

**[Open the live app](https://python-playground-chi.vercel.app/)** | [More projects by Guravaiah Kukka](https://guravaportfolio.vercel.app/)

- Python 3.10 in the browser through WebAssembly, and JavaScript in an isolated frame.
- Test cases, live error checks, autosave and a history of the last 50 submissions.

**Built with:** React.js, TypeScript, Python, Pyodide, Express.js

A responsive React 19 and TypeScript coding playground with browser-side Python 3.10 execution through Pyodide, an isolated iframe-based JavaScript runner, and an Express API for saved code, test cases, and submission history.

## Run and build

Install dependencies with `pnpm install`, start the app with `pnpm dev`, and create a production build with `pnpm build`. The local server listens on port 3000 by default; `PORT` and `PLAYGROUND_DATA_FILE` can be set to choose another port and persistence file.

## Vercel deployment

The repository includes `vercel.json` with a frozen pnpm install command, a Vercel-specific build command, and `dist` as the static output directory. Vercel uses the checked-in `pnpm-lock.yaml`; no separate manual `npm install` or committed `node_modules` directory is required. The Vercel build uses Node.js 20.19 or newer and runs `pnpm run build:vercel`, which prepares the Pyodide browser assets and builds with the Vercel storage mode. To verify locally, run `pnpm install --frozen-lockfile` and `pnpm run build:vercel`.

Vercel serves the static frontend and does not run the local Express JSON-file API. In Vercel mode, saved code, test cases, selected language, and submission history are stored in that browser's local storage, so they survive refreshes in the same browser profile. They are not shared across devices or users; shared cloud persistence requires a configured database. Local `pnpm dev` continues to use the Express API and `.data/saved-code.json`.

## Languages and execution

Choose **Python 3.10** or **JavaScript** from the editor toolbar. Python runs in the Pyodide WebAssembly runtime. JavaScript runs inside a sandboxed iframe and supports `console.log`, `print`, `input()` and `prompt()` for testcase input/output. Each testcase gets its own run, and a 10-second timeout limits JavaScript execution. JavaScript syntax is checked in the browser before running. The iframe intentionally does not provide DOM access or network connections to user code.

The language selector offers only Python 3.10 and JavaScript.

## Testcases and persistence

Code and custom testcases are automatically saved after a 700 ms pause and restored later, with the selected language stored alongside them. Local development uses the Express backend; the Vercel build uses browser local storage. The Save button confirms success with a themed notification. Run executes the selected testcase; Submit executes every testcase and stores the result snapshot. Output comparison preserves spaces, tabs, commas, and punctuation; CRLF/CR line endings are normalized to LF, and one final newline is ignored. A 50-record newest-first submission history is retained. Selecting a submission restores its code, testcases, and supported language.

Empty saves are rejected with “Your code is not filled”; submissions are accepted only when every testcase matches. Restart requires explicit confirmation and clears saved code, testcase contents, selected language, and submission history; its confirmation feedback uses a non-celebratory reset style.

## Editor and UI

The editor provides language-aware syntax coloring and live diagnostics. Tab/arrow-key completion offers language keywords, built-ins, common methods, locally defined names, and function/control-flow templates; parentheses, brackets, braces, and quotes auto-pair, and an existing closing delimiter is skipped. Suggestions have a touch-friendly close control. The accessible theme picker has 11 built-in palettes (including five red-family palettes), preset color dots, an RGB/Hex custom color picker, and persistent editor palettes. Light/dark mode also persists in browser storage. The toolbar and testcase/output surfaces follow the selected theme and adapt to phone, tablet, and desktop widths.

Successful submissions display a themed completion card and three-second celebratory overlay. Run, submit, cancel, save, and restart notices use themed styling. Python's standard library and supported Pyodide packages are available; arbitrary CPython packages, native OS libraries, and external services are not guaranteed to work in-browser.

## AI note

Suggestions are implemented as local, deterministic editor completions; the app does not send source code to an AI service or require an AI API key. An AI-generated helper could be added later as an explicit opt-in service, but is not part of this build.
