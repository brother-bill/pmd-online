import { BALANCE } from '../../../../shared/config/balance.config';
import { isEmoteId } from '../../../../shared/config/emotes/emote-registry';

/**
 * Party chat wire protocol (doc 23). Three kinds ride one Trystero action:
 * 'q' = Quick Chat (a closed, i18n-keyed phrase id — safe for everyone),
 * 't' = Team Talk (free text, opt-in per profile, filtered on both ends),
 * 'e' = an emote (doc 23 §11 — a closed registry id, `p` carries it).
 *
 * The third kind is one character on the wire, and it buys the whole emote
 * feature the ordering, de-duplication, throttle, flood floor and mute the
 * other two already have. It is a closed vocabulary for the reason Quick
 * Chat is one: `p` must name a row in `emote-registry.ts` or the payload is
 * dropped, so a modified client can no more mint an emote than a phrase.
 *
 * Everything here is pure so the two-peer ordering sim (chat-log.spec) can
 * run the exact code the live transport runs.
 */
export type ChatKind = 'q' | 't' | 'e';

/**
 * The chat kinds the WORLD room carries (doc 50 §7a.4, §10.4): Quick Chat and
 * emotes always; free text (`t`) too while `BALANCE.worldTeamTalk` is on.
 * The one answer the session's send and receive gates and `ChatService` ask,
 * so the three walls cannot disagree.
 */
export function worldChatKinds(): readonly ChatKind[] {
    return BALANCE.worldTeamTalk ? ['q', 'e', 't'] : ['q', 'e'];
}

/** Does the world room carry this kind (`worldChatKinds`)? */
export function worldCarriesChatKind(kind: unknown): boolean {
    return (worldChatKinds() as readonly unknown[]).includes(kind);
}

/** Wire payload — flat scalars only (same index-signature rule as presence). */
interface ChatPayloadFields {
    [key: string]: string | number;
    /** 'q' = Quick Chat phrase, 't' = Team Talk free text, 'e' = emote. */
    k: ChatKind;
    /** Quick Chat phrase id, or the emote id for 'e' ('' for Team Talk). */
    p: string;
    /** Team Talk text ('' for Quick Chat and emotes). */
    t: string;
    /** Sender wall-clock ms — the log orders by (ts, peerId, seq). */
    ts: number;
    /** Per-sender running sequence — duplicate drop + stable tie-break. */
    seq: number;
}

/**
 * The wire payload. `c` sits outside the index signature only because an
 * optional key cannot sit inside one (TS2411); on the wire it is one more
 * flat scalar.
 */
export type ChatPayload = ChatPayloadFields & {
    /**
     * `'p'` = said to the party only although the sender holds a world: the
     * Team channel (doc 84 §3). Absent on every other line, and on every line
     * from a build before doc 84. The session never puts a `'p'` line on the
     * world room, so the relay never sees the key at all.
     */
    c?: 'p';
};

/**
 * Which conversation a log line belongs to (doc 84): `team` = only the party
 * heard it, `town` = it reached a Zosma world room too, so people outside the
 * party could hear it, `friends` = a direct message to or from one friend,
 * `guild` = a line to the player's Guild, wherever its members are (doc 102).
 */
export type ChatChannel = 'team' | 'town' | 'friends' | 'guild';

/** The visible tag on a line: one word (`story.chat.channel.*`). */
export const CHAT_CHANNEL_KEYS: Readonly<Record<ChatChannel, string>> = {
    team: 'story.chat.channel.team',
    town: 'story.chat.channel.town',
    friends: 'story.chat.channel.friends',
    guild: 'story.chat.channel.guild',
};

/** A channel's name, as the channel button and its menu say it: a chat, not a place. */
export const CHAT_CHANNEL_NAME_KEYS: Readonly<Record<ChatChannel, string>> = {
    team: 'story.chat.channel.nameTeam',
    town: 'story.chat.channel.nameTown',
    friends: 'story.chat.channel.friends',
    guild: 'story.chat.channel.nameGuild',
};

/** A direct message's other half (doc 84 §4): who it is with, and how it went. */
export interface ChatDirect {
    /** The friend's account id. */
    friend: number;
    /** The friend, as the friends list shows them. */
    name: string;
    /** Ours, and the relay answered `unreachable`. */
    undelivered: boolean;
    /** Read back from this device's history rather than heard this session. */
    kept: boolean;
}

/**
 * The log key of a friend's direct messages: their account, never a peer id
 * (a room may hold the same person under one, with a `seq` of its own).
 */
export function directPeerId(friend: number): string {
    return `dm:${friend}`;
}

/** A Guild line's other half (doc 102 §4, idea 3): who said it, and how it went. */
export interface ChatGuildLine {
    /** The guildmate's account id; null for our own. */
    from: number | null;
    /** Ours, and the relay answered that it reached nobody. */
    unheard: boolean;
}

/** The log key of a guildmate's Guild lines, for `directPeerId`'s reason. */
export function guildPeerId(member: number): string {
    return `guild:${member}`;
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
    if (p['k'] !== 'q' && p['k'] !== 't' && p['k'] !== 'e') return null;
    if (typeof p['p'] !== 'string' || typeof p['t'] !== 'string') return null;
    if (typeof p['ts'] !== 'number' || !Number.isFinite(p['ts'])) return null;
    if (typeof p['seq'] !== 'number' || !Number.isFinite(p['seq'])) return null;
    if (p['k'] === 'e') {
        // The whole emote validation (doc 23 §11.3): an id this build does
        // not know is a modified client — or simply an older peer — and
        // gets no partial delivery either way.
        if (!isEmoteId(p['p'])) return null;
    } else if (p['k'] === 'q') {
        if (p['p'].length === 0 || p['p'].length > MAX_PHRASE_ID_CHARS) return null;
    } else {
        const text = p['t'].trim();
        if (text.length === 0 || p['t'].length > BALANCE.chatMaxChars) return null;
    }
    const payload: ChatPayload = {
        k: p['k'],
        p: p['p'],
        t: p['t'],
        ts: p['ts'],
        seq: p['seq'],
    };
    // Any other value of `c` is an unknown marker from a later build: the
    // line is still a line, said to whoever its room reached.
    if (p['c'] === 'p') payload.c = 'p';
    return payload;
}

/** One rendered log line (post-filter, post-mute — display-ready). */
export interface ChatEntry {
    /** Sender peer id; CHAT_SELF for our own lines. */
    peerId: string;
    /** Sender team name at receive time. */
    name: string;
    /** Sender rank badge glyph at receive time — the text/fallback form. */
    badge: string;
    /** Sender rank tier at receive time; 0 when the sender never sent one. */
    rankTier: number;
    kind: ChatKind;
    /** Quick Chat phrase id, or the emote id for 'e' ('' for Team Talk). */
    phraseId: string;
    /** Display text — already filtered; '' when a muted peer's Quick Chat
     *  renders as its group glyph only. For 'e' this is the emote's NAME,
     *  which is what a screen reader hears for it (`chatLineSpeech`). */
    text: string;
    /** Group glyph for Quick Chat lines (shown alone when muted); for 'e',
     *  the emote's own fallback glyph. */
    glyph: string;
    ts: number;
    seq: number;
    /** Set on the Friends channel's lines, and only there. */
    direct?: ChatDirect;
    /** Set on the Guild channel's lines, and only there. */
    guild?: ChatGuildLine;
}

/**
 * What a screen reader hears for a line: "Team Rascal: hi!", "Team Rascal:
 * Nap". One wording for the chat panel's announcement of a peer's line and
 * a scene's announcement of an emote it performs, which used to be read out
 * as a log line in exactly these words (owner 2026-12-03 took emotes out of
 * the log).
 */
export function chatLineSpeech(entry: Pick<ChatEntry, 'name' | 'text' | 'glyph'>): string {
    return `${entry.name}: ${entry.text || entry.glyph}`;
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

    /**
     * Would a send be allowed at `now`? Asks WITHOUT consuming the slot.
     *
     * A refused send is silent — `sendChat` just answers false — so an e2e
     * that needs to space two lines used to sleep for longer than the
     * interval and hope. `__pmdTestApi.chatReady()` lets it wait on this
     * instead, and reading it must not be the thing that spends the budget.
     */
    ready(now: number): boolean {
        return now - this.lastSendAt >= this.intervalMs;
    }

    /** True (and consumes the slot) when a send is allowed at `now`. */
    tryAcquire(now: number): boolean {
        if (now - this.lastSendAt < this.intervalMs) return false;
        this.lastSendAt = now;
        return true;
    }

    /**
     * Hand the next send its slot back (e2e only — `ChatService.resetSession`).
     *
     * The budget is a fact about a SESSION, and a reload used to be how the
     * e2e suite got a new one. Once the suite started sharing a page, two
     * tests that each sent one emote were two sends a second apart, and the
     * second was silently refused — `playEmote` returned false and the spec
     * read it as "the wheel is broken".
     */
    reset(): void {
        this.lastSendAt = -Infinity;
    }
}
