import { BALANCE } from '../../config/balance.config';
import { findQuickChatGroup } from '../../config/quick-chat.config';
import { filterChatText } from './chat-filter';
import {
    CHAT_SELF,
    compareChatEntries,
    hashTeamName,
    parseChatPayload,
} from './chat-protocol';
import type { ChatEntry } from './chat-protocol';

export interface ChatSenderInfo {
    name: string;
    badge: string;
}

/**
 * The in-memory session log (doc 23): capped, ordered by (ts, peerId, seq),
 * never persisted anywhere. Pure — the ChatService wraps it with Angular
 * signals; the two-peer ordering sim (chat-log.spec) drives it directly.
 *
 * Receive-side policy lives HERE so it is unit-testable end to end:
 * - Team Talk is dropped when the LOCAL player switched it off (doc 23 §7 —
 *   the switch is default ON, so this drops nothing until they touch it)
 * - Team Talk from a muted sender is dropped entirely
 * - Quick Chat from a muted sender keeps only its group glyph
 * - free text is filtered on receive even though senders filter too
 * - duplicate (peerId, seq) deliveries are dropped
 */
export class ChatLog {
    private entries: ChatEntry[] = [];
    private seen = new Set<string>();
    private mutedHashes = new Set<string>();

    /**
     * The local player's Team Talk switch — gates RECEIVING free text too.
     * Default ON (doc 23 §7): a log constructed before settings load must
     * not silently eat the first message of a session.
     */
    teamTalkEnabled = true;

    constructor(
        /** Resolves a Quick Chat phrase id to display text (i18n lookup). */
        private readonly phraseText: (phraseId: string) => string,
        private readonly cap: number = BALANCE.chatLogCap,
    ) {}

    /** Ordered, capped entries (do not mutate). */
    list(): readonly ChatEntry[] {
        return this.entries;
    }

    setMutes(hashes: Iterable<string>): void {
        this.mutedHashes = new Set(hashes);
    }

    isMutedName(name: string): boolean {
        return this.mutedHashes.has(hashTeamName(name));
    }

    /** Our own send — already validated/filtered by the send path. */
    addLocal(
        kind: 'q' | 't',
        body: { phraseId?: string; text?: string },
        sender: ChatSenderInfo,
        ts: number,
        seq: number,
    ): ChatEntry | null {
        if (kind === 'q') {
            const phraseId = body.phraseId ?? '';
            const group = findQuickChatGroup(phraseId);
            if (!group) return null;
            return this.insert({
                peerId: CHAT_SELF,
                name: sender.name,
                badge: sender.badge,
                kind,
                phraseId,
                text: this.phraseText(phraseId),
                glyph: group.glyph,
                ts,
                seq,
            });
        }
        const text = (body.text ?? '').trim();
        if (!text) return null;
        return this.insert({
            peerId: CHAT_SELF,
            name: sender.name,
            badge: sender.badge,
            kind,
            phraseId: '',
            text: filterChatText(text),
            glyph: '',
            ts,
            seq,
        });
    }

    /** An untrusted wire payload from a peer. Returns the entry, or null when dropped. */
    addRemote(raw: unknown, peerId: string, sender: ChatSenderInfo): ChatEntry | null {
        const payload = parseChatPayload(raw);
        if (!payload) return null;
        const dedupeKey = `${peerId}:${payload.seq}`;
        if (this.seen.has(dedupeKey)) return null;
        const muted = this.isMutedName(sender.name);

        if (payload.k === 't') {
            // Both-sides switch: free text we switched off never renders
            if (!this.teamTalkEnabled || muted) return null;
            this.seen.add(dedupeKey);
            return this.insert({
                peerId,
                name: sender.name,
                badge: sender.badge,
                kind: 't',
                phraseId: '',
                text: filterChatText(payload.t.trim()),
                glyph: '',
                ts: payload.ts,
                seq: payload.seq,
            });
        }

        const group = findQuickChatGroup(payload.p);
        if (!group) return null; // unknown phrase id — modified client
        this.seen.add(dedupeKey);
        return this.insert({
            peerId,
            name: sender.name,
            badge: sender.badge,
            kind: 'q',
            phraseId: payload.p,
            // Muted senders keep presence, lose words: glyph-only line
            text: muted ? '' : this.phraseText(payload.p),
            glyph: group.glyph,
            ts: payload.ts,
            seq: payload.seq,
        });
    }

    clear(): void {
        this.entries = [];
        this.seen.clear();
    }

    private insert(entry: ChatEntry): ChatEntry {
        // Insertion sort from the tail — arrivals are nearly ordered already
        let index = this.entries.length;
        while (index > 0 && compareChatEntries(this.entries[index - 1], entry) > 0) {
            index--;
        }
        this.entries = [
            ...this.entries.slice(0, index),
            entry,
            ...this.entries.slice(index),
        ].slice(-this.cap);
        return entry;
    }
}
