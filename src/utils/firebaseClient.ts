import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  onSnapshot,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const FIREBASE_SYNC_COLLECTION = 'app_sync_data';
export const FIREBASE_QR_SYNC_KEY = 'chillhealthy_qr_photo';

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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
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
 * Fetches a single synchronized record from Firestore `/app_sync_data/{syncKey}`.
 */
export async function fetchFirebaseSyncKey<T = any>(
  rawSyncKey: string
): Promise<{ syncKey: string; payload: T; updatedAt: string; sourceClientId: string } | null> {
  const syncKey = sanitizeSyncKey(rawSyncKey);
  if (!syncKey) return null;

  const docPath = `${FIREBASE_SYNC_COLLECTION}/${syncKey}`;
  try {
    const snap = await getDoc(doc(db, FIREBASE_SYNC_COLLECTION, syncKey));
    if (!snap.exists()) return null;
    const data = snap.data() as FirebaseAppSyncRecord;
    if (!data || typeof data.payloadData !== 'string') return null;
    const parsed = JSON.parse(data.payloadData) as T;
    return {
      syncKey: data.syncKey,
      payload: parsed,
      updatedAt: data.updatedAtIso,
      sourceClientId: data.sourceClientId,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.GET, docPath);
    }
    console.warn(`[Firebase Sync] Failed to fetch syncKey "${syncKey}":`, error);
    return null;
  }
}

/**
 * Upserts a synchronized record to Firestore `/app_sync_data/{syncKey}`.
 */
export async function upsertFirebaseSyncKey<T = any>(
  rawSyncKey: string,
  payload: T,
  rawSourceClientId: string
): Promise<{ syncKey: string; payload: T; updatedAt: string } | null> {
  const syncKey = sanitizeSyncKey(rawSyncKey);
  if (!syncKey) return null;

  const sourceClientId = sanitizeSyncKey(rawSourceClientId || 'client_default') || 'client_default';
  const updatedAtIso = new Date().toISOString().slice(0, 64);
  const payloadData = serializeBoundedPayload(payload);

  const record: FirebaseAppSyncRecord = {
    syncKey,
    payloadData,
    sourceClientId,
    updatedAtIso,
  };

  const docPath = `${FIREBASE_SYNC_COLLECTION}/${syncKey}`;
  try {
    await setDoc(doc(db, FIREBASE_SYNC_COLLECTION, syncKey), record);
    return {
      syncKey,
      payload,
      updatedAt: updatedAtIso,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.WRITE, docPath);
    }
    console.warn(`[Firebase Sync] Failed to upsert syncKey "${syncKey}":`, error);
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
  if (!syncKey || typeof window === 'undefined') {
    return () => {};
  }

  const docPath = `${FIREBASE_SYNC_COLLECTION}/${syncKey}`;
  const docRef = doc(db, FIREBASE_SYNC_COLLECTION, syncKey);

  const unsubscribe = onSnapshot(
    docRef,
    (snapshot) => {
      if (!snapshot.exists()) return;
      try {
        const data = snapshot.data() as FirebaseAppSyncRecord;
        if (!data || typeof data.payloadData !== 'string') return;
        const parsed = JSON.parse(data.payloadData) as T;
        onUpdate({
          syncKey: data.syncKey,
          payload: parsed,
          updatedAt: data.updatedAtIso,
          sourceClientId: data.sourceClientId,
        });
      } catch (err) {
        console.warn(`[Firebase Sync] Failed to parse snapshot for "${syncKey}":`, err);
      }
    },
    (error) => {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        try {
          handleFirestoreError(error, OperationType.GET, docPath);
        } catch {
          // logged by handleFirestoreError
        }
      } else {
        console.warn(`[Firebase Sync] Snapshot listener warning for "${syncKey}":`, error);
      }
    }
  );

  return unsubscribe;
}
