import { BALANCE } from '../../../../shared/config/balance.config';
import { getEmoteDef } from '../../../../shared/config/emotes/emote-registry';
import { findQuickChatGroup } from '../../config/quick-chat.config';
import { filterChatText } from '../../../../shared/lib/chat-filter/chat-filter';
import {
    CHAT_SELF,
    compareChatEntries,
    hashTeamName,
    parseChatPayload,
} from './chat-protocol';
import type { ChatEntry, ChatKind } from './chat-protocol';

export interface ChatSenderInfo {
    name: string;
    /** Rank badge glyph — kept for peers whose build predates `rankTier`. */
    badge: string;
    /** Rank tier 1..10, or 0 when the sender's presence carried no tier. */
    rankTier: number;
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
 * - an emote from a muted sender is dropped ENTIRELY, unlike Quick Chat:
 *   the glyph-only compromise exists so a muted teammate can still say
 *   "Stairs here", and an emote has nothing of that kind to say (§11.3)
 * - an emote is never a LINE (owner 2026-12-03: "emotes from the emote
 *   wheel don't need to show up in chat"): its entry is built, checked and
 *   de-duplicated here like any other, and handed back for the bubble and
 *   the screen-reader announcement, but never put in the log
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
        /**
         * Resolves an emote's `story.emote.*` key to its name. Defaults to
         * the key itself so a log built without one still produces a line
         * rather than an empty string — the log is the accessible channel
         * (doc 23 §11.5), and a blank there is worse than a raw key.
         */
        private readonly emoteName: (nameKey: string) => string = key => key,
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

    /**
     * Our own send — already validated/filtered by the send path. An emote's
     * entry comes back without being logged (see the class comment).
     */
    addLocal(
        kind: ChatKind,
        body: { phraseId?: string; text?: string },
        sender: ChatSenderInfo,
        ts: number,
        seq: number,
    ): ChatEntry | null {
        if (kind === 'e') return this.emoteEntry(CHAT_SELF, body.phraseId ?? '', sender, ts, seq);
        if (kind === 'q') {
            const phraseId = body.phraseId ?? '';
            const group = findQuickChatGroup(phraseId);
            if (!group) return null;
            return this.insert({
                peerId: CHAT_SELF,
                name: sender.name,
                badge: sender.badge,
                rankTier: sender.rankTier,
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
            rankTier: sender.rankTier,
            kind,
            phraseId: '',
            text: filterChatText(text),
            glyph: '',
            ts,
            seq,
        });
    }

    /**
     * An untrusted wire payload from a peer. Returns the entry, or null when
     * dropped. An emote's entry is returned without being logged, but its
     * (peerId, seq) is still recorded, so the world room's copy of a
     * party-mate's emote is not performed twice.
     */
    addRemote(raw: unknown, peerId: string, sender: ChatSenderInfo): ChatEntry | null {
        const payload = parseChatPayload(raw);
        if (!payload) return null;
        const dedupeKey = `${peerId}:${payload.seq}`;
        if (this.seen.has(dedupeKey)) return null;
        const muted = this.isMutedName(sender.name);

        if (payload.k === 'e') {
            // No glyph-only compromise here: Quick Chat keeps its glyph so a
            // muted teammate can still point at the stairs, and an emote has
            // nothing of that kind to say (doc 23 §11.3).
            if (muted) return null;
            const entry = this.emoteEntry(peerId, payload.p, sender, payload.ts, payload.seq);
            if (!entry) return null; // unknown emote id — modified client
            this.seen.add(dedupeKey);
            return entry;
        }

        if (payload.k === 't') {
            // Both-sides switch: free text we switched off never renders
            if (!this.teamTalkEnabled || muted) return null;
            this.seen.add(dedupeKey);
            return this.insert({
                peerId,
                name: sender.name,
                badge: sender.badge,
                rankTier: sender.rankTier,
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
            rankTier: sender.rankTier,
            kind: 'q',
            phraseId: payload.p,
            // Muted senders keep presence, lose words: glyph-only line
            text: muted ? '' : this.phraseText(payload.p),
            glyph: group.glyph,
            ts: payload.ts,
            seq: payload.seq,
        });
    }

    /** Forget every line, or every one `keep` does not ask for, and what was seen. */
    clear(keep: (entry: ChatEntry) => boolean = () => false): void {
        this.entries = this.entries.filter(keep);
        this.seen = new Set(this.entries.map(entry => `${entry.peerId}:${entry.seq}`));
    }

    /**
     * The latest line we sent `friend` did not reach them (the relay's
     * `dmRe`, which names the friend and not the line). False with none.
     */
    markUndelivered(friend: number): boolean {
        for (let i = this.entries.length - 1; i >= 0; i--) {
            const { peerId, direct } = this.entries[i];
            if (peerId !== CHAT_SELF || direct?.friend !== friend) continue;
            if (direct.undelivered) return false;
            direct.undelivered = true;
            return true;
        }
        return false;
    }

    /**
     * The latest line we said to the Guild reached nobody (the relay's
     * `guildRe`, which names no line). False with none.
     */
    markUnheard(): boolean {
        const line = this.entries.filter(({ peerId, guild }) => peerId === CHAT_SELF && guild).at(-1)?.guild;
        if (!line || line.unheard) return false;
        line.unheard = true;
        return true;
    }

    /** The line a sender logged under `seq`, if it is still in the log. */
    find(peerId: string, seq: number): ChatEntry | undefined {
        return this.entries.find(entry => entry.peerId === peerId && entry.seq === seq);
    }

    /**
     * Drop every line `keep` refuses, leaving the rest in order. The
     * (peerId, seq) record of a dropped line stays, so a late second copy of
     * it cannot come back.
     */
    retain(keep: (entry: ChatEntry) => boolean): void {
        this.entries = this.entries.filter(keep);
    }

    /**
     * One emote entry, for either side of the wire (doc 23 §11). Never
     * logged: the emote on the body is the message.
     *
     * `text` is the emote's NAME, not its glyph: "Team Rascal: Dance" is
     * what a player who cannot see a sprite animation hears instead
     * (`chatLineSpeech`, announced by the scene that performs it). Null for
     * an id this build does not know, which is the receive-side drop.
     */
    private emoteEntry(
        peerId: string,
        emoteId: string,
        sender: ChatSenderInfo,
        ts: number,
        seq: number,
    ): ChatEntry | null {
        const def = getEmoteDef(emoteId);
        if (!def) return null;
        return {
            peerId,
            name: sender.name,
            badge: sender.badge,
            rankTier: sender.rankTier,
            kind: 'e',
            phraseId: emoteId,
            text: this.emoteName(def.nameKey),
            glyph: def.glyph,
            ts,
            seq,
        };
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
