import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const currentDir =
  typeof import.meta.dirname === 'string'
    ? import.meta.dirname
    : path.dirname(fileURLToPath(import.meta.url));

function pickEnv(env: Record<string, string>, keys: string[]): string {
  for (const key of keys) {
    const val = (env[key] ?? process.env[key] ?? '').trim();
    if (val) return val;
  }
  return '';
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, currentDir, '');

  const firebaseRuntimeConfig = {
    apiKey: pickEnv(env, [
      'VITE_FIREBASE_API_KEY',
      'FIREBASE_API_KEY',
      'NEXT_PUBLIC_FIREBASE_API_KEY',
    ]),
    authDomain: pickEnv(env, [
      'VITE_FIREBASE_AUTH_DOMAIN',
      'FIREBASE_AUTH_DOMAIN',
      'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN',
    ]),
    projectId: pickEnv(env, [
      'VITE_FIREBASE_PROJECT_ID',
      'FIREBASE_PROJECT_ID',
      'NEXT_PUBLIC_FIREBASE_PROJECT_ID',
    ]),
    storageBucket: pickEnv(env, [
      'VITE_FIREBASE_STORAGE_BUCKET',
      'FIREBASE_STORAGE_BUCKET',
      'NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET',
    ]),
    messagingSenderId: pickEnv(env, [
      'VITE_FIREBASE_MESSAGING_SENDER_ID',
      'FIREBASE_MESSAGING_SENDER_ID',
      'NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
    ]),
    appId: pickEnv(env, [
      'VITE_FIREBASE_APP_ID',
      'FIREBASE_APP_ID',
      'NEXT_PUBLIC_FIREBASE_APP_ID',
    ]),
    measurementId: pickEnv(env, [
      'VITE_FIREBASE_MEASUREMENT_ID',
      'FIREBASE_MEASUREMENT_ID',
      'NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID',
    ]),
    firestoreDatabaseId: pickEnv(env, [
      'VITE_FIRESTORE_DATABASE_ID',
      'VITE_FIREBASE_DATABASE_ID',
      'FIRESTORE_DATABASE_ID',
      'FIREBASE_DATABASE_ID',
      'FIREBASE_FIRESTORE_DATABASE_ID',
      'DATABASE_ID',
      'NEXT_PUBLIC_FIRESTORE_DATABASE_ID',
      'NEXT_PUBLIC_FIREBASE_DATABASE_ID',
    ]),
  };

  return {
    plugins: [react(), tailwindcss()],
    define: {
      __FIREBASE_RUNTIME_CONFIG__: JSON.stringify(firebaseRuntimeConfig),
    },
    build: {
      chunkSizeWarningLimit: 2500,
    },
    resolve: {
      alias: {
        '@': path.resolve(currentDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
