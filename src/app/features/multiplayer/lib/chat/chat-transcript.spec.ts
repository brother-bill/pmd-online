import { BALANCE } from '../../../../shared/config/balance.config';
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
        const first = { key: 'dungeon.log.combat.critical', turn: 1 };
        const second = { key: 'dungeon.log.combat.failed', turn: 2 };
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
        const message = { key: 'dungeon.log.floor.reinforcement', turn: 1 };
        log.update([chat(1)], [message]);
        expect(log.update([chat(1)], [])).toEqual([expect.objectContaining({ kind: 'chat' })]);
        expect(log.update([], [message])).toEqual([expect.objectContaining({ kind: 'dungeon' })]);
        expect(log.update([], [])).toEqual([]);
    });

    it('counts a foe’s repeated ticks on one row, which keeps its place and identity', () => {
        const log = new ChatTranscript();
        const tick = (turn: number) => ({ key: 'dungeon.log.status.burn.hurt', params: { name: 'Zubat', amount: 3 }, tickOf: '1/enemy-0', turn });
        const ticks = Array.from({ length: BALANCE.chatLogCap + 5 }, (_, turn) => tick(turn));
        const critical = { key: 'dungeon.log.combat.critical', turn: 0 };
        const [, row] = log.update([], [critical, ticks[0]]);
        expect(row).toMatchObject({ kind: 'dungeon', times: 1 });
        const lines = log.update([chat(1)], [critical, ...ticks]);
        // What came before a flood of ticks is still there to read
        expect(lines.map(line => line.kind)).toEqual(['dungeon', 'dungeon', 'chat']);
        expect(lines[0]).toMatchObject({ message: critical, times: 1 });
        expect(lines[1]).toEqual({ ...row, times: ticks.length });
    });

    it('bounds history without replaying evicted entries on the next update', () => {
        const log = new ChatTranscript();
        const messages = Array.from({ length: BALANCE.chatLogCap + 1 }, (_, turn) => ({
            key: 'dungeon.log.combat.critical',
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

    it('shows one kind alone, and a flood of the other pushes none of it out', () => {
        const log = new ChatTranscript();
        const combat = Array.from({ length: BALANCE.chatLogCap + 50 }, (_, turn) => ({ key: 'dungeon.log.combat.critical', turn }));
        log.update([chat(1)], []);
        expect(log.update([chat(1)], combat, 'all').some(line => line.kind === 'chat'), 'the cap is everything\'s on All').toBe(false);
        expect(log.update([chat(1)], combat, 'chat')).toEqual([expect.objectContaining({ kind: 'chat' })]);
        const dungeon = log.update([chat(1)], combat, 'dungeon');
        expect(dungeon).toHaveLength(BALANCE.chatLogCap);
        expect(dungeon.every(line => line.kind === 'dungeon')).toBe(true);
    });
});
