import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  onSnapshot,
  enableNetwork,
  setLogLevel,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

try {
  setLogLevel('error');
} catch {
  // ignore
}

export const FIREBASE_PROJECT_ID = 'tough-rainfall-wxjsq';
export const FIRESTORE_DATABASE_ID =
  'ai-studio-chillhealthy-49dd491c-c06a-4e2d-984a-2093917f8cc6';

const resolvedFirebaseConfig = {
  ...firebaseConfig,
  projectId: FIREBASE_PROJECT_ID,
  firestoreDatabaseId: FIRESTORE_DATABASE_ID,
};

const app = initializeApp(resolvedFirebaseConfig);
/* CRITICAL: Explicitly initialize Firestore with the provisioned database ID — never fall back to (default) */
export const db = getFirestore(app, FIRESTORE_DATABASE_ID);
export const auth = getAuth(app);

export const FIREBASE_SYNC_COLLECTION = 'app_sync_data';
export const FIREBASE_QR_SYNC_KEY = 'chillhealthy_qr_photo';

const LEGACY_QUOTA_STORAGE_KEY = 'chillhealthy_firestore_quota_paused_until';
const QUOTA_COOLDOWN_DURATION_MS = 60 * 1000; // 60-second non-destructive retry cooldown on genuine resource-exhausted errors

let firestoreQuotaExhaustedUntil = 0;
const lastWrittenPayloadByKey = new Map<string, string>();
const lastFetchedCacheByKey = new Map<
  string,
  {
    fetchedAt: number;
    record: { syncKey: string; payload: any; updatedAt: string; sourceClientId: string } | null;
  }
>();
const MIN_FETCH_COOLDOWN_MS = 5000;

// Clear any legacy sessionStorage pause flag on boot and ensure Firestore network is enabled
if (typeof window !== 'undefined') {
  try {
    sessionStorage.removeItem(LEGACY_QUOTA_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  void enableNetwork(db).catch(() => {});
}

export function isFirestoreQuotaExhausted(): boolean {
  const now = Date.now();
  if (firestoreQuotaExhaustedUntil > now) {
    return true;
  }
  firestoreQuotaExhaustedUntil = 0;
  return false;
}

function isQuotaExhaustedError(error: unknown): boolean {
  if (!error) return false;
  const code = (error as any)?.code || '';
  const msg = error instanceof Error ? error.message : String(error);
  return (
    code === 'resource-exhausted' ||
    msg.includes('code=resource-exhausted') ||
    msg.includes('Quota exceeded')
  );
}

/**
 * Applies a short, non-destructive 60s cooldown on redundant getDoc/setDoc calls if Firestore reports resource-exhausted,
 * WITHOUT detaching active `onSnapshot` listeners or disabling the Firestore network.
 */
function tripFirestoreQuotaCircuitBreaker(): void {
  firestoreQuotaExhaustedUntil = Date.now() + QUOTA_COOLDOWN_DURATION_MS;
}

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
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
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

/**
 * Validates connection to Firestore on startup as required by the Firebase integration guidelines.
 */
export async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export interface FirebaseAppSyncRecord {
  syncKey: string;
  payloadData: string;
  sourceClientId: string;
  updatedAtIso: string;
}

export function sanitizeSyncKey(rawKey: string): string {
  const clean = (rawKey || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return clean.slice(0, 128);
}

/**
 * Ensures payloadData fits within the 900,000-character blueprint & Firestore security rule limit.
 */
function serializeBoundedPayload(payload: any): string {
  let json = JSON.stringify(payload ?? {});
  if (json.length <= 880000) {
    return json;
  }

  try {
    const clone = JSON.parse(json);
    if (clone && typeof clone === 'object') {
      if (Array.isArray(clone.menuItems)) {
        clone.menuItems = clone.menuItems.map((item: any) => {
          if (
            item?.image &&
            typeof item.image === 'string' &&
            item.image.startsWith('data:') &&
            item.image.length > 50000
          ) {
            return { ...item, image: '' };
          }
          return item;
        });
      }
      if (clone.siteSettings && typeof clone.siteSettings === 'object') {
        if (
          clone.siteSettings.kitchenPhotoUrl &&
          clone.siteSettings.kitchenPhotoUrl.startsWith('data:') &&
          clone.siteSettings.kitchenPhotoUrl.length > 150000
        ) {
          clone.siteSettings.kitchenPhotoUrl = '';
        }
        if (
          clone.siteSettings.heroComboPhotoUrl &&
          clone.siteSettings.heroComboPhotoUrl.startsWith('data:') &&
          clone.siteSettings.heroComboPhotoUrl.length > 150000
        ) {
          clone.siteSettings.heroComboPhotoUrl = '';
        }
      }
      json = JSON.stringify(clone);
    }
  } catch {
    // ignore
  }

  if (json.length > 895000) {
    json = json.slice(0, 895000);
  }
  return json.length >= 2 ? json : '{}';
}

/**
 * Produces a stable comparison string with volatile `updatedAt` timestamps stripped so identical data is not re-written.
 */
function canonicalizeForDedupe(rawJson: string): string {
  return rawJson.replace(/"updatedAt"\s*:\s*"[^"]*"/g, '"updatedAt":""');
}

function withFirestoreTimeout<T>(promise: Promise<T>, timeoutMs = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('firestore-timeout: Operation timed out'));
    }, timeoutMs);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

/**
 * Returns the in-memory cached record for a syncKey (populated by onSnapshot or previous reads) without performing any Firestore network read.
 */
export function getCachedFirebaseSyncKey<T = any>(
  rawSyncKey: string
): { syncKey: string; payload: T; updatedAt: string; sourceClientId: string } | null {
  const syncKey = sanitizeSyncKey(rawSyncKey);
  if (!syncKey) return null;
  const cached = lastFetchedCacheByKey.get(syncKey);
  return (cached?.record as any) || null;
}

/**
 * Fetches a single synchronized record from Firestore `/app_sync_data/{syncKey}` with read cooldown.
 */
export async function fetchFirebaseSyncKey<T = any>(
  rawSyncKey: string,
  forceFresh = false
): Promise<{ syncKey: string; payload: T; updatedAt: string; sourceClientId: string } | null> {
  const syncKey = sanitizeSyncKey(rawSyncKey);
  if (!syncKey) return null;

  const cached = lastFetchedCacheByKey.get(syncKey);
  if (isFirestoreQuotaExhausted()) {
    return (cached?.record as any) || null;
  }

  const now = Date.now();
  // Only return from cooldown cache if forceFresh is false AND we actually have a non-null cached record
  if (!forceFresh && cached && cached.record !== null && now - cached.fetchedAt < MIN_FETCH_COOLDOWN_MS) {
    return (cached.record as any) || null;
  }

  const docPath = `${FIREBASE_SYNC_COLLECTION}/${syncKey}`;
  try {
    const snap = await withFirestoreTimeout(
      getDoc(doc(db, FIREBASE_SYNC_COLLECTION, syncKey)),
      8000
    );
    firestoreQuotaExhaustedUntil = 0;
    if (!snap.exists()) {
      lastFetchedCacheByKey.set(syncKey, { fetchedAt: now, record: null });
      return null;
    }
    const data = snap.data() as FirebaseAppSyncRecord;
    if (!data || typeof data.payloadData !== 'string') return null;
    lastWrittenPayloadByKey.set(syncKey, canonicalizeForDedupe(data.payloadData));
    const parsed = JSON.parse(data.payloadData) as T;
    const result = {
      syncKey: data.syncKey,
      payload: parsed,
      updatedAt: data.updatedAtIso,
      sourceClientId: data.sourceClientId,
    };
    lastFetchedCacheByKey.set(syncKey, { fetchedAt: now, record: result });
    return result;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      tripFirestoreQuotaCircuitBreaker();
      return (cached?.record as any) || null;
    }
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.GET, docPath);
    }
    return (cached?.record as any) || null;
  }
}

/**
 * Upserts a synchronized record to Firestore `/app_sync_data/{syncKey}` only when the payload content has actually changed.
 */
export async function upsertFirebaseSyncKey<T = any>(
  rawSyncKey: string,
  payload: T,
  rawSourceClientId: string
): Promise<{ syncKey: string; payload: T; updatedAt: string } | null> {
  const syncKey = sanitizeSyncKey(rawSyncKey);
  if (!syncKey || isFirestoreQuotaExhausted()) return null;

  const sourceClientId = sanitizeSyncKey(rawSourceClientId || 'client_default') || 'client_default';
  const updatedAtIso = new Date().toISOString().slice(0, 64);
  const payloadData = serializeBoundedPayload(payload);
  const canonicalPayload = canonicalizeForDedupe(payloadData);

  // Skip writing to Firestore if the canonical payload is identical to the last known state
  if (lastWrittenPayloadByKey.get(syncKey) === canonicalPayload) {
    return {
      syncKey,
      payload,
      updatedAt: updatedAtIso,
    };
  }

  const record: FirebaseAppSyncRecord = {
    syncKey,
    payloadData,
    sourceClientId,
    updatedAtIso,
  };

  const docPath = `${FIREBASE_SYNC_COLLECTION}/${syncKey}`;
  try {
    await withFirestoreTimeout(setDoc(doc(db, FIREBASE_SYNC_COLLECTION, syncKey), record), 8000);
    firestoreQuotaExhaustedUntil = 0;
    lastWrittenPayloadByKey.set(syncKey, canonicalPayload);
    lastFetchedCacheByKey.set(syncKey, {
      fetchedAt: Date.now(),
      record: {
        syncKey,
        payload,
        updatedAt: updatedAtIso,
        sourceClientId,
      },
    });
    return {
      syncKey,
      payload,
      updatedAt: updatedAtIso,
    };
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      tripFirestoreQuotaCircuitBreaker();
      return null;
    }
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.WRITE, docPath);
    }
    return null;
  }
}

/**
 * Subscribes to real-time updates on `/app_sync_data/{syncKey}` via Firestore `onSnapshot`.
 * Never silently detaches on transient network timeouts or cooldowns so cross-device live sync stays active.
 */
export function subscribeFirebaseSyncKey<T = any>(
  rawSyncKey: string,
  onUpdate: (data: {
    syncKey: string;
    payload: T;
    updatedAt: string;
    sourceClientId: string;
  }) => void
): () => void {
  const syncKey = sanitizeSyncKey(rawSyncKey);
  if (!syncKey || typeof window === 'undefined') {
    return () => {};
  }

  const docPath = `${FIREBASE_SYNC_COLLECTION}/${syncKey}`;
  const docRef = doc(db, FIREBASE_SYNC_COLLECTION, syncKey);

  const unsub = onSnapshot(
    docRef,
    (snapshot) => {
      firestoreQuotaExhaustedUntil = 0;
      if (!snapshot.exists()) return;
      try {
        const data = snapshot.data() as FirebaseAppSyncRecord;
        if (!data || typeof data.payloadData !== 'string') return;
        lastWrittenPayloadByKey.set(syncKey, canonicalizeForDedupe(data.payloadData));
        const parsed = JSON.parse(data.payloadData) as T;
        const result = {
          syncKey: data.syncKey,
          payload: parsed,
          updatedAt: data.updatedAtIso,
          sourceClientId: data.sourceClientId,
        };
        lastFetchedCacheByKey.set(syncKey, { fetchedAt: Date.now(), record: result });
        onUpdate(result);
      } catch {
        // ignore parse error
      }
    },
    (error) => {
      if (isQuotaExhaustedError(error)) {
        tripFirestoreQuotaCircuitBreaker();
        return;
      }
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        try {
          handleFirestoreError(error, OperationType.GET, docPath);
        } catch {
          // logged by handleFirestoreError
        }
      }
    }
  );

  return () => {
    try {
      unsub();
    } catch {
      // ignore
    }
  };
}
