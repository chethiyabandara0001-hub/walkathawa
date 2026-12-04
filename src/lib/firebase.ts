import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';

export interface FirebaseRuntimeConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId: string;
  firestoreDatabaseId: string;
}

declare const __FIREBASE_RUNTIME_CONFIG__: FirebaseRuntimeConfig | undefined;

const runtimeConfig: FirebaseRuntimeConfig =
  typeof __FIREBASE_RUNTIME_CONFIG__ !== 'undefined' && __FIREBASE_RUNTIME_CONFIG__
    ? __FIREBASE_RUNTIME_CONFIG__
    : {
        apiKey: '',
        authDomain: '',
        projectId: '',
        storageBucket: '',
        messagingSenderId: '',
        appId: '',
        measurementId: '',
        firestoreDatabaseId: '',
      };

export const isFirebaseConfigured = Boolean(
  runtimeConfig.apiKey && runtimeConfig.projectId
);

const normalizedDatabaseId =
  runtimeConfig.firestoreDatabaseId && runtimeConfig.firestoreDatabaseId !== '(default)'
    ? runtimeConfig.firestoreDatabaseId
    : undefined;

export const firestoreDatabaseId = normalizedDatabaseId || '(default)';

let app: FirebaseApp | null = null;
let db: Firestore | null = null;
let auth: Auth | null = null;

if (isFirebaseConfigured) {
  const firebaseConfig = {
    apiKey: runtimeConfig.apiKey,
    authDomain: runtimeConfig.authDomain || `${runtimeConfig.projectId}.firebaseapp.com`,
    projectId: runtimeConfig.projectId,
    ...(runtimeConfig.storageBucket ? { storageBucket: runtimeConfig.storageBucket } : {}),
    ...(runtimeConfig.messagingSenderId
      ? { messagingSenderId: runtimeConfig.messagingSenderId }
      : {}),
    ...(runtimeConfig.appId ? { appId: runtimeConfig.appId } : {}),
    ...(runtimeConfig.measurementId ? { measurementId: runtimeConfig.measurementId } : {}),
  };

  app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

  try {
    db = normalizedDatabaseId
      ? initializeFirestore(
          app,
          { experimentalForceLongPolling: true },
          normalizedDatabaseId
        )
      : initializeFirestore(app, { experimentalForceLongPolling: true });
  } catch {
    db = normalizedDatabaseId ? getFirestore(app, normalizedDatabaseId) : getFirestore(app);
  }

  auth = getAuth(app);
}

export { app, db, auth };

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (!db) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

if (typeof window !== 'undefined' && isFirebaseConfigured) {
  void testConnection();
}
