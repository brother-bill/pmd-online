/**
 * A random UUIDv4, the one id shape api-time's population routes take (#3524:
 * `sid` and `installId`; anything else is a 400).
 *
 * Not `mintId`: its fallback outside a secure context (a phone on a LAN dev
 * box) is a base-36 id, which those routes would refuse. `getRandomValues`
 * exists in every context, so the fallback here is still a v4.
 */
export function uuidV4(): string {
    const crypto = globalThis.crypto;
    if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The shape api-time accepts, either case. */
export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
