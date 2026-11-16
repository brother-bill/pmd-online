import { BALANCE } from '../../../../shared/config/balance.config';
import type { TurnMessage } from '../../../../shared/lib/dungeon/turn-system/entity-types';
import type { ChatEntry } from './chat-protocol';

export type TranscriptLine = { id: number } & (
    | { kind: 'chat'; entry: ChatEntry }
    | { kind: 'dungeon'; message: TurnMessage }
);

const chatId = (entry: ChatEntry): string => `${entry.peerId}:${entry.seq}:${entry.ts}`;

/** Local arrival order, without adding UI timestamps to deterministic combat state. */
export class ChatTranscript {
    private lines: TranscriptLine[] = [];
    private seenMessages = new Set<TurnMessage>();
    private seenChats = new Set<string>();
    private nextId = 0;

    update(chats: readonly ChatEntry[], messages: readonly TurnMessage[]): TranscriptLine[] {
        const currentChats = new Map(chats.map(entry => [chatId(entry), entry]));
        const currentMessages = new Set(messages);
        // Respect floor/session resets and chat mute/settings changes immediately.
        this.lines = this.lines.flatMap<TranscriptLine>(line => {
            if (line.kind === 'dungeon') return currentMessages.has(line.message) ? [line] : [];
            const entry = currentChats.get(chatId(line.entry));
            return entry ? [{ ...line, entry }] : [];
        });
        for (const message of messages) {
            if (!this.seenMessages.has(message)) {
                this.lines.push({ id: this.nextId++, kind: 'dungeon', message });
            }
        }
        for (const entry of chats) {
            if (!this.seenChats.has(chatId(entry))) {
                this.lines.push({ id: this.nextId++, kind: 'chat', entry });
            }
        }
        this.seenMessages = currentMessages;
        this.seenChats = new Set(currentChats.keys());
        this.lines = this.lines.slice(-BALANCE.chatLogCap);
        return this.lines;
    }
}
