import express from 'express';
import { createServer as createViteServer } from 'vite';
import fs from 'fs';
import path from 'path';
import { MEAL_ITEMS, MEAL_PLANS } from './src/data/menuData';
import {
  DEFAULT_SITE_SETTINGS,
  INITIAL_MEMBERS,
  INITIAL_REDEMPTIONS,
} from './src/data/initialStore';
import { synchronizeMalaysiaWeekdayBankHolidays } from './src/utils/malaysiaHolidays';
import { normalizeMalaysianPhone } from './src/utils/malaysiaPhone';
import {
  getMemberCanonicalKey,
  mergeMembersLists,
  mergeSingleRedemption,
  filterOutDeletedMembers,
  filterOutDeletedRedemptions,
  isLegacyDeletedSeedAccount,
  isLegacyDeletedRedemption,
  reconcileRedemptionsFromMembers,
  reconcileMembersFromRedemptions,
  GLOBAL_STORE_SYNC_KEY,
  mergeSyncPayloads,
  SyncStorePayload,
  isValidCustomQrUrl,
  sortMenuItemsOutOfStockLast,
} from './src/utils/syncClient';
import {
  fetchFirebaseSyncKey,
  upsertFirebaseSyncKey,
  FIREBASE_QR_SYNC_KEY,
} from './src/utils/firebaseClient';
import { MemberAccount, MealRedemption } from './src/types';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'chillhealthy_store.json');

interface ServerStore {
  siteSettings: typeof DEFAULT_SITE_SETTINGS;
  packages: typeof MEAL_PLANS;
  menuItems: typeof MEAL_ITEMS;
  members: MemberAccount[];
  deletedMemberIds: string[];
  redemptions: MealRedemption[];
  deletedRedemptionIds: string[];
  refundRecords: any[];
  adminCredentials?: { username: string; password: string };
  updatedAt: string;
  hasCustomUpdates: boolean;
}

/**
 * Ensures any customer phone present in active redemptions (e.g. Package Subscription or Meal Plan orders)
 * has a corresponding registered MemberAccount in members with activePackage populated so they appear in Back Office
 * and can log in from any device worldwide, unless that customer was explicitly deleted by Admin.
 */
function reconcileMembersWithOrders(
  members: MemberAccount[],
  redemptions: MealRedemption[],
  deletedMemberIds: string[]
): MemberAccount[] {
  return reconcileMembersFromRedemptions(members, redemptions, deletedMemberIds);
}

function mergeRedemptionsList(
  existing: MealRedemption[],
  incoming: MealRedemption[],
  deletedRedemptionIds: string[],
  deletedMemberIds: string[] = []
): MealRedemption[] {
  const cleanExisting = filterOutDeletedRedemptions(
    existing || [],
    deletedRedemptionIds,
    deletedMemberIds
  );
  const cleanIncoming = filterOutDeletedRedemptions(
    incoming || [],
    deletedRedemptionIds,
    deletedMemberIds
  );
  const map = new Map<string, MealRedemption>();

  for (const r of cleanExisting) {
    if (!r || !r.id) continue;
    map.set(r.id, r);
  }
  for (const r of cleanIncoming) {
    if (!r || !r.id) continue;
    const prev = map.get(r.id);
    map.set(r.id, prev ? mergeSingleRedemption(prev, r) : r);
  }
  return Array.from(map.values());
}

function getDefaultStore(): ServerStore {
  const initialSync = synchronizeMalaysiaWeekdayBankHolidays(
    DEFAULT_SITE_SETTINGS.disabledDeliveryDates || [],
    new Date(),
    3
  );
  return {
    siteSettings: {
      ...DEFAULT_SITE_SETTINGS,
      autoSyncMalaysiaBankHolidays: true,
      disabledDeliveryDates: initialSync.updatedDisabledDates,
    },
    packages: MEAL_PLANS,
    menuItems: MEAL_ITEMS,
    members: INITIAL_MEMBERS,
    deletedMemberIds: ['mem-uuu-8587'],
    redemptions: INITIAL_REDEMPTIONS,
    deletedRedemptionIds: ['CH-261007-6834', 'red-101', 'red-102', 'red-103'],
    refundRecords: [],
    updatedAt: new Date().toISOString(),
    hasCustomUpdates: true,
  };
}

function loadStoreFromDisk(): ServerStore {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      const defaults = getDefaultStore();

      // Respect admin's exact menu items (including added/deleted items & custom sequence) and sort out-of-stock items last
      let mergedMenu = sortMenuItemsOutOfStockLast(
        defaults.menuItems,
        parsed.siteSettings?.outOfStockDishes
      );
      if (Array.isArray(parsed.menuItems) && parsed.menuItems.length > 0) {
        mergedMenu = sortMenuItemsOutOfStockLast(
          parsed.menuItems,
          parsed.siteSettings?.outOfStockDishes
        );
      }

      const deletedMemberIds: string[] = Array.isArray(parsed.deletedMemberIds)
        ? parsed.deletedMemberIds
        : defaults.deletedMemberIds;

      const deletedRedemptionIds: string[] = Array.from(
        new Set([
          ...defaults.deletedRedemptionIds,
          ...(Array.isArray(parsed.deletedRedemptionIds) ? parsed.deletedRedemptionIds : []),
        ])
      );

      const loadedMembers = Array.isArray(parsed.members)
        ? filterOutDeletedMembers(parsed.members, deletedMemberIds)
        : [];

      const loadedRedemptions = Array.isArray(parsed.redemptions)
        ? mergeRedemptionsList([], parsed.redemptions, deletedRedemptionIds, deletedMemberIds)
        : [];

      const reconciledRedemptions = reconcileRedemptionsFromMembers(
        loadedMembers,
        loadedRedemptions,
        deletedRedemptionIds,
        mergedMenu
      );

      const mergedSiteSettings = {
        ...defaults.siteSettings,
        ...(parsed.siteSettings || {}),
      };
      if (!isValidCustomQrUrl(mergedSiteSettings.paymentQrUrl)) {
        mergedSiteSettings.paymentQrUrl = '';
      }
      if (
        mergedSiteSettings.paymentBankName &&
        (mergedSiteSettings.paymentBankName.includes('HLB') ||
          mergedSiteSettings.paymentBankName.includes('Hong Leong'))
      ) {
        mergedSiteSettings.paymentBankName = 'DuitNow QR';
      }
      if (
        !mergedSiteSettings.paymentMerchantName ||
        mergedSiteSettings.paymentMerchantName === 'Chill Healthy Trading'
      ) {
        mergedSiteSettings.paymentMerchantName = 'CHILL HEALTHY TRADING';
      }

      return {
        siteSettings: mergedSiteSettings,
        packages:
          Array.isArray(parsed.packages) && parsed.packages.length > 0
            ? parsed.packages
            : defaults.packages,
        menuItems: mergedMenu,
        members: reconcileMembersWithOrders(loadedMembers, reconciledRedemptions, deletedMemberIds),
        deletedMemberIds,
        redemptions: reconciledRedemptions,
        deletedRedemptionIds,
        refundRecords: Array.isArray(parsed.refundRecords) ? parsed.refundRecords : [],
        adminCredentials: parsed.adminCredentials || undefined,
        updatedAt: parsed.updatedAt || new Date().toISOString(),
        hasCustomUpdates: true,
      };
    }
  } catch (err) {
    console.error('Failed to load store from disk, using defaults:', err);
  }
  return getDefaultStore();
}

function saveStoreToDisk(
  storeToSave: ServerStore,
  skipFirebasePush = false,
  sourceClientId = 'server_node',
  syncQrDoc = false
) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(storeToSave, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist store to disk:', err);
  }

  if (!skipFirebasePush) {
    void (async () => {
      try {
        const originId = sourceClientId || 'server_node';
        const validQr = isValidCustomQrUrl(storeToSave.siteSettings.paymentQrUrl)
          ? storeToSave.siteSettings.paymentQrUrl
          : '';
        const compactForFirebase: SyncStorePayload = {
          ...storeToSave,
          siteSettings: {
            ...storeToSave.siteSettings,
            paymentQrUrl:
              validQr && validQr.length > 450000 ? '__FIREBASE_QR_DOC__' : validQr,
          },
        };
        await upsertFirebaseSyncKey(GLOBAL_STORE_SYNC_KEY, compactForFirebase, originId);
        if (syncQrDoc && validQr) {
          await upsertFirebaseSyncKey(
            FIREBASE_QR_SYNC_KEY,
            {
              paymentQrUrl: validQr,
              paymentQrMargin: storeToSave.siteSettings.paymentQrMargin ?? 4,
              paymentQrScale: storeToSave.siteSettings.paymentQrScale ?? 100,
              updatedAt: storeToSave.updatedAt,
            },
            originId
          );
        }
      } catch (err) {
        console.warn('[Server Firebase Sync] Warning syncing store to Firestore:', err);
      }
    })();
  }
}

let store: ServerStore = loadStoreFromDisk();
saveStoreToDisk(store, true);

async function hydrateStoreFromFirebaseCloud() {
  try {
    const [fbGlobal, fbQr] = await Promise.all([
      fetchFirebaseSyncKey<SyncStorePayload>(GLOBAL_STORE_SYNC_KEY),
      fetchFirebaseSyncKey<{
        paymentQrUrl?: string;
        paymentQrMargin?: number;
        paymentQrScale?: number;
      }>(FIREBASE_QR_SYNC_KEY),
    ]);

    if (fbGlobal?.payload) {
      const qrFromDoc = isValidCustomQrUrl(fbQr?.payload?.paymentQrUrl)
        ? fbQr!.payload!.paymentQrUrl!
        : '';
      const qrFromGlobal = isValidCustomQrUrl(fbGlobal.payload.siteSettings?.paymentQrUrl)
        ? fbGlobal.payload.siteSettings!.paymentQrUrl!
        : '';
      const resolvedCloudQr = qrFromDoc || qrFromGlobal;

      const cloudStore: SyncStorePayload = {
        ...fbGlobal.payload,
        ...(fbGlobal.payload.siteSettings
          ? {
              siteSettings: {
                ...fbGlobal.payload.siteSettings,
                paymentQrUrl: resolvedCloudQr,
              },
            }
          : {}),
      };

      const merged = mergeSyncPayloads([store, cloudStore]);
      if (merged) {
        const delMems = merged.deletedMemberIds || store.deletedMemberIds;
        const delReds = merged.deletedRedemptionIds || store.deletedRedemptionIds;
        const nextMembers = reconcileMembersWithOrders(
          merged.members || store.members,
          merged.redemptions || store.redemptions,
          delMems
        );
        const rawMenu = merged.menuItems || store.menuItems;
        const sortedMenu = sortMenuItemsOutOfStockLast(
          rawMenu,
          (merged.siteSettings || store.siteSettings)?.outOfStockDishes
        );
        const nextRedemptions = reconcileRedemptionsFromMembers(
          nextMembers,
          filterOutDeletedRedemptions(
            merged.redemptions || store.redemptions,
            delReds,
            delMems
          ),
          delReds,
          sortedMenu
        );
        store = {
          ...store,
          siteSettings: merged.siteSettings || store.siteSettings,
          packages: merged.packages || store.packages,
          menuItems: sortedMenu,
          members: nextMembers,
          deletedMemberIds: delMems,
          redemptions: nextRedemptions,
          deletedRedemptionIds: delReds,
          refundRecords: merged.refundRecords || store.refundRecords,
          updatedAt: merged.updatedAt || new Date().toISOString(),
        };
        saveStoreToDisk(store, false, 'server_node', Boolean(resolvedCloudQr));
        broadcastSyncEvent('firebase_cloud');
        return;
      }
    }

    // Seed Firebase Firestore with current authoritative server store on initial setup
    saveStoreToDisk(store, false, 'server_node', true);
  } catch (err) {
    console.warn('[Server Firebase Sync] Initial cloud hydration warning:', err);
  }
}

void hydrateStoreFromFirebaseCloud();

// Connected SSE clients for instant real-time push across mobile, tablet, and website worldwide
const sseClients = new Set<express.Response>();

function broadcastSyncEvent(sourceClientId?: string) {
  const payload = JSON.stringify({
    type: 'SYNC_UPDATE',
    sourceClientId: sourceClientId || null,
    store,
  });
  for (const client of sseClients) {
    try {
      client.write(`data: ${payload}\n\n`);
    } catch {
      sseClients.delete(client);
    }
  }
}

function replicateToPeerOrigin(req: express.Request, body: any) {
  try {
    if (req.headers['x-peer-replicated']) return;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
    let peerHost = '';
    if (host.startsWith('ais-dev-')) {
      peerHost = host.replace(/^ais-dev-/, 'ais-pre-');
    } else if (host.startsWith('ais-pre-')) {
      peerHost = host.replace(/^ais-pre-/, 'ais-dev-');
    }
    if (!peerHost || peerHost === host) return;

    const peerUrl = `https://${peerHost}/api/sync`;
    void fetch(peerUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Peer-Replicated': 'true',
      },
      body: JSON.stringify(body),
    }).catch(() => {
      // ignore if peer container is sleeping
    });
  } catch {
    // ignore
  }
}

async function startServer() {
  const app = express();

  // Enable CORS so Live Mode (ais-pre) and Dev Mode (ais-dev) synchronize seamlessly across all devices worldwide
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Peer-Replicated');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Support base64 photo uploads and full store synchronization payloads
  app.use(express.json({ limit: '50mb' }));

  // GET /api/sync - Retrieve authoritative synchronized Back Office & Store state
  app.get('/api/sync', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.json(store);
  });

  // GET /api/sync/stream - Server-Sent Events stream for real-time updates to mobile, tablet & website
  app.get('/api/sync/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    // Send initial snapshot immediately upon connection
    const initialPayload = JSON.stringify({
      type: 'INITIAL_STATE',
      store,
    });
    res.write(`data: ${initialPayload}\n\n`);

    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // POST /api/sync - Update Back Office / Store state & broadcast to all devices worldwide
  app.post('/api/sync', (req, res) => {
    const body = req.body || {};
    replicateToPeerOrigin(req, body);
    const {
      siteSettings,
      packages,
      menuItems,
      members,
      upsertMember,
      replaceMembers,
      redemptions,
      upsertRedemption,
      refundRecords,
      adminCredentials,
      deletedMemberId,
      deletedRedemptionId,
      deletedRedemptionIds,
      sourceClientId,
    } = body;

    let changed = false;

    if (siteSettings && typeof siteSettings === 'object') {
      const cleanedIncomingSettings = { ...siteSettings };
      if (!isValidCustomQrUrl(cleanedIncomingSettings.paymentQrUrl)) {
        cleanedIncomingSettings.paymentQrUrl = '';
      }
      if (
        cleanedIncomingSettings.paymentBankName &&
        (cleanedIncomingSettings.paymentBankName.includes('HLB') ||
          cleanedIncomingSettings.paymentBankName.includes('Hong Leong'))
      ) {
        cleanedIncomingSettings.paymentBankName = 'DuitNow QR';
      }

      const existingQr = isValidCustomQrUrl(store.siteSettings.paymentQrUrl)
        ? store.siteSettings.paymentQrUrl
        : '';

      const nextQr = body.clearPaymentQr
        ? ''
        : cleanedIncomingSettings.paymentQrUrl || existingQr;

      store.siteSettings = {
        ...store.siteSettings,
        ...cleanedIncomingSettings,
        paymentQrUrl: nextQr,
      };
      if (Array.isArray(store.siteSettings.outOfStockDishes)) {
        store.menuItems = sortMenuItemsOutOfStockLast(
          store.menuItems,
          store.siteSettings.outOfStockDishes
        );
      }
      changed = true;
    } else if (body.clearPaymentQr) {
      store.siteSettings = {
        ...store.siteSettings,
        paymentQrUrl: '',
      };
      changed = true;
    }

    if (Array.isArray(packages) && packages.length > 0) {
      store.packages = packages;
      changed = true;
    }

    if (Array.isArray(menuItems) && menuItems.length > 0) {
      store.menuItems = sortMenuItemsOutOfStockLast(
        menuItems,
        store.siteSettings.outOfStockDishes
      );
      const outIds = store.menuItems.filter((m) => Boolean(m.isOutOfStock)).map((m) => m.id);
      store.siteSettings = {
        ...store.siteSettings,
        outOfStockDishes: outIds,
      };
      changed = true;
    }

    // Handle explicit deletion of a member
    if (deletedMemberId) {
      const targetMember = store.members.find(
        (m) =>
          m.id === deletedMemberId ||
          normalizeMalaysianPhone(m.phone) === normalizeMalaysianPhone(deletedMemberId)
      );
      const keysToDelete = new Set<string>([deletedMemberId]);
      const normDel = normalizeMalaysianPhone(deletedMemberId);
      if (normDel) keysToDelete.add(normDel);
      if (targetMember) {
        if (targetMember.id) keysToDelete.add(targetMember.id);
        if (targetMember.phone) {
          keysToDelete.add(targetMember.phone);
          const nPhone = normalizeMalaysianPhone(targetMember.phone);
          if (nPhone) keysToDelete.add(nPhone);
        }
        if (targetMember.memberNumber) {
          keysToDelete.add(targetMember.memberNumber);
        }
      }

      store.deletedMemberIds = Array.from(
        new Set([...(store.deletedMemberIds || []), ...Array.from(keysToDelete)])
      );
      store.members = filterOutDeletedMembers(store.members, store.deletedMemberIds);
      // Also remove unconfirmed package subscription orders belonging to the deleted member so they don't reappear in Pending Queue
      store.redemptions = store.redemptions.filter((r) => {
        const rPhone = normalizeMalaysianPhone(r.memberPhone || '');
        if (keysToDelete.has(r.memberId) || (rPhone && keysToDelete.has(rPhone))) {
          return false;
        }
        return true;
      });
      changed = true;
    }

    // Handle explicit registration / upsert of a member from any device worldwide
    if (upsertMember && typeof upsertMember === 'object' && !isLegacyDeletedSeedAccount(upsertMember)) {
      const normPhone = normalizeMalaysianPhone(upsertMember.phone || upsertMember.memberNumber || '');
      const stampedMember: MemberAccount = {
        ...upsertMember,
        id: upsertMember.id || normPhone,
        memberNumber: normPhone || upsertMember.memberNumber || upsertMember.phone,
        phone: normPhone || upsertMember.phone,
        registeredAt: upsertMember.registeredAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // Remove this newly registered/updated member's keys from deletedMemberIds tombstone list
      const removeKeys = new Set<string>(
        [
          stampedMember.id?.toLowerCase(),
          stampedMember.phone?.toLowerCase(),
          stampedMember.memberNumber?.toLowerCase(),
          normPhone,
        ].filter(Boolean) as string[]
      );
      store.deletedMemberIds = (store.deletedMemberIds || []).filter(
        (id) => !removeKeys.has(id.toLowerCase()) && !removeKeys.has(normalizeMalaysianPhone(id))
      );

      store.members = mergeMembersLists(
        store.members,
        [stampedMember],
        null,
        store.deletedMemberIds
      );
      changed = true;
    }

    if (Array.isArray(members)) {
      if (replaceMembers) {
        store.members = filterOutDeletedMembers(members, store.deletedMemberIds);
      } else {
        store.members = mergeMembersLists(
          store.members,
          members,
          null,
          store.deletedMemberIds
        );
      }
      changed = true;
    }

    const delRedIds = Array.from(
      new Set(
        [
          ...(deletedRedemptionId ? [deletedRedemptionId] : []),
          ...(Array.isArray(deletedRedemptionIds) ? deletedRedemptionIds : []),
        ].filter(Boolean) as string[]
      )
    );
    if (delRedIds.length > 0) {
      store.deletedRedemptionIds = Array.from(
        new Set([...(store.deletedRedemptionIds || []), ...delRedIds])
      );
      const delSet = new Set(delRedIds);
      store.redemptions = store.redemptions.filter(
        (r) => !delSet.has(r.id) && (!r.orderNumber || !delSet.has(r.orderNumber))
      );
      changed = true;
    }

    if (upsertRedemption && typeof upsertRedemption === 'object') {
      store.redemptions = mergeRedemptionsList(
        store.redemptions,
        [upsertRedemption],
        store.deletedRedemptionIds,
        store.deletedMemberIds
      );
      changed = true;
    }

    if (Array.isArray(redemptions)) {
      store.redemptions = mergeRedemptionsList(
        store.redemptions,
        redemptions,
        store.deletedRedemptionIds,
        store.deletedMemberIds
      );
      changed = true;
    }

    // Ensure any customer phone in active redemptions has a valid member record for cross-device login
    store.members = reconcileMembersWithOrders(
      store.members,
      store.redemptions,
      store.deletedMemberIds
    );
    store.redemptions = reconcileRedemptionsFromMembers(
      store.members,
      store.redemptions,
      store.deletedRedemptionIds,
      store.menuItems
    );

    if (Array.isArray(refundRecords)) {
      const refundMap = new Map<string, any>();
      for (const rec of [...store.refundRecords, ...refundRecords]) {
        if (rec && rec.id) refundMap.set(rec.id, rec);
      }
      store.refundRecords = Array.from(refundMap.values());
      changed = true;
    }

    if (adminCredentials && typeof adminCredentials === 'object') {
      store.adminCredentials = adminCredentials;
      changed = true;
    }

    if (changed || body.forceBroadcast) {
      store.updatedAt = new Date().toISOString();
      store.hasCustomUpdates = true;
      saveStoreToDisk(
        store,
        Boolean(body.skipFirebasePush),
        sourceClientId || 'server_node',
        Boolean(siteSettings || body.clearPaymentQr)
      );
      broadcastSyncEvent(sourceClientId);
    }

    res.json({
      ok: true,
      updatedAt: store.updatedAt,
      store,
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CHILL Healthy synchronized server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
