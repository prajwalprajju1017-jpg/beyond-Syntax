import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
// @ts-ignore Vite worker query import
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';

let configured = false;

export function ensureMonacoConfigured() {
  if (configured) return;
  configured = true;
  if (typeof window !== 'undefined' && !(window as unknown as { MonacoEnvironment?: unknown }).MonacoEnvironment) {
    (window as unknown as { MonacoEnvironment?: unknown }).MonacoEnvironment = {
      getWorker() {
        return new editorWorker();
      },
    };
  }
  loader.config({ monaco });
}

export function defineBeyondSyntaxMonacoTheme(monacoInstance: typeof monaco, resolvedTheme: 'dark' | 'light') {
  monacoInstance.editor.defineTheme('metallic-night', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6B7280', fontStyle: 'italic' },
      { token: 'keyword', foreground: '20D9D2', fontStyle: 'bold' },
      { token: 'string', foreground: '7DD3FC' },
      { token: 'number', foreground: 'FBBF24' },
      { token: 'identifier', foreground: 'F5F7FA' },
    ],
    colors: {
      'editor.background': '#14171F',
      'editor.foreground': '#F5F7FA',
      'editorLineNumber.foreground': '#64748B',
      'editorLineNumber.activeForeground': '#20D9D2',
      'editor.lineHighlightBackground': '#1C222D88',
      'editor.selectionBackground': '#20D9D233',
      'editorCursor.foreground': '#20D9D2',
    },
  });
  monacoInstance.editor.setTheme(resolvedTheme === 'dark' ? 'metallic-night' : 'vs');
}

export { monaco };
