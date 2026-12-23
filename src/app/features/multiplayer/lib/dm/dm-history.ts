import { isRecord } from '../../../../shared/lib/util/is-record';

/**
 * The local history of Friends chat (doc 84 §4.4): each conversation's
 * lines, kept on this device only, per signed-in account.
 *
 * - **Where:** localStorage, under `pmd.dm.<userId>` (`dmHistoryKey`). Never
 *   in the save, so `SyncService` never pushes it and the cloud save never
 *   holds it; never sent to api-time or the relay. Another account on the
 *   same browser has its own key and never reads this one, and a guest has
 *   none (`FriendMessagesService` never opens one without an account).
 * - **What:** lines as shown, after the receive filter: who said it (`dir`),
 *   when, Quick Chat as its phrase id (so it reads in the player's language
 *   when read back) or free text as filtered, and whether an outgoing line
 *   was delivered (a `dmRe` marks it not).
 * - **Bounds:** `linesPerFriend` per conversation, the oldest line dropped
 *   first, and `maxConversations`, the least recently active conversation
 *   dropped whole (`BALANCE.friendMessages`, 100 and 30).
 * - **Never throws.** Unreadable JSON, or a row this build cannot read,
 *   reads as empty (a row) or is left out (a line); a storage that refuses
 *   a write (a full or blocked quota) costs that write and nothing else.
 *
 * Pure: no Angular, no clock of its own (every write is handed its `at`).
 */

/** The localStorage key one account's history lives under. */
export function dmHistoryKey(userId: number): string {
    return `pmd.dm.${userId}`;
}

/** One line of a conversation, as shown. */
export interface DmLine {
    /** When it was sent or arrived (epoch ms). */
    at: number;
    /** `out`: the player sent it; `in`: the friend did. */
    dir: 'in' | 'out';
    /** `q` Quick Chat, `t` free text (`WORLD_DM_KINDS`). */
    k: 'q' | 't';
    /** The Quick Chat phrase id; `''` for free text. */
    p: string;
    /** The free text as shown (filtered); `''` for Quick Chat. */
    t: string;
    /** False for an outgoing line the relay answered `unreachable`; true otherwise. */
    delivered: boolean;
}

/** One conversation: the friend's account id and their lines, oldest first. */
interface DmConversation {
    friend: number;
    /** The latest line's time: what decides which conversation goes first at the cap. */
    lastAt: number;
    lines: DmLine[];
}

interface DmHistoryLimits {
    linesPerFriend: number;
    maxConversations: number;
}

/** The part of `Storage` the store uses, so a spec can hand it a map. */
export type DmHistoryStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The stored document's version: a document of another one reads as empty. */
const VERSION = 1;

export class DmHistory {
    private readonly key: string;

    constructor(
        private readonly storage: DmHistoryStorage | null,
        userId: number,
        private readonly limits: DmHistoryLimits,
    ) {
        this.key = dmHistoryKey(userId);
    }

    /** One friend's lines, oldest first; empty for a friend with none. */
    conversation(friend: number): readonly DmLine[] {
        return this.read().find(c => c.friend === friend)?.lines ?? [];
    }

    /** The friends with a kept conversation, the most recently active first. */
    friends(): readonly number[] {
        return this.read()
            .sort((a, b) => b.lastAt - a.lastAt)
            .map(c => c.friend);
    }

    /**
     * Add one line to `friend`'s conversation, then hold both caps: the
     * conversation's oldest lines past `linesPerFriend`, and past
     * `maxConversations` the least recently active conversation (never the
     * one just written). Returns the conversation as kept.
     */
    append(friend: number, line: DmLine): readonly DmLine[] {
        const all = this.read();
        let conversation = all.find(c => c.friend === friend);
        if (!conversation) {
            conversation = { friend, lastAt: line.at, lines: [] };
            all.push(conversation);
        }
        conversation.lines = [...conversation.lines, line].slice(-this.limits.linesPerFriend);
        conversation.lastAt = Math.max(conversation.lastAt, line.at);
        const others = all
            .filter(c => c !== conversation)
            .sort((a, b) => b.lastAt - a.lastAt)
            .slice(0, Math.max(0, this.limits.maxConversations - 1));
        this.write([conversation, ...others]);
        return conversation.lines;
    }

    /**
     * Mark the latest outgoing line to `friend` that still reads delivered as
     * not delivered (a `dmRe`, which names the friend and not the line: the
     * relay answers as it reads each `dm`, so the latest one sent is the one
     * it is about). False when there is no such line.
     */
    markUndelivered(friend: number): boolean {
        const all = this.read();
        const conversation = all.find(c => c.friend === friend);
        if (!conversation) return false;
        for (let i = conversation.lines.length - 1; i >= 0; i--) {
            const line = conversation.lines[i];
            if (line.dir !== 'out') continue;
            if (!line.delivered) return false;
            conversation.lines[i] = { ...line, delivered: false };
            this.write(all);
            return true;
        }
        return false;
    }

    /** Delete one friend's conversation (unfriend, block). */
    clearConversation(friend: number): void {
        const all = this.read();
        const kept = all.filter(c => c.friend !== friend);
        if (kept.length !== all.length) this.write(kept);
    }

    /** Delete every conversation this account keeps on this device (Settings → Clear). */
    clearAll(): void {
        try {
            this.storage?.removeItem(this.key);
        } catch {
            /* a blocked storage holds nothing we could clear */
        }
    }

    /**
     * Keep only the conversations of `friends` (doc 84 §4.4: a friend who
     * left the list loses their history here the next time the list is read
     * without them). Returns the friend ids whose conversations went.
     */
    retain(friends: ReadonlySet<number>): number[] {
        const all = this.read();
        const gone = all.filter(c => !friends.has(c.friend)).map(c => c.friend);
        if (gone.length > 0) this.write(all.filter(c => friends.has(c.friend)));
        return gone;
    }

    private read(): DmConversation[] {
        let raw: string | null = null;
        try {
            raw = this.storage?.getItem(this.key) ?? null;
        } catch {
            return [];
        }
        if (raw === null) return [];
        let parsed: unknown;
        try {
            parsed = JSON.parse(raw);
        } catch {
            return [];
        }
        if (!isRecord(parsed) || parsed['v'] !== VERSION || !Array.isArray(parsed['conversations'])) return [];
        const seen = new Set<number>();
        const conversations: DmConversation[] = [];
        for (const row of parsed['conversations']) {
            const conversation = readConversation(row);
            if (!conversation || seen.has(conversation.friend)) continue;
            seen.add(conversation.friend);
            conversations.push(conversation);
        }
        return conversations;
    }

    private write(conversations: readonly DmConversation[]): void {
        try {
            if (conversations.length === 0) this.storage?.removeItem(this.key);
            else this.storage?.setItem(this.key, JSON.stringify({ v: VERSION, conversations }));
        } catch {
            /* a full or blocked quota costs this write, nothing more */
        }
    }
}

function isAccountId(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isTime(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function readConversation(row: unknown): DmConversation | null {
    if (!isRecord(row) || !isAccountId(row['friend']) || !Array.isArray(row['lines'])) return null;
    const lines = row['lines'].map(readLine).filter((line): line is DmLine => line !== null);
    if (lines.length === 0) return null;
    const lastAt = isTime(row['lastAt']) ? row['lastAt'] : Math.max(...lines.map(line => line.at));
    return { friend: row['friend'], lastAt, lines };
}

function readLine(row: unknown): DmLine | null {
    if (!isRecord(row) || !isTime(row['at'])) return null;
    const { dir, k, p, t, delivered } = row;
    if (dir !== 'in' && dir !== 'out') return null;
    if (k !== 'q' && k !== 't') return null;
    if (typeof p !== 'string' || typeof t !== 'string' || typeof delivered !== 'boolean') return null;
    return { at: row['at'], dir, k, p, t, delivered };
}
