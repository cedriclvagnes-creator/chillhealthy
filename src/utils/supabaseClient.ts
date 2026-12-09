import { createClient, SupabaseClient, RealtimeChannel } from '@supabase/supabase-js';

export const SUPABASE_SYNC_TABLE = 'app_sync_data';

const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY as string | undefined;

let supabaseClient: SupabaseClient | null = null;
let hasWarnedMissingCredentials = false;

export function getSupabaseClient(): SupabaseClient | null {
  if (supabaseClient) return supabaseClient;

  if (!supabaseUrl || !supabaseAnonKey) {
    if (!hasWarnedMissingCredentials) {
      hasWarnedMissingCredentials = true;
      console.warn(
        '[Supabase Sync] VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is missing from environment variables. ' +
          'Falling back to real-time Express server sync (/api/sync). To enable Supabase cloud sync across devices, ' +
          'set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment variables (e.g. Cloudflare Pages).'
      );
    }
    return null;
  }

  try {
    supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
    return supabaseClient;
  } catch (err) {
    console.warn('[Supabase Sync] Failed to initialize Supabase client:', err);
    return null;
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(getSupabaseClient());
}

export interface AppSyncDataRow<T = any> {
  sync_key: string;
  payload: T;
  updated_at: string;
}

/**
 * Fetches a single synchronized state row from Supabase `app_sync_data` by `sync_key`.
 */
export async function fetchSupabaseSyncKey<T = any>(syncKey: string): Promise<AppSyncDataRow<T> | null> {
  const client = getSupabaseClient();
  if (!client || !syncKey) return null;

  try {
    const { data, error } = await client
      .from(SUPABASE_SYNC_TABLE)
      .select('sync_key, payload, updated_at')
      .eq('sync_key', syncKey)
      .maybeSingle();

    if (error) {
      console.warn(`[Supabase Sync] Error fetching sync_key "${syncKey}":`, error.message);
      return null;
    }

    return (data as AppSyncDataRow<T>) || null;
  } catch (err) {
    console.warn(`[Supabase Sync] Unexpected error fetching sync_key "${syncKey}":`, err);
    return null;
  }
}

/**
 * Immediately upserts payload under `sync_key` into Supabase `app_sync_data`.
 */
export async function upsertSupabaseSyncKey<T = any>(
  syncKey: string,
  payload: T
): Promise<AppSyncDataRow<T> | null> {
  const client = getSupabaseClient();
  if (!client || !syncKey) return null;

  const updatedAt = new Date().toISOString();
  try {
    const { data, error } = await client
      .from(SUPABASE_SYNC_TABLE)
      .upsert(
        {
          sync_key: syncKey,
          payload,
          updated_at: updatedAt,
        },
        { onConflict: 'sync_key' }
      )
      .select('sync_key, payload, updated_at')
      .maybeSingle();

    if (error) {
      console.warn(`[Supabase Sync] Error upserting sync_key "${syncKey}":`, error.message);
      return null;
    }

    return (data as AppSyncDataRow<T>) || { sync_key: syncKey, payload, updated_at: updatedAt };
  } catch (err) {
    console.warn(`[Supabase Sync] Unexpected error upserting sync_key "${syncKey}":`, err);
    return null;
  }
}

/**
 * Subscribes to Supabase Realtime (`postgres_changes` on `INSERT` and `UPDATE` filtered by `sync_key`)
 * and re-fetches the latest row when the browser tab regains focus (`visibilitychange` / `focus`).
 */
export function subscribeSupabaseSyncKey<T = any>(
  syncKey: string,
  onUpdate: (row: AppSyncDataRow<T>) => void
): () => void {
  const client = getSupabaseClient();
  if (!client || !syncKey) {
    return () => {};
  }

  let isDisposed = false;
  let channel: RealtimeChannel | null = null;

  // 1. Initial fetch of the latest row for this sync_key
  void fetchSupabaseSyncKey<T>(syncKey).then((row) => {
    if (!isDisposed && row && row.payload) {
      onUpdate(row);
    }
  });

  // 2. Subscribe to Supabase Realtime postgres_changes (INSERT and UPDATE) filtered by sync_key
  try {
    const safeChannelName = `sync_${syncKey.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}`;
    channel = client
      .channel(safeChannelName)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: SUPABASE_SYNC_TABLE,
          filter: `sync_key=eq.${syncKey}`,
        },
        (changePayload) => {
          if (isDisposed) return;
          const newRow = changePayload.new as AppSyncDataRow<T>;
          if (newRow && newRow.payload !== undefined) {
            onUpdate(newRow);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: SUPABASE_SYNC_TABLE,
          filter: `sync_key=eq.${syncKey}`,
        },
        (changePayload) => {
          if (isDisposed) return;
          const newRow = changePayload.new as AppSyncDataRow<T>;
          if (newRow && newRow.payload !== undefined) {
            onUpdate(newRow);
          }
        }
      )
      .subscribe();
  } catch (err) {
    console.warn(`[Supabase Sync] Failed to subscribe to realtime for "${syncKey}":`, err);
  }

  // 3. Re-fetch latest row on visibilitychange / focus to recover cleanly after mobile sleep or backgrounding
  const handleVisibilityOrFocus = () => {
    if (isDisposed) return;
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      void fetchSupabaseSyncKey<T>(syncKey).then((row) => {
        if (!isDisposed && row && row.payload !== undefined) {
          onUpdate(row);
        }
      });
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('focus', handleVisibilityOrFocus);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
  }

  return () => {
    isDisposed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', handleVisibilityOrFocus);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    }
    if (channel && client) {
      try {
        void client.removeChannel(channel);
      } catch {
        // ignore cleanup error
      }
    }
  };
}
