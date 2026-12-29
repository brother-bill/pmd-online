import { BALANCE } from '../../../../shared/config/balance.config';
import { foldTicks } from '../../../../shared/lib/log-line/fold-ticks';
import type { ChatLogFilter } from '../../../../core/services/ui-settings/ui-settings.service';
import type { TurnMessage } from '../../../../shared/types/turn-message';
import type { ChatEntry } from './chat-protocol';

export type TranscriptLine = { id: number } & (
    | { kind: 'chat'; entry: ChatEntry }
    | { kind: 'dungeon'; message: TurnMessage; times: number }
);

const chatId = (entry: ChatEntry): string => `${entry.peerId}:${entry.seq}:${entry.ts}`;

/** Local arrival order, without adding UI timestamps to deterministic combat state. */
export class ChatTranscript {
    private lines: TranscriptLine[] = [];
    private seenMessages = new Set<TurnMessage>();
    private seenChats = new Set<string>();
    private nextId = 0;

    update(chats: readonly ChatEntry[], messages: readonly TurnMessage[], shows: ChatLogFilter = 'all'): TranscriptLine[] {
        const currentChats = new Map(chats.map(entry => [chatId(entry), entry]));
        // A foe's repeated damage ticks are one row with a count (doc 69 §5.3),
        // so they take one of the capped lines.
        const rows = foldTicks(messages);
        const currentMessages = new Map(rows.map(row => [row.message, row.times]));
        // Respect floor/session resets and chat mute/settings changes immediately.
        this.lines = this.lines.flatMap<TranscriptLine>(line => {
            if (line.kind === 'dungeon') {
                const times = currentMessages.get(line.message);
                if (times === undefined) return [];
                return [times === line.times ? line : { ...line, times }];
            }
            const entry = currentChats.get(chatId(line.entry));
            return entry ? [{ ...line, entry }] : [];
        });
        for (const { message, times } of rows) {
            if (!this.seenMessages.has(message)) {
                this.lines.push({ id: this.nextId++, kind: 'dungeon', message, times });
            }
        }
        for (const entry of chats) {
            if (!this.seenChats.has(chatId(entry))) {
                this.lines.push({ id: this.nextId++, kind: 'chat', entry });
            }
        }
        this.seenMessages = new Set(currentMessages.keys());
        this.seenChats = new Set(currentChats.keys());
        // The cap is on what is shown, so a flood of combat lines never pushes
        // a chat line out of the log that shows chat alone.
        const shown = shows === 'all' ? this.lines : this.lines.filter(line => line.kind === shows);
        return shown.slice(-BALANCE.chatLogCap);
    }
}
