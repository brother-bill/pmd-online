import { BALANCE } from '../../config/balance.config';
import type { ChatEntry } from './chat-protocol';
import { ChatTranscript } from './chat-transcript';

const chat = (seq: number, text = 'Hello'): ChatEntry => ({
    peerId: 'peer',
    name: 'Team',
    badge: '',
    rankTier: 0,
    kind: 't',
    phraseId: '',
    text,
    glyph: '',
    ts: seq,
    seq,
});

describe('shared chat/combat transcript', () => {
    it('keeps local arrival order and stable identities as chat display text changes', () => {
        const log = new ChatTranscript();
        const first = { text: 'First attack', turn: 1 };
        const second = { text: 'Second attack', turn: 2 };
        log.update([], [first]);
        log.update([chat(1)], [first]);
        const lines = log.update([chat(1)], [first, second]);
        expect(lines.map(line => line.kind)).toEqual(['dungeon', 'chat', 'dungeon']);
        const changed = log.update([chat(1, 'Filtered')], [first, second]);
        expect(changed.map(line => line.id)).toEqual(lines.map(line => line.id));
        expect(changed[1]).toMatchObject({ kind: 'chat', entry: { text: 'Filtered' } });
    });

    it('clears only the source that reset, including messages hidden by chat settings', () => {
        const log = new ChatTranscript();
        const message = { text: 'Old floor', turn: 1 };
        log.update([chat(1)], [message]);
        expect(log.update([chat(1)], [])).toEqual([expect.objectContaining({ kind: 'chat' })]);
        expect(log.update([], [message])).toEqual([expect.objectContaining({ kind: 'dungeon' })]);
        expect(log.update([], [])).toEqual([]);
    });

    it('bounds history without replaying evicted entries on the next update', () => {
        const log = new ChatTranscript();
        const messages = Array.from({ length: BALANCE.chatLogCap + 1 }, (_, turn) => ({
            text: `Turn ${turn}`,
            turn,
        }));
        const lines = log.update([], messages);
        expect(lines).toHaveLength(BALANCE.chatLogCap);
        expect(log.update([], messages)).toEqual(lines);
        const next = log.update([chat(1)], messages);
        expect(next).toHaveLength(BALANCE.chatLogCap);
        expect(next.at(-1)).toMatchObject({ kind: 'chat' });
        expect(log.update([chat(1)], messages)).toEqual(next);
    });
});
