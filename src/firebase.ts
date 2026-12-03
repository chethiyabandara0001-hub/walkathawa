/**
 * Firestore & Firebase connection unlinked.
 * This module contains zero Firebase/Firestore network connections and actively purges
 * any cached Firestore IndexedDB databases, Cache Storage entries, and stale local storage.
 */

export interface UnlinkedFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId: string;
  oAuthClientId: string;
  recaptchaSiteKey: string;
}

export const firebaseConfig: UnlinkedFirebaseConfig = {
  projectId: 'unlinked',
  appId: '',
  apiKey: '',
  authDomain: '',
  firestoreDatabaseId: 'unlinked',
  storageBucket: '',
  messagingSenderId: '',
  measurementId: '',
  oAuthClientId: '',
  recaptchaSiteKey: '',
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function isQuotaExceededError(_error: unknown): boolean {
  return false;
}

export function getQuotaExceededHelpMessage(_error: unknown): string | null {
  return null;
}

export function handleFirestoreError(
  error: unknown,
  _operationType: OperationType,
  _path: string | null
): never {
  throw error instanceof Error ? error : new Error(String(error));
}

/**
 * Purges any legacy Firebase/Firestore IndexedDB caches, Service Worker Cache Storage,
 * and cached keys in the browser.
 */
export async function clearProjectBrowserCaches(): Promise<void> {
  if (typeof window === 'undefined') return;

  // 1. Remove any Firebase / Firestore / Ad keys from localStorage and sessionStorage
  try {
    const cleanStorage = (storage: Storage) => {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key) continue;
        if (
          key.startsWith('firebase:') ||
          key.startsWith('firestore') ||
          key.includes('walkathawa_cache') ||
          key.includes('popMagic') ||
          key.includes('zone-cap-')
        ) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        storage.removeItem(key);
      }
    };
    cleanStorage(window.localStorage);
    cleanStorage(window.sessionStorage);
  } catch {
    // Ignore storage access errors in restricted iframes
  }

  // 2. Delete all Firebase/Firestore IndexedDB persistent cache databases
  try {
    if ('indexedDB' in window && window.indexedDB) {
      const knownDbNames = [
        'firebaseLocalStorageDb',
        'firebase-heartbeat-database',
        'firebase-installations-database',
      ];
      for (const dbName of knownDbNames) {
        try {
          window.indexedDB.deleteDatabase(dbName);
        } catch {
          // ignore
        }
      }

      if (typeof window.indexedDB.databases === 'function') {
        const dbs = await window.indexedDB.databases();
        for (const dbInfo of dbs) {
          const name = dbInfo?.name || '';
          if (
            name &&
            (name.includes('firestore') ||
              name.includes('firebase') ||
              name.includes('gen-lang-client') ||
              name.includes('walkathawa'))
          ) {
            try {
              window.indexedDB.deleteDatabase(name);
            } catch {
              // ignore
            }
          }
        }
      }
    }
  } catch {
    // Ignore IndexedDB errors
  }

  // 3. Clear browser Cache Storage entries
  try {
    if ('caches' in window && window.caches) {
      const cacheNames = await window.caches.keys();
      await Promise.all(cacheNames.map((name) => window.caches.delete(name)));
    }
  } catch {
    // Ignore Cache Storage errors
  }
}

if (typeof window !== 'undefined') {
  void clearProjectBrowserCaches();
}
