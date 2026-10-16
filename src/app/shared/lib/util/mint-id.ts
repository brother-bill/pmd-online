/**
 * A fresh, unguessable id: `crypto.randomUUID()` wherever it exists.
 *
 * `randomUUID` is only defined in a SECURE context, so a page served over
 * plain http from a LAN address (a phone pointed at a dev box) has none. There
 * the id falls back to base-36 time plus ten random base-36 characters —
 * unique enough for a run, a grant or a lease, and never a crash.
 *
 * `fallbackPrefix` marks only the FALLBACK shape (`ev-` for the unlock
 * ledger's persisted event ids, `tab-` for a sync lease's owner), so an id
 * minted without `randomUUID` can be told apart in a stored row. A UUID never
 * carries it.
 */
export function mintId(fallbackPrefix = ''): string {
    const uuid = globalThis.crypto?.randomUUID;
    if (typeof uuid === 'function') return globalThis.crypto.randomUUID();
    return `${fallbackPrefix}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
