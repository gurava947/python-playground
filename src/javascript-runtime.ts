import type { CodeDiagnostic, TestCase } from './types';

export interface JavaScriptRunResult {
  caseId: string;
  stdout: string;
  error: string;
  runtimeMs: number;
}

const functionBody = (source: string) => `return (async () => {\n${source}\n})();`;

/** Compile-only validation: the returned function is never invoked here. */
export function inspectJavaScriptSyntax(source: string): CodeDiagnostic[] {
  if (!source.trim()) return [];
  try {
    new Function(
      'console', 'input', 'prompt', 'print', 'window', 'document', 'fetch', 'XMLHttpRequest',
      'WebSocket', 'Worker', 'alert', 'confirm', 'open', 'globalThis', 'self', 'parent', 'top',
      functionBody(source),
    );
    return [];
  } catch (error) {
    const syntaxError = error instanceof Error ? error : new Error(String(error));
    const location = syntaxError.stack?.match(/<anonymous>:(\d+):(\d+)/);
    const line = location ? Math.max(1, Number(location[1]) - 2) : 1;
    const column = location ? Math.max(1, Number(location[2]) - 1) : 1;
    return [{ line, column, severity: 'error', message: syntaxError.message || 'JavaScript syntax error.' }];
  }
}

const sandboxDocument = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; connect-src 'none'; img-src 'none'; style-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<script>
window.addEventListener('message', async function (event) {
  if (event.source !== parent || !event.data || event.data.type !== 'run') return;
  const requestId = event.data.requestId;
  const output = [];
  const inputLines = String(event.data.input == null ? '' : event.data.input)
    .replaceAll(String.fromCharCode(13), '').split(String.fromCharCode(10));
  let inputIndex = 0;
  const readInput = () => inputLines[inputIndex++] ?? '';
  const asText = (value) => {
    if (typeof value === 'string') return value;
    try { const serialized = JSON.stringify(value); return serialized === undefined ? String(value) : serialized; }
    catch { return String(value); }
  };
  const log = (...values) => output.push(values.map(asText).join(' '));
  const safeConsole = { log, info: log, warn: log, error: log, debug: log, table: log };
  try {
    const program = new Function(
      'console', 'input', 'prompt', 'print', 'window', 'document', 'fetch', 'XMLHttpRequest',
      'WebSocket', 'Worker', 'alert', 'confirm', 'open', 'globalThis', 'self', 'parent', 'top',
      'return (async () => {\\n' + String(event.data.code || '') + '\\n})();'
    );
    await program(safeConsole, readInput, readInput, log, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined);
    parent.postMessage({ requestId, stdout: output.join('\\n'), error: '' }, '*');
  } catch (error) {
    parent.postMessage({ requestId, stdout: output.join('\\n'), error: error && (error.stack || error.message) || String(error) }, '*');
  }
});
</script>`;

export function runJavaScriptCase(source: string, testCase: Pick<TestCase, 'id' | 'input'>, timeoutMs = 10_000): Promise<JavaScriptRunResult> {
  const startedAt = performance.now();
  const requestId = crypto.randomUUID();
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.title = 'Isolated JavaScript execution';
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;visibility:hidden;';

  return new Promise((resolve) => {
    let settled = false;
    let timeoutId = 0;
    const finish = (stdout: string, error: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      window.removeEventListener('message', onMessage);
      frame.remove();
      resolve({ caseId: testCase.id, stdout, error, runtimeMs: Math.max(0.01, performance.now() - startedAt) });
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.data?.requestId !== requestId) return;
      finish(typeof event.data.stdout === 'string' ? event.data.stdout : '', typeof event.data.error === 'string' ? event.data.error : '');
    };

    window.addEventListener('message', onMessage);
    timeoutId = window.setTimeout(() => finish('', `JavaScript execution timed out after ${Math.round(timeoutMs / 1000)} seconds.`), timeoutMs);
    frame.onload = () => frame.contentWindow?.postMessage({ type: 'run', requestId, code: source, input: testCase.input }, '*');
    frame.srcdoc = sandboxDocument;
    document.body.appendChild(frame);
  });
}

export async function runJavaScriptCases(source: string, cases: Pick<TestCase, 'id' | 'input'>[], timeoutMs = 10_000): Promise<JavaScriptRunResult[]> {
  const results: JavaScriptRunResult[] = [];
  for (const testCase of cases) results.push(await runJavaScriptCase(source, testCase, timeoutMs));
  return results;
}
