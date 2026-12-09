# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Strict Document ID & Key Matching**: Every document in `/app_sync_data/{syncKey}` must have a `syncKey` path variable matching `^[a-zA-Z0-9_\-]+$` with length between 1 and 128 characters, and `incoming().syncKey == syncKey`.
2. **Immutable Sync Key**: Once created, `syncKey` is immutable (`incoming().syncKey == existing().syncKey`).
3. **Strict Schema & No Shadow Fields**: Documents in `/app_sync_data/{syncKey}` must contain all required fields (`['syncKey', 'payloadData', 'sourceClientId', 'updatedAtIso']`) and only those allowed fields (`hasOnly(['syncKey', 'payloadData', 'sourceClientId', 'updatedAtIso'])`).
4. **Volumetric Boundaries**: `payloadData` must be a string with `size() >= 2 && size() <= 900000`; `sourceClientId` must match `^[a-zA-Z0-9_\-]+$` with `size() >= 1 && size() <= 128`; `updatedAtIso` must be a string with `size() >= 10 && size() <= 64`.
5. **No Collection Listing or Deletion**: `allow list: if false;` and `allow delete: if false;` prevent bulk scraping or destructive deletion of sync keys.

## 2. The "Dirty Dozen" Payloads
1. **Shadow Field Injection**: `{ syncKey: "0126189919", payloadData: "{}", sourceClientId: "client-1", updatedAtIso: "2026-12-08T00:00:00.000Z", isAdmin: true }` -> `PERMISSION_DENIED`
2. **Mismatched Path & Field Key**: Path `/app_sync_data/0126189919` with `{ syncKey: "0129999999", payloadData: "{}", sourceClientId: "client-1", updatedAtIso: "2026-12-08T00:00:00.000Z" }` -> `PERMISSION_DENIED`
3. **Immutable Key Mutation on Update**: Updating `syncKey` from `"0126189919"` to `"0128888888"` -> `PERMISSION_DENIED`
4. **Oversized ID Poisoning**: Path `/app_sync_data/` + 200-char ID -> `PERMISSION_DENIED`
5. **Invalid Regex Characters in syncKey**: `{ syncKey: "bad$key!", ... }` -> `PERMISSION_DENIED`
6. **Type Confusion on payloadData**: `{ syncKey: "0126189919", payloadData: 12345, sourceClientId: "client-1", updatedAtIso: "2026-12-08T00:00:00.000Z" }` -> `PERMISSION_DENIED`
7. **Empty payloadData**: `{ syncKey: "0126189919", payloadData: "", sourceClientId: "client-1", updatedAtIso: "2026-12-08T00:00:00.000Z" }` -> `PERMISSION_DENIED`
8. **Oversized payloadData (>900KB)**: `payloadData` of 950,000 chars -> `PERMISSION_DENIED`
9. **Invalid sourceClientId Regex**: `{ syncKey: "0126189919", payloadData: "{}", sourceClientId: "bad client!", updatedAtIso: "2026-12-08T00:00:00.000Z" }` -> `PERMISSION_DENIED`
10. **Missing Required Field (`updatedAtIso`)**: `{ syncKey: "0126189919", payloadData: "{}", sourceClientId: "client-1" }` -> `PERMISSION_DENIED`
11. **Unauthorized Collection List Query**: `getDocs(collection(db, 'app_sync_data'))` -> `PERMISSION_DENIED`
12. **Unauthorized Document Deletion**: `deleteDoc(doc(db, 'app_sync_data', '0126189919'))` -> `PERMISSION_DENIED`
