import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties } from 'react';
import type { CodeDiagnostic } from '../types';

interface CodeEditorProps {
  code: string;
  submissionLoadKey?: string;
  statusMessage?: string;
  language: string;
  onLanguageChange: (language: string) => void;
  isRunning: boolean;
  isSubmitting: boolean;
  isSavingCode: boolean;
  fontSize: number;
  errorLine?: number;
  errorMessage?: string;
  diagnostics: CodeDiagnostic[];
  focusMode: boolean;
  onCodeChange: (value: string) => void;
  onRun: () => void;
  onSubmit: () => void;
  onFontSizeChange: (value: number) => void;
  onSave: (formattedCode: string) => void;
  onUndo: () => void;
  onReset: () => void;
  onToggleFocus: () => void;
}

interface CompletionSuggestion { label: string; kind: string; insertText?: string }
type EditorTheme = 'midnight' | 'dracula' | 'light' | 'solarized' | 'monokai' | 'sepia' | 'crimson' | 'ruby' | 'ember' | 'candy' | 'sunset' | 'custom';
const editorThemes: Exclude<EditorTheme, 'custom'>[] = ['midnight', 'dracula', 'light', 'solarized', 'monokai', 'sepia', 'crimson', 'ruby', 'ember', 'candy', 'sunset'];
const customPaletteColors = [
  { label: 'Ruby red', color: '#ff365e' }, { label: 'Coral red', color: '#ff644d' },
  { label: 'Ocean blue', color: '#4389ff' }, { label: 'Lagoon teal', color: '#18a999' },
  { label: 'Forest green', color: '#56a83c' }, { label: 'Violet', color: '#9c5cff' },
  { label: 'Amber', color: '#ffb22c' },
] as const;

function getStoredEditorTheme(): EditorTheme {
  try {
    const saved = window.localStorage.getItem('python-playground-editor-theme');
    if (saved === 'custom' || editorThemes.some((theme) => theme === saved)) return saved as EditorTheme;
  } catch { /* Use the default palette when storage is unavailable. */ }
  return 'midnight';
}

function getStoredCustomColor() {
  try {
    const saved = window.localStorage.getItem('python-playground-custom-color');
    if (saved && /^#[0-9a-f]{6}$/i.test(saved)) return saved.toLowerCase();
  } catch { /* Use the default custom accent when storage is unavailable. */ }
  return customPaletteColors[0].color;
}

const pythonCompletions: CompletionSuggestion[] = [
  ...'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' ').map((label) => ({ label, kind: 'keyword' })),
  ...'abs all any bool dict enumerate filter float int len list map max min open print range repr reversed round set sorted str sum tuple type zip input'.split(' ').map((label) => ({ label, kind: 'builtin' })),
  { label: 'function', kind: 'snippet', insertText: 'def function_name():\n    pass' },
  { label: 'function_name', kind: 'identifier' },
  { label: 'functools', kind: 'module' },
  ...'name first_name last_name user_name result total count value'.split(' ').map((label) => ({ label, kind: 'identifier' })),
];

const javascriptCompletions: CompletionSuggestion[] = [
  ...'async await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while yield'.split(' ').map((label) => ({ label, kind: 'keyword' })),
  ...'Array Boolean Date Error Function JSON Map Math Number Object Promise RegExp Set String Symbol WeakMap WeakSet console input prompt print'.split(' ').map((label) => ({ label, kind: 'builtin' })),
  ...'log info warn error debug table map filter reduce forEach find findIndex some every includes push pop slice splice sort join split trim toLowerCase toUpperCase'.split(' ').map((label) => ({ label, kind: 'method' })),
  { label: 'console.log', kind: 'snippet', insertText: 'console.log()' },
  { label: 'function', kind: 'snippet', insertText: 'function functionName() {\n  \n}' },
  { label: 'for...of', kind: 'snippet', insertText: 'for (const item of items) {\n  \n}' },
  { label: 'try...catch', kind: 'snippet', insertText: 'try {\n  \n} catch (error) {\n  console.error(error);\n}' },
];

function completionPrefixAt(source: string, cursor: number, language: string) {
  const before = source.slice(0, cursor);
  const line = before.slice(before.lastIndexOf('\n') + 1);
  const commentStart = language === 'JavaScript' ? line.indexOf('//') : line.indexOf('#');
  const nonComment = commentStart < 0 ? line : line.slice(0, commentStart);
  const quotePattern = language === 'JavaScript' ? /(?<!\\)['"`]/g : /(?<!\\)['"]/g;
  const quoteCount = (nonComment.match(quotePattern) ?? []).length;
  if (quoteCount % 2 === 1) return '';
  return line.match(/([A-Za-z_$]\w*)$/)?.[1] ?? '';
}

function MaterialIcon({ name }: { name: string }) {
  return <span className="material-symbols-outlined" aria-hidden="true">{name}</span>;
}

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function highlightPython(source: string) {
  const tokenPattern = /(#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:def|return|if|else|elif|for|while|in|import|from|as|class|try|except|finally|with|pass|break|continue|and|or|not|is|lambda|yield|assert|raise|global|nonlocal|del|async|await)\b|\b(?:True|False|None)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/gm;
  const builtins = new Set(['print', 'input', 'len', 'range', 'enumerate', 'zip', 'map', 'filter', 'sum', 'min', 'max', 'abs', 'all', 'any', 'sorted', 'reversed', 'list', 'dict', 'set', 'tuple', 'str', 'int', 'float', 'bool', 'type', 'open', 'super', 'isinstance', 'hasattr', 'getattr', 'round', 'pow', 'repr']);
  let output = '';
  let cursor = 0;
  for (const match of source.matchAll(tokenPattern)) {
    const token = match[0];
    const start = match.index ?? 0;
    output += escapeHtml(source.slice(cursor, start));
    const prefix = source.slice(0, start);
    const currentLine = prefix.slice(prefix.lastIndexOf('\n') + 1);
    const isModule = /(?:from\s+[\w.]*|import\s+(?:[\w.]+\s*,\s*)*)$/.test(currentLine);
    const isKeyword = /^(def|return|if|else|elif|for|while|in|import|from|as|class|try|except|finally|with|pass|break|continue|and|or|not|is|lambda|yield|assert|raise|global|nonlocal|del|async|await)$/.test(token);
    const isFunctionCall = /\b[A-Za-z_]\w*\s*\(/.test(source.slice(start, start + token.length + 4));
    const kind = token.startsWith('#') ? 'syntax-comment'
      : token.startsWith('"') || token.startsWith("'") ? 'syntax-string'
      : /^(True|False|None)$/.test(token) ? 'syntax-constant'
      : isKeyword ? 'syntax-keyword'
      : /^\d/.test(token) ? 'syntax-number'
      : isModule ? 'syntax-module'
      : /\b(?:def|class)\s+$/.test(currentLine) ? 'syntax-definition'
      : builtins.has(token) ? 'syntax-builtin'
      : isFunctionCall ? 'syntax-function'
      : 'syntax-variable';
    output += `<span class="${kind}">${escapeHtml(token)}</span>`;
    cursor = start + token.length;
  }
  return output + escapeHtml(source.slice(cursor));
}

function highlightJavaScript(source: string) {
  const tokenPattern = /(\/\/.*$|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|export|extends|finally|for|from|function|if|import|in|instanceof|let|new|of|return|static|super|switch|this|throw|try|typeof|var|void|while|yield)\b|\b(?:true|false|null|undefined|NaN|Infinity)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*\b)/gm;
  const builtins = new Set(['console', 'input', 'prompt', 'print', 'Array', 'Object', 'String', 'Number', 'Boolean', 'Date', 'Math', 'JSON', 'Map', 'Set', 'Promise', 'Error', 'RegExp']);
  let output = '';
  let cursor = 0;
  for (const match of source.matchAll(tokenPattern)) {
    const token = match[0];
    const start = match.index ?? 0;
    output += escapeHtml(source.slice(cursor, start));
    const prefix = source.slice(0, start);
    const currentLine = prefix.slice(prefix.lastIndexOf('\n') + 1);
    const isKeyword = /^(async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|export|extends|finally|for|from|function|if|import|in|instanceof|let|new|of|return|static|super|switch|this|throw|try|typeof|var|void|while|yield)$/.test(token);
    const isCall = /\b[A-Za-z_$][\w$]*\s*\(/.test(source.slice(start, start + token.length + 4));
    const kind = token.startsWith('//') || token.startsWith('/*') ? 'syntax-comment'
      : token.startsWith('"') || token.startsWith("'") || token.startsWith('`') ? 'syntax-string'
      : /^(true|false|null|undefined|NaN|Infinity)$/.test(token) ? 'syntax-constant'
      : isKeyword ? 'syntax-keyword'
      : /^\d/.test(token) ? 'syntax-number'
      : /\b(?:function|class|const|let|var)\s+$/.test(currentLine) ? 'syntax-definition'
      : builtins.has(token) ? 'syntax-builtin'
      : isCall ? 'syntax-function'
      : 'syntax-variable';
    output += `<span class="${kind}">${escapeHtml(token)}</span>`;
    cursor = start + token.length;
  }
  return output + escapeHtml(source.slice(cursor));
}

function formatForSave(source: string) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let multilineQuote: string | null = null;
  const formattedLines = lines.map((originalLine) => {
    let line = originalLine;
    if (!multilineQuote) {
      const indentation = line.match(/^[\t ]*/)?.[0] ?? '';
      line = indentation.replace(/\t/g, '    ') + line.slice(indentation.length);
    }
    let quote: string | null = null;
    for (let index = 0; index < line.length;) {
      if (multilineQuote) {
        const end = line.indexOf(multilineQuote, index);
        if (end < 0) break;
        index = end + 3;
        multilineQuote = null;
        continue;
      }
      const char = line[index];
      if (quote) {
        if (char === '\\') { index += 2; continue; }
        if (char === quote) quote = null;
        index += 1;
        continue;
      }
      if (char === '#') break;
      const triple = line.slice(index, index + 3);
      if (triple === "'''" || triple === '"""') { multilineQuote = triple; index += 3; continue; }
      if (char === "'" || char === '"') { quote = char; index += 1; continue; }
      index += 1;
    }
    return multilineQuote ? line : line.replace(/[\t ]+$/g, '');
  });
  const normalized = formattedLines.join('\n').replace(/\n+$/g, '');
  return normalized ? `${normalized}\n` : '';
}

export function CodeEditor({ code, submissionLoadKey, statusMessage, language, onLanguageChange, isRunning, isSubmitting, isSavingCode, fontSize, errorLine, errorMessage, diagnostics, focusMode, onCodeChange, onRun, onSubmit, onFontSizeChange, onSave, onUndo, onReset, onToggleFocus }: CodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fontControlRef = useRef<HTMLDivElement>(null);
  const fontMenuRef = useRef<HTMLDivElement>(null);
  const themeControlRef = useRef<HTMLDivElement>(null);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const languageControlRef = useRef<HTMLDivElement>(null);
  const languageMenuRef = useRef<HTMLDivElement>(null);
  const restartCancelRef = useRef<HTMLButtonElement>(null);
  const [fontSizeOpen, setFontSizeOpen] = useState(false);
  const [editorTheme, setEditorTheme] = useState<EditorTheme>(getStoredEditorTheme);
  const [customColor, setCustomColor] = useState<string>(getStoredCustomColor);
  const [customHexDraft, setCustomHexDraft] = useState<string>(getStoredCustomColor);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);
  const [restartConfirmOpen, setRestartConfirmOpen] = useState(false);
  const [themeMenuPosition, setThemeMenuPosition] = useState({ top: 8, left: 8 });
  const [languageMenuPosition, setLanguageMenuPosition] = useState<CSSProperties>({ top: 8, left: 8 });
  const [fontMenuPosition, setFontMenuPosition] = useState<CSSProperties>({ top: 8, left: 8 });
  const [completionPrefix, setCompletionPrefix] = useState('');
  const [completionOpen, setCompletionOpen] = useState(false);
  const [completionIndex, setCompletionIndex] = useState(0);
  const [completionPosition, setCompletionPosition] = useState({ top: 12, left: 12 });
  const highlighted = useMemo(() => language === 'JavaScript' ? highlightJavaScript(code) : highlightPython(code), [code, language]);
  const suggestions = useMemo(() => {
    if (!completionPrefix) return [];
    const namePattern = language === 'JavaScript' ? /\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g : /\bdef\s+([A-Za-z_]\w*)|\b([A-Za-z_]\w*)\s*=/g;
    const definedNames = [...code.matchAll(namePattern)].flatMap((match) => {
      const label = match[1] ?? match[2];
      return label ? [{ label, kind: 'local' }] : [];
    });
    const all = [...(language === 'JavaScript' ? javascriptCompletions : pythonCompletions), ...definedNames].filter((item, index, list) => list.findIndex((candidate) => candidate.label === item.label) === index);
    const prefix = completionPrefix.toLowerCase();
    return all.filter((item) => item.label.toLowerCase() !== prefix && (item.label.toLowerCase().startsWith(prefix) || item.label.toLowerCase().includes(prefix)))
      .sort((a, b) => Number(!a.label.toLowerCase().startsWith(prefix)) - Number(!b.label.toLowerCase().startsWith(prefix)))
      .slice(0, 8);
  }, [code, completionPrefix, language]);
  const customRgb = { r: Number.parseInt(customColor.slice(1, 3), 16), g: Number.parseInt(customColor.slice(3, 5), 16), b: Number.parseInt(customColor.slice(5, 7), 16) };
  const lines = Math.max(1, code.split('\n').length);
  const busy = isRunning || isSubmitting;
  const activeDiagnostics = [...diagnostics];
  if (errorMessage) {
    const runtimeDiagnostic: CodeDiagnostic = { line: errorLine ?? 1, severity: 'error', message: errorMessage.split('\n').filter(Boolean).at(-1) ?? 'Python runtime error' };
    if (!activeDiagnostics.some((item) => item.line === runtimeDiagnostic.line && item.message === runtimeDiagnostic.message)) activeDiagnostics.push(runtimeDiagnostic);
  }
  const diagnosticLines = new Map(activeDiagnostics.map((item) => [item.line, item.severity]));

  useEffect(() => {
    if (!restartConfirmOpen) return;
    restartCancelRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRestartConfirmOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [restartConfirmOpen]);

  function positionFontMenu() {
    const anchor = fontControlRef.current?.getBoundingClientRect();
    if (!anchor) return;
    const menuWidth = Math.min(218, window.innerWidth - 16);
    const menuHeight = 84;
    const below = window.innerHeight - anchor.bottom;
    const top = below >= menuHeight + 8 ? anchor.bottom + 8 : Math.max(8, anchor.top - menuHeight - 8);
    const left = Math.max(8, Math.min(anchor.right - menuWidth, window.innerWidth - menuWidth - 8));
    const appShell = fontControlRef.current?.closest('.app-shell');
    const themeStyles = appShell ? window.getComputedStyle(appShell) : null;
    setFontMenuPosition({
      top,
      left,
      '--case-accent': themeStyles?.getPropertyValue('--case-accent').trim() || '#7650bd',
      '--case-line': themeStyles?.getPropertyValue('--case-line').trim() || '#ded9e8',
      '--paper': themeStyles?.getPropertyValue('--paper').trim() || '#fff',
      '--text': themeStyles?.getPropertyValue('--text').trim() || '#282737',
    } as CSSProperties);
  }

  function positionThemeMenu() {
    const anchor = themeControlRef.current?.getBoundingClientRect();
    if (!anchor) return;
    const menuWidth = Math.min(216, window.innerWidth - 16);
    const menuHeight = Math.min(336, Math.max(160, window.innerHeight * 0.7));
    const below = window.innerHeight - anchor.bottom;
    const top = below >= menuHeight + 8 ? anchor.bottom + 7 : Math.max(8, anchor.top - menuHeight - 7);
    const left = Math.max(8, Math.min(anchor.right - menuWidth, window.innerWidth - menuWidth - 8));
    setThemeMenuPosition({ top, left });
  }

  function positionLanguageMenu() {
    const anchor = languageControlRef.current?.getBoundingClientRect();
    if (!anchor) return;
    const menuWidth = Math.min(244, window.innerWidth - 16);
    const menuHeight = 126;
    const below = window.innerHeight - anchor.bottom;
    const top = below >= menuHeight + 8 ? anchor.bottom + 7 : Math.max(8, anchor.top - menuHeight - 7);
    const left = Math.max(8, Math.min(anchor.left, window.innerWidth - menuWidth - 8));
    const appShell = languageControlRef.current?.closest('.app-shell');
    const styles = appShell ? window.getComputedStyle(appShell) : null;
    const readColor = (property: string, fallback: string) => styles?.getPropertyValue(property).trim() || fallback;
    setLanguageMenuPosition({
      top,
      left,
      '--case-accent': readColor('--case-accent', '#7650bd'),
      '--case-line': readColor('--case-line', '#ded9e8'),
      '--case-wash': readColor('--case-wash', '#faf8ff'),
      '--case-tint': readColor('--case-tint', '#f0eaff'),
      '--case-ink': readColor('--case-ink', '#282737'),
      '--paper': readColor('--paper', '#fff'),
      '--text': readColor('--text', '#282737'),
    } as CSSProperties);
  }

  useEffect(() => {
    try {
      window.localStorage.setItem('python-playground-editor-theme', editorTheme);
      window.localStorage.setItem('python-playground-custom-color', customColor);
    }
    catch { /* Theme selection still applies for this session. */ }
    const appShell = document.querySelector<HTMLElement>('.app-shell');
    appShell?.setAttribute('data-editor-theme', editorTheme);
    if (editorTheme === 'custom') appShell?.style.setProperty('--custom-accent', customColor);
    else appShell?.style.removeProperty('--custom-accent');
  }, [editorTheme, customColor]);

  useEffect(() => { setCustomHexDraft(customColor); }, [customColor]);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !themeControlRef.current?.contains(event.target) && !themeMenuRef.current?.contains(event.target)) setThemeMenuOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setThemeMenuOpen(false); };
    const reposition = () => positionThemeMenu();
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [themeMenuOpen]);

  useEffect(() => {
    if (!languageMenuOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !languageControlRef.current?.contains(event.target) && !languageMenuRef.current?.contains(event.target)) setLanguageMenuOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLanguageMenuOpen(false);
        languageControlRef.current?.querySelector<HTMLButtonElement>('.language-select-trigger')?.focus();
      }
    };
    const reposition = () => positionLanguageMenu();
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [languageMenuOpen]);

  useEffect(() => {
    setCompletionOpen(false);
    setCompletionPrefix('');
  }, [submissionLoadKey]);

  useEffect(() => {
    if (!fontSizeOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !fontControlRef.current?.contains(event.target) && !fontMenuRef.current?.contains(event.target)) setFontSizeOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setFontSizeOpen(false); };
    const reposition = () => positionFontMenu();
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [fontSizeOpen]);

  function refreshCompletion(target: HTMLTextAreaElement, source = target.value) {
    const prefix = completionPrefixAt(source, target.selectionStart, language);
    setCompletionPrefix(prefix);
    setCompletionIndex(0);
    const before = source.slice(0, target.selectionStart);
    const currentLine = before.split('\n').at(-1) ?? '';
    const lineNumber = before.split('\n').length - 1;
    const column = currentLine.length;
    const style = window.getComputedStyle(target);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (context) context.font = style.font;
    const charWidth = context?.measureText('M').width ?? fontSize * .62;
    const lineHeight = Number.parseFloat(style.lineHeight) || fontSize * 1.5;
    const maxLeft = Math.max(8, target.clientWidth - 248);
    const maxTop = Math.max(8, target.clientHeight - 184);
    setCompletionPosition({
      left: Math.max(8, Math.min(maxLeft, column * charWidth + 12 - target.scrollLeft)),
      top: Math.max(8, Math.min(maxTop, lineNumber * lineHeight + 8 - target.scrollTop)),
    });
    setCompletionOpen(Boolean(prefix));
  }

  function applySuggestion(suggestion: CompletionSuggestion) {
    const target = textareaRef.current;
    if (!target) return;
    const cursor = target.selectionStart;
    const prefix = completionPrefixAt(code, cursor, language);
    const start = cursor - prefix.length;
    const insertedText = suggestion.insertText ?? suggestion.label;
    const next = `${code.slice(0, start)}${insertedText}${code.slice(target.selectionEnd)}`;
    onCodeChange(next);
    setCompletionOpen(false);
    setCompletionPrefix('');
    requestAnimationFrame(() => { target.focus(); target.selectionStart = target.selectionEnd = start + insertedText.length; });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (completionOpen && suggestions.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setCompletionIndex((index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length);
      return;
    }
    if (completionOpen && suggestions.length && event.key === 'Tab') {
      event.preventDefault();
      applySuggestion(suggestions[completionIndex]);
      return;
    }
    if (completionOpen && event.key === 'Escape') { setCompletionOpen(false); return; }
    const target = event.currentTarget;
    const pairFor: Record<string, string> = { '(': ')', '[': ']', '{': '}', "'": "'", '"': '"', '`': '`' };
    const start = target.selectionStart;
    const end = target.selectionEnd;
    if ([')', ']', '}', "'", '"', '`'].includes(event.key) && start === end && code[start] === event.key) {
      event.preventDefault();
      requestAnimationFrame(() => { target.selectionStart = target.selectionEnd = start + 1; });
      return;
    }
    if (pairFor[event.key]) {
      event.preventDefault();
      const selected = code.slice(start, end);
      const next = `${code.slice(0, start)}${event.key}${selected}${pairFor[event.key]}${code.slice(end)}`;
      onCodeChange(next);
      requestAnimationFrame(() => { target.selectionStart = start + 1; target.selectionEnd = start + 1 + selected.length; });
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      setCompletionOpen(false);
      const indent = language === 'JavaScript' ? '  ' : '    ';
      onCodeChange(`${code.slice(0, start)}${indent}${code.slice(end)}`);
      requestAnimationFrame(() => { target.selectionStart = target.selectionEnd = start + indent.length; });
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      setCompletionOpen(false);
      const before = code.slice(0, start);
      const currentLine = before.split('\n').at(-1) ?? '';
      const indent = currentLine.match(/^\s*/)?.[0] ?? '';
      const opensBlock = language === 'JavaScript' ? currentLine.trimEnd().endsWith('{') : currentLine.trimEnd().endsWith(':');
      const extraIndent = opensBlock ? (language === 'JavaScript' ? '  ' : '    ') : '';
      const hasClosingBrace = language === 'JavaScript' && opensBlock && /^\s*}/.test(code.slice(end));
      const next = hasClosingBrace
        ? `${before}\n${indent}${extraIndent}\n${indent}${code.slice(end)}`
        : `${before}\n${indent}${extraIndent}${code.slice(end)}`;
      onCodeChange(next);
      requestAnimationFrame(() => { target.selectionStart = target.selectionEnd = start + 1 + indent.length + extraIndent.length; });
    }
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      onRun();
    }
  }

  function syncScroll() {
    const area = textareaRef.current;
    if (!area) return;
    const layer = area.parentElement?.querySelector<HTMLElement>('.syntax-layer');
    if (layer) { layer.scrollTop = area.scrollTop; layer.scrollLeft = area.scrollLeft; }
    const gutter = area.parentElement?.parentElement?.querySelector<HTMLElement>('.line-numbers');
    if (gutter) gutter.scrollTop = area.scrollTop;
    if (completionOpen) refreshCompletion(area);
  }

  function saveFormattedCode() {
    const formatted = formatForSave(code);
    if (formatted !== code) onCodeChange(formatted);
    onSave(formatted);
  }

  function chooseCustomColor(value: string) {
    const normalized = value.toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(normalized)) return;
    setCustomColor(normalized);
    setCustomHexDraft(normalized);
    setEditorTheme('custom');
  }

  function updateCustomHexDraft(value: string) {
    setCustomHexDraft(value);
    const normalized = value.startsWith('#') ? value : `#${value}`;
    if (/^#[0-9a-f]{6}$/i.test(normalized)) chooseCustomColor(normalized);
  }

  function updateCustomRgb(channel: 'r' | 'g' | 'b', value: number) {
    const next = { ...customRgb, [channel]: value };
    const hex = `#${[next.r, next.g, next.b].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
    chooseCustomColor(hex);
  }

  return (
    <section className={`editor-shell editor-theme-${editorTheme}`} aria-label={`${language} code editor`}>
      <div className="editor-toolbar">
        <div className="language-label">
          <div className="language-menu-wrap" ref={languageControlRef}>
            <button className="language-select-trigger" type="button" aria-label={`Programming language: ${language}`} aria-haspopup="listbox" aria-expanded={languageMenuOpen} aria-controls="language-options-menu" title="Choose Python or JavaScript" onClick={() => { if (languageMenuOpen) setLanguageMenuOpen(false); else { positionLanguageMenu(); setLanguageMenuOpen(true); } }}>
              <span>{language}</span><MaterialIcon name={languageMenuOpen ? 'expand_less' : 'expand_more'} />
            </button>
          </div>
          <MaterialIcon name="timer" />
        </div>
        <div className="editor-actions">
          <div className="editor-theme-wrap" ref={themeControlRef}>
            <button className="editor-theme-control" type="button" title="Choose editor color theme" aria-label={`Editor theme: ${editorTheme}; choose a different theme`} aria-haspopup="listbox" aria-expanded={themeMenuOpen} aria-controls="editor-theme-options" onClick={() => { if (themeMenuOpen) setThemeMenuOpen(false); else { positionThemeMenu(); setThemeMenuOpen(true); } }}>
              <MaterialIcon name="palette" />
              <span className={`theme-current-swatch swatch-${editorTheme}`} aria-hidden="true" />
              <span className="editor-theme-label">{editorTheme === 'custom' ? 'Custom' : editorTheme[0].toUpperCase() + editorTheme.slice(1)}</span>
              <MaterialIcon name={themeMenuOpen ? 'expand_less' : 'expand_more'} />
            </button>
          </div>
          <button className="toolbar-icon save-code-button" type="button" title={isSavingCode ? 'Saving code to backend…' : 'Format and save code to backend'} aria-label={isSavingCode ? 'Saving code' : 'Save code to backend'} onClick={saveFormattedCode} disabled={isSavingCode}><MaterialIcon name="save" /></button>
          <div className="font-size-control" ref={fontControlRef}>
            <button className="toolbar-icon font-size-toggle" type="button" title="Adjust editor font size" aria-label="Adjust editor font size" aria-expanded={fontSizeOpen} onClick={() => { if (fontSizeOpen) setFontSizeOpen(false); else { positionFontMenu(); setFontSizeOpen(true); } }}><MaterialIcon name="text_fields" /></button>
            {fontSizeOpen && createPortal(<div ref={fontMenuRef} className={`font-size-popover${themeControlRef.current?.closest('.app-shell')?.classList.contains('theme-dark') ? ' theme-dark' : ''}`} data-editor-theme={editorTheme} style={fontMenuPosition}><div className="font-size-popover-heading"><label htmlFor="editor-font-range">Editor font size</label><output htmlFor="editor-font-range">{fontSize}px</output></div><input id="editor-font-range" type="range" min={17} max={32} step={1} value={fontSize} onChange={(event) => onFontSizeChange(Number(event.target.value))} /></div>, document.body)}
          </div>
          <button className="toolbar-icon" type="button" title="Undo recent edit" aria-label="Undo recent edit" onClick={onUndo}><MaterialIcon name="undo" /></button>
          <button className="toolbar-icon" type="button" title={focusMode ? 'Exit editor focus layout' : 'Focus code editor'} aria-label={focusMode ? 'Exit editor focus layout' : 'Focus code editor'} onClick={() => { onToggleFocus(); requestAnimationFrame(() => textareaRef.current?.focus()); }}><MaterialIcon name={focusMode ? 'fullscreen_exit' : 'fullscreen'} /></button>
          <button className="toolbar-icon restart-action" type="button" title="Restart and clear saved code, test cases, and submission history" aria-label="Restart playground" onClick={() => setRestartConfirmOpen(true)}><MaterialIcon name="restart_alt" /><span className="toolbar-action-label">Restart</span></button>
        </div>
      </div>
      {languageMenuOpen && createPortal(<div ref={languageMenuRef} className={`language-options-menu${themeControlRef.current?.closest('.app-shell')?.classList.contains('theme-dark') ? ' theme-dark' : ''}`} data-editor-theme={editorTheme} id="language-options-menu" role="listbox" aria-label="Programming language" style={languageMenuPosition}>
        {[
          { value: 'Python 3.10', short: 'PY', detail: 'Browser runtime · Pyodide' },
          { value: 'JavaScript', short: 'JS', detail: 'Sandboxed browser runtime' },
        ].map((option) => <button className={`language-option${language === option.value ? ' is-selected' : ''}`} type="button" role="option" aria-selected={language === option.value} key={option.value} onClick={() => { onLanguageChange(option.value); setLanguageMenuOpen(false); }}>
          <span className="language-option-badge" aria-hidden="true">{option.short}</span>
          <span className="language-option-copy"><strong>{option.value}</strong><small>{option.detail}</small></span>
          {language === option.value && <MaterialIcon name="check_circle" />}
        </button>)}
      </div>, document.body)}
      {themeMenuOpen && createPortal(<div ref={themeMenuRef} className={`editor-theme-menu${themeControlRef.current?.closest('.app-shell')?.classList.contains('theme-dark') ? ' theme-dark' : ''}`} id="editor-theme-options" role="listbox" aria-label="Editor color themes" style={themeMenuPosition}>
        {editorThemes.map((theme) => <button className={`editor-theme-option${theme === editorTheme ? ' is-selected' : ''}`} type="button" role="option" aria-selected={theme === editorTheme} key={theme} onClick={() => { setEditorTheme(theme); setThemeMenuOpen(false); }}>
          <span className={`theme-option-swatch swatch-${theme}`} aria-hidden="true" />
          <span className="theme-option-copy"><strong>{theme[0].toUpperCase() + theme.slice(1)}</strong><small>{theme === 'light' || theme === 'sepia' ? 'Light palette' : theme === 'crimson' || theme === 'ruby' || theme === 'ember' || theme === 'candy' || theme === 'sunset' ? 'Red palette' : 'Dark palette'}</small></span>
          {theme === editorTheme && <MaterialIcon name="check_circle" />}
        </button>)}
        <div className="custom-palette-section" role="group" aria-label="Custom color palette">
          <div className="custom-palette-heading"><strong>Custom colors</strong><small>RGB or Hex</small></div>
          <div className="custom-color-dots">
            {customPaletteColors.map((item) => <button className={`custom-color-dot${editorTheme === 'custom' && customColor === item.color ? ' is-selected' : ''}`} key={item.color} type="button" role="option" aria-label={item.label} aria-selected={editorTheme === 'custom' && customColor === item.color} title={item.label} onClick={() => { chooseCustomColor(item.color); setThemeMenuOpen(false); }}>
              <span style={{ backgroundColor: item.color }} />
              {editorTheme === 'custom' && customColor === item.color && <MaterialIcon name="check_circle" />}
            </button>)}
          </div>
          <div className="custom-color-controls">
            <label className="custom-color-swatch-input" title="Choose any custom color"><span>Color</span><input type="color" value={customColor} onChange={(event) => chooseCustomColor(event.target.value)} aria-label="Choose custom color" /></label>
            <label className="custom-hex-input"><span>Hex</span><input type="text" value={customHexDraft} maxLength={7} spellCheck={false} autoCapitalize="off" aria-label="Custom color hex code" onChange={(event) => updateCustomHexDraft(event.target.value)} onBlur={() => { if (!/^#[0-9a-f]{6}$/i.test(customHexDraft.startsWith('#') ? customHexDraft : `#${customHexDraft}`)) setCustomHexDraft(customColor); }} /></label>
          </div>
          <div className="custom-rgb-controls">
            {(['r', 'g', 'b'] as const).map((channel) => <label className={`custom-rgb-row custom-rgb-${channel}`} key={channel}><span>{channel.toUpperCase()}</span><input type="range" min={0} max={255} value={customRgb[channel]} aria-label={`${channel.toUpperCase()} value`} onChange={(event) => updateCustomRgb(channel, Number(event.target.value))} /><output>{customRgb[channel]}</output></label>)}
          </div>
        </div>
      </div>, document.body)}
      <div className="code-canvas" style={{ '--editor-user-font-size': `${fontSize}px`, fontWeight: 700 } as CSSProperties}>
        <div className="line-numbers" aria-hidden="true">{Array.from({ length: lines }, (_, index) => { const severity = diagnosticLines.get(index + 1); return <span key={index} className={severity === 'error' || errorLine === index + 1 ? 'line-error' : severity === 'warning' ? 'line-warning' : ''} title={severity && severity !== 'info' ? activeDiagnostics.find((item) => item.line === index + 1)?.message : undefined}>{severity === 'error' || errorLine === index + 1 ? '!' : index + 1}</span>; })}</div>
        <div className="code-input-wrap">
          <pre className="syntax-layer" aria-hidden="true"><code dangerouslySetInnerHTML={{ __html: highlighted + (code.endsWith('\n') ? ' ' : '') }} /></pre>
          <textarea ref={textareaRef} className="code-input" value={code} onChange={(event) => { onCodeChange(event.target.value); refreshCompletion(event.currentTarget, event.target.value); }} onClick={(event) => refreshCompletion(event.currentTarget)} onKeyUp={(event) => { if (!['ArrowUp', 'ArrowDown', 'Tab', 'Escape', 'Control', 'Shift', 'Meta', 'Alt'].includes(event.key)) refreshCompletion(event.currentTarget); }} onKeyDown={handleKeyDown} onBlur={() => setCompletionOpen(false)} onScroll={syncScroll} spellCheck={false} autoCapitalize="off" autoComplete="off" aria-label={`${language} source code`} aria-invalid={Boolean(activeDiagnostics.some((item) => item.severity === 'error') || errorLine)} wrap="off" />
          {completionOpen && suggestions.length > 0 && <div className="python-completion-menu" role="listbox" aria-label={`${language} code suggestions`} style={{ top: completionPosition.top, left: completionPosition.left }}>
            <div className="python-completion-heading"><span>{language} suggestions</span><kbd>Tab</kbd><button type="button" className="python-completion-close" aria-label="Close suggestions" title="Close suggestions" onMouseDown={(event) => event.preventDefault()} onClick={() => { setCompletionOpen(false); setCompletionPrefix(''); }}><MaterialIcon name="close" /></button></div>
            {suggestions.map((item, index) => <button key={`${item.label}-${item.kind}`} type="button" role="option" aria-selected={index === completionIndex} className={index === completionIndex ? 'python-completion-option is-active' : 'python-completion-option'} onMouseDown={(event) => event.preventDefault()} onClick={() => applySuggestion(item)}><span>{item.label}</span><small>{item.kind}</small></button>)}
          </div>}
        </div>
      </div>
      {activeDiagnostics.length > 0 && <div className="editor-diagnostic live-diagnostics" role="alert" aria-live="polite"><strong>Problems ({activeDiagnostics.length})</strong><div className="diagnostic-list">{activeDiagnostics.map((item, index) => <div className={`diagnostic-item diagnostic-${item.severity}`} key={`${item.line}-${item.message}-${index}`}><span>Line {item.line}</span><span>{item.message}</span></div>)}</div></div>}
      <div className="editor-footer">
        <div className="editor-feedback" aria-live="polite">{busy && <span className="mini-spinner" aria-hidden="true" />}<span className={`editor-status-badge${busy ? ' is-running' : ''}`} title={busy ? (isSubmitting ? 'Running test cases…' : 'Running code…') : (statusMessage || `${language} · Ready`)}>{busy ? (isSubmitting ? 'Running test cases…' : 'Running code…') : (statusMessage || `${language} · Ready`)}</span></div>
        <div className="editor-buttons"><button className={`run-button${isRunning ? ' is-running' : ''}`} type="button" onClick={onRun} disabled={busy} aria-busy={isRunning}><span className="play-triangle" />{isRunning ? 'Running…' : 'Run'}</button><button className={`submit-button${isSubmitting ? ' is-running' : ''}`} type="button" onClick={onSubmit} disabled={busy} aria-busy={isSubmitting}>{isSubmitting ? 'Submitting…' : 'Submit'}</button></div>
      </div>
      {restartConfirmOpen && createPortal(<div className="restart-confirm-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setRestartConfirmOpen(false); }}>
        <section className="restart-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="restart-dialog-title" aria-describedby="restart-dialog-copy">
          <div className="restart-confirm-icon" aria-hidden="true">⚠️</div>
          <h2 id="restart-dialog-title">Restart the playground?</h2>
          <p id="restart-dialog-copy">This permanently clears your saved code, test cases, and all submission history. The editor will be empty and this action cannot be undone. Do you want to continue?</p>
          <div className="restart-confirm-actions"><button ref={restartCancelRef} type="button" className="restart-cancel-button" onClick={() => setRestartConfirmOpen(false)}>Cancel</button><button type="button" className="restart-confirm-button" disabled={busy || isSavingCode} onClick={() => { setRestartConfirmOpen(false); onReset(); }}>Delete all &amp; restart</button></div>
        </section>
      </div>, document.body)}
    </section>
  );
}
