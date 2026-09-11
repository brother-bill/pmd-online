import { BALANCE } from '../../config/balance.config';

/**
 * Party chat wire protocol (doc 23). Two kinds ride one Trystero action:
 * 'q' = Quick Chat (a closed, i18n-keyed phrase id — safe for everyone),
 * 't' = Team Talk (free text, opt-in per profile, filtered on both ends).
 *
 * Everything here is pure so the two-peer ordering sim (chat-log.spec) can
 * run the exact code the live transport runs.
 */
export type ChatKind = 'q' | 't';

/** Wire payload — flat scalars only (same index-signature rule as presence). */
export interface ChatPayload {
    [key: string]: string | number;
    /** 'q' = Quick Chat phrase, 't' = Team Talk free text. */
    k: ChatKind;
    /** Quick Chat phrase id ('' for Team Talk). */
    p: string;
    /** Team Talk text ('' for Quick Chat). */
    t: string;
    /** Sender wall-clock ms — the log orders by (ts, peerId, seq). */
    ts: number;
    /** Per-sender running sequence — duplicate drop + stable tie-break. */
    seq: number;
}

/** Phrase ids are config keys, never free text — keep them short and sane. */
const MAX_PHRASE_ID_CHARS = 64;

/**
 * Validate an untrusted incoming payload. Oversize Team Talk is DROPPED
 * (not truncated): a well-behaved client never sends it, so anything over
 * the cap is a modified client and gets no partial delivery.
 */
export function parseChatPayload(raw: unknown): ChatPayload | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (p['k'] !== 'q' && p['k'] !== 't') return null;
    if (typeof p['p'] !== 'string' || typeof p['t'] !== 'string') return null;
    if (typeof p['ts'] !== 'number' || !Number.isFinite(p['ts'])) return null;
    if (typeof p['seq'] !== 'number' || !Number.isFinite(p['seq'])) return null;
    if (p['k'] === 'q') {
        if (p['p'].length === 0 || p['p'].length > MAX_PHRASE_ID_CHARS) return null;
    } else {
        const text = p['t'].trim();
        if (text.length === 0 || p['t'].length > BALANCE.chatMaxChars) return null;
    }
    return {
        k: p['k'],
        p: p['p'],
        t: p['t'],
        ts: p['ts'],
        seq: p['seq'],
    };
}

/** One rendered log line (post-filter, post-mute — display-ready). */
export interface ChatEntry {
    /** Sender peer id; CHAT_SELF for our own lines. */
    peerId: string;
    /** Sender team name at receive time. */
    name: string;
    /** Sender rank badge glyph at receive time. */
    badge: string;
    kind: ChatKind;
    /** Quick Chat phrase id ('' for Team Talk). */
    phraseId: string;
    /** Display text — already filtered; '' when a muted peer's Quick Chat
     *  renders as its group glyph only. */
    text: string;
    /** Group glyph for Quick Chat lines (shown alone when muted). */
    glyph: string;
    ts: number;
    seq: number;
}

/** Log key for our own lines (selfId is transport detail the UI never needs). */
export const CHAT_SELF = 'self';

/** Total order every client agrees on: (ts, peerId, seq). */
export function compareChatEntries(a: ChatEntry, b: ChatEntry): number {
    if (a.ts !== b.ts) return a.ts - b.ts;
    if (a.peerId !== b.peerId) return a.peerId < b.peerId ? -1 : 1;
    return a.seq - b.seq;
}

/**
 * Mutes are stored by TEAM-NAME hash, not peer id — Trystero's selfId is
 * fresh every page load, so a peer-id mute would silently expire on the
 * next visit. djb2, hex, no crypto needed (it's a local block list).
 */
export function hashTeamName(name: string): string {
    let hash = 5381;
    for (let i = 0; i < name.length; i++) {
        hash = ((hash << 5) + hash + name.charCodeAt(i)) | 0;
    }
    return (hash >>> 0).toString(16);
}

/** Local send throttle (BALANCE.chatRateLimitMs) — pure for unit tests. */
export class ChatSendThrottle {
    private lastSendAt = -Infinity;

    constructor(private readonly intervalMs = BALANCE.chatRateLimitMs) {}

    /** True (and consumes the slot) when a send is allowed at `now`. */
    tryAcquire(now: number): boolean {
        if (now - this.lastSendAt < this.intervalMs) return false;
        this.lastSendAt = now;
        return true;
    }
}
