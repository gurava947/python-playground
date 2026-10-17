/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PERSISTENCE_MODE?: 'browser' | 'server';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
