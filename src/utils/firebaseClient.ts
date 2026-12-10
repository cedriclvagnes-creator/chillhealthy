import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  disableNetwork,
  setLogLevel,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Suppress internal @firebase/firestore SDK console spam (such as repeated resource-exhausted backoff logs)
// while keeping application-level structured error handling intact.
try {
  setLogLevel('silent');
} catch {
  // ignore
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const FIREBASE_SYNC_COLLECTION = 'app_sync_data';
export const FIREBASE_QR_SYNC_KEY = 'chillhealthy_qr_photo';

const QUOTA_CIRCUIT_BREAKER_STORAGE_KEY = 'chillhealthy_firestore_quota_paused_until';
const QUOTA_PAUSE_DURATION_MS = 30 * 60 * 1000; // Pause Firestore network calls for 30 minutes when daily quota is exhausted

let firestoreQuotaExhaustedUntil = 0;
let networkDisabled = false;
const activeSnapshotUnsubscribers = new Set<() => void>();
const lastWrittenPayloadByKey = new Map<string, string>();
const lastFetchedCacheByKey = new Map<
  string,
  { fetchedAt: number; record: { syncKey: string; payload: any; updatedAt: string; sourceClientId: string } | null }
>();
const MIN_FETCH_COOLDOWN_MS = 15000;

function loadQuotaBreakerState(): boolean {
  const now = Date.now();
  if (firestoreQuotaExhaustedUntil > now) return true;
  if (typeof window !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(QUOTA_CIRCUIT_BREAKER_STORAGE_KEY);
      if (raw) {
        const until = Number(raw);
        if (!Number.isNaN(until) && until > now) {
          firestoreQuotaExhaustedUntil = until;
          return true;
        }
        sessionStorage.removeItem(QUOTA_CIRCUIT_BREAKER_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
  return false;
}

export function isFirestoreQuotaExhausted(): boolean {
  return loadQuotaBreakerState();
}

function isQuotaExhaustedError(error: unknown): boolean {
  if (!error) return false;
  const code = (error as any)?.code || '';
  const msg = error instanceof Error ? error.message : String(error);
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    msg.includes('Quota exceeded') ||
    msg.includes('maximum backoff delay')
  );
}

function tripFirestoreQuotaCircuitBreaker(): void {
  const until = Date.now() + QUOTA_PAUSE_DURATION_MS;
  firestoreQuotaExhaustedUntil = until;
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.setItem(QUOTA_CIRCUIT_BREAKER_STORAGE_KEY, String(until));
    } catch {
      // ignore
    }
  }
  // Immediately unsubscribe all active onSnapshot listeners so the SDK stops retrying in a backoff loop
  for (const unsub of Array.from(activeSnapshotUnsubscribers)) {
    try {
      unsub();
    } catch {
      // ignore
    }
  }
  activeSnapshotUnsubscribers.clear();

  if (!networkDisabled) {
    networkDisabled = true;
    void disableNetwork(db).catch(() => {});
  }
}

// If sessionStorage already recorded quota exhaustion in this browser session, disable Firestore network immediately
if (typeof window !== 'undefined' && loadQuotaBreakerState()) {
  networkDisabled = true;
  void disableNetwork(db).catch(() => {});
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

  // If payload exceeds 880KB (e.g. due to multiple large base64 photos), trim base64 data from menuItems while keeping URLs and member/order records intact
  try {
    const clone = JSON.parse(json);
    if (clone && typeof clone === 'object') {
      if (Array.isArray(clone.menuItems)) {
        clone.menuItems = clone.menuItems.map((item: any) => {
          if (item?.image && typeof item.image === 'string' && item.image.startsWith('data:') && item.image.length > 50000) {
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

function withFirestoreTimeout<T>(promise: Promise<T>, timeoutMs = 1200): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('resource-exhausted: Firestore operation timed out in backoff queue'));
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
 * Fetches a single synchronized record from Firestore `/app_sync_data/{syncKey}` with quota circuit-breaking and read cooldown.
 */
export async function fetchFirebaseSyncKey<T = any>(
  rawSyncKey: string
): Promise<{ syncKey: string; payload: T; updatedAt: string; sourceClientId: string } | null> {
  const syncKey = sanitizeSyncKey(rawSyncKey);
  if (!syncKey) return null;

  const cached = lastFetchedCacheByKey.get(syncKey);
  if (isFirestoreQuotaExhausted()) {
    return (cached?.record as any) || null;
  }

  const now = Date.now();
  if (cached && now - cached.fetchedAt < MIN_FETCH_COOLDOWN_MS) {
    return (cached.record as any) || null;
  }

  const docPath = `${FIREBASE_SYNC_COLLECTION}/${syncKey}`;
  try {
    const snap = await withFirestoreTimeout(getDoc(doc(db, FIREBASE_SYNC_COLLECTION, syncKey)), 1200);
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
    await withFirestoreTimeout(setDoc(doc(db, FIREBASE_SYNC_COLLECTION, syncKey), record), 1200);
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
 */
export function subscribeFirebaseSyncKey<T = any>(
  rawSyncKey: string,
  onUpdate: (data: { syncKey: string; payload: T; updatedAt: string; sourceClientId: string }) => void
): () => void {
  const syncKey = sanitizeSyncKey(rawSyncKey);
  if (!syncKey || typeof window === 'undefined' || isFirestoreQuotaExhausted()) {
    return () => {};
  }

  const docPath = `${FIREBASE_SYNC_COLLECTION}/${syncKey}`;
  const docRef = doc(db, FIREBASE_SYNC_COLLECTION, syncKey);

  let unsub: (() => void) | null = null;
  unsub = onSnapshot(
    docRef,
    (snapshot) => {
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

  activeSnapshotUnsubscribers.add(unsub);

  return () => {
    if (unsub) {
      activeSnapshotUnsubscribers.delete(unsub);
      try {
        unsub();
      } catch {
        // ignore
      }
    }
  };
}
