import { describe, expect, it } from 'vitest';

import { withMemberIds, withRunMemberIds } from './member-ids';
import { RosterIdentityService } from './roster-identity.service';

/** A promise and its resolver, for an operation held open. */
function held(): { over: Promise<void>; end: () => void } {
    let end: () => void = () => undefined;
    const over = new Promise<void>(resolve => { end = resolve; });
    return { over, end };
}
const settle = () => new Promise<void>(resolve => { setTimeout(resolve); });

describe('RosterIdentityService: a re-key and the roster\'s other readers and writers', () => {
    it('waits for what is under way, and holds back what comes later', async () => {
        const identity = new RosterIdentityService();
        const log: string[] = [];
        const write = held();
        const change = held();
        const before = identity.use(async () => { await write.over; log.push('before'); });
        const rekey = identity.rekey(async () => { log.push('re-key'); await change.over; log.push('re-keyed'); });
        const after = identity.use(async () => { log.push('after'); });
        await settle();
        expect(log).toEqual([]);
        write.end();
        await settle();
        expect(log).toEqual(['before', 're-key']);
        change.end();
        await Promise.all([before, rekey, after]);
        expect(log).toEqual(['before', 're-key', 're-keyed', 'after']);
    });

    it('takes two re-keys one after the other, and a failed one holds nobody up', async () => {
        const identity = new RosterIdentityService();
        const log: string[] = [];
        const first = identity.rekey(async () => { await settle(); log.push('first'); throw new Error('no'); });
        const second = identity.rekey(async () => { log.push('second'); });
        const after = identity.use(async () => { log.push('after'); });
        await expect(first).rejects.toThrow('no');
        await Promise.all([second, after]);
        expect(log).toEqual(['first', 'second', 'after']);
    });

    it('a failed write does not hold a re-key up', async () => {
        const identity = new RosterIdentityService();
        const write = identity.use(async () => { await settle(); throw new Error('disk full'); });
        const rekey = identity.rekey(async () => 'done');
        await expect(write).rejects.toThrow('disk full');
        expect(await rekey).toBe('done');
    });

    it('answers an old id with the present one, until another save comes in', () => {
        const identity = new RosterIdentityService();
        identity.publishRename({ from: 'local', to: 'granted' });
        identity.publishRename({ from: 'granted', to: 'server' });
        expect(['local', 'granted', 'server', 'other'].map(id => identity.currentId(id))).toEqual(['server', 'server', 'server', 'other']);
        identity.forgetRenames();
        expect(identity.currentId('local')).toBe('local');
    });
});

describe('the members of a saved run', () => {
    const idOf = (id: string) => (id === 'a' ? 'server-a' : id);

    it('go by their present ids, everything else as it was', () => {
        const row = { party: [{ rosterId: 'a', hp: 3, maxHp: 9, pp: [] }, { rosterId: 'b', hp: 1, maxHp: 2, pp: [] }], updatedAt: 'then' };
        expect(withRunMemberIds(row, idOf)).toEqual({
            party: [{ rosterId: 'server-a', hp: 3, maxHp: 9, pp: [] }, { rosterId: 'b', hp: 1, maxHp: 2, pp: [] }], updatedAt: 'then',
        });
    });

    it('and so do the members of a tutorial skip still to be settled', () => {
        const tutorialSkipSettlement = {
            id: 'skip', money: 7, goods: [],
            members: [{ id: 'a', level: 6, xp: 250, moves: ['tackle'] }, { id: 'b', level: 5, xp: 125, moves: [] }],
        };
        expect(withRunMemberIds({ tutorialSkipSettlement }, idOf)).toEqual({ tutorialSkipSettlement: {
            ...tutorialSkipSettlement, members: [{ ...tutorialSkipSettlement.members[0], id: 'server-a' }, tutorialSkipSettlement.members[1]],
        } });
        const settled = { tutorialSkipSettlement: { ...tutorialSkipSettlement, members: tutorialSkipSettlement.members.slice(1) } };
        expect(withRunMemberIds(settled, idOf)).toBe(settled);
    });

    it('are the same row when none of them moved', () => {
        const row = { party: [{ rosterId: 'b', hp: 1, maxHp: 2, pp: [] }] };
        expect(withRunMemberIds(row, idOf)).toBe(row);
        expect(withMemberIds(row.party, idOf)).toBe(row.party);
    });
});
