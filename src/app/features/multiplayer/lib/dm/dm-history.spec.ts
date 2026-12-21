import { BALANCE } from '../../../../shared/config/balance.config';
import { DmHistory, dmHistoryKey, type DmHistoryStorage, type DmLine } from './dm-history';

/** A `Storage` over a map, which can be told to refuse writes (a full quota). */
function memoryStorage() {
    const map = new Map<string, string>();
    let full = false;
    const storage: DmHistoryStorage = {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => {
            if (full) throw new DOMException('quota', 'QuotaExceededError');
            map.set(key, value);
        },
        removeItem: key => void map.delete(key),
    };
    return { storage, map, fill: () => void (full = true) };
}

const LIMITS = { linesPerFriend: 3, maxConversations: 2 };

const line = (at: number, extra: Partial<DmLine> = {}): DmLine => ({
    at, dir: 'in', k: 't', p: '', t: `line ${at}`, delivered: true, ...extra,
});

describe('DmHistory (doc 84 §4.4)', () => {
    it('keys each account apart, under pmd.dm.<userId>', () => {
        const { storage, map } = memoryStorage();
        new DmHistory(storage, 7, LIMITS).append(2, line(1));
        expect([...map.keys()]).toEqual([dmHistoryKey(7)]);
        expect(dmHistoryKey(7)).toBe('pmd.dm.7');
        // Another account on the same browser reads none of it.
        expect(new DmHistory(storage, 8, LIMITS).conversation(2)).toEqual([]);
        expect(new DmHistory(storage, 7, LIMITS).conversation(2)).toEqual([line(1)]);
    });

    it('keeps a conversation oldest first, both directions, Quick Chat as its phrase id', () => {
        const { storage } = memoryStorage();
        const history = new DmHistory(storage, 7, LIMITS);
        history.append(2, line(1));
        history.append(2, line(2, { dir: 'out', k: 'q', p: 'greet.hello', t: '' }));
        expect(history.conversation(2)).toEqual([line(1), line(2, { dir: 'out', k: 'q', p: 'greet.hello', t: '' })]);
        expect(history.conversation(3)).toEqual([]);
    });

    it('drops a conversation’s oldest lines past linesPerFriend', () => {
        const { storage } = memoryStorage();
        const history = new DmHistory(storage, 7, LIMITS);
        for (let at = 1; at <= 5; at++) history.append(2, line(at));
        expect(history.conversation(2).map(l => l.at)).toEqual([3, 4, 5]);
    });

    it('drops the least recently active conversation whole past maxConversations, never the one written', () => {
        const { storage } = memoryStorage();
        const history = new DmHistory(storage, 7, LIMITS);
        history.append(2, line(10));
        history.append(3, line(20));
        history.append(2, line(30));
        // 3 is now the least recently active of the two.
        history.append(4, line(5));
        expect(history.friends()).toEqual([2, 4]);
        expect(history.conversation(3)).toEqual([]);
        // A line timed before the rest still keeps its own conversation.
        history.append(5, line(1));
        expect(history.friends()).toEqual([2, 5]);
    });

    it('marks the latest outgoing line not delivered, once, and nothing else', () => {
        const { storage } = memoryStorage();
        const history = new DmHistory(storage, 7, LIMITS);
        expect(history.markUndelivered(2)).toBe(false);
        history.append(2, line(1, { dir: 'out' }));
        history.append(2, line(2, { dir: 'out' }));
        history.append(2, line(3));
        expect(history.markUndelivered(2)).toBe(true);
        expect(history.conversation(2).map(l => l.delivered)).toEqual([true, false, true]);
        // A second dmRe for the same line finds nothing left to mark.
        expect(history.markUndelivered(2)).toBe(false);
        expect(history.conversation(2).map(l => l.delivered)).toEqual([true, false, true]);
    });

    it('clears one conversation, every conversation, and keeps only friends', () => {
        const { storage, map } = memoryStorage();
        const history = new DmHistory(storage, 7, { linesPerFriend: 3, maxConversations: 5 });
        for (const friend of [2, 3, 4]) history.append(friend, line(friend));
        history.clearConversation(3);
        expect(history.friends()).toEqual([4, 2]);
        expect(history.retain(new Set([4, 9]))).toEqual([2]);
        expect(history.friends()).toEqual([4]);
        expect(history.retain(new Set([4]))).toEqual([]);
        history.clearAll();
        expect(history.friends()).toEqual([]);
        expect(map.size).toBe(0);
    });

    it('reads unreadable JSON, another version or a wrong shape as empty, and never throws', () => {
        const { storage, map } = memoryStorage();
        const history = new DmHistory(storage, 7, LIMITS);
        for (const raw of ['{not json', '[]', 'null', '{"v":2,"conversations":[]}', '{"v":1,"conversations":{}}']) {
            map.set(dmHistoryKey(7), raw);
            expect(history.conversation(2)).toEqual([]);
            expect(history.friends()).toEqual([]);
        }
        // Writing over an unreadable document starts a fresh one.
        map.set(dmHistoryKey(7), '{not json');
        history.append(2, line(1));
        expect(history.conversation(2)).toEqual([line(1)]);
    });

    it('leaves out a line or a conversation this build cannot read, and keeps the rest', () => {
        const { storage, map } = memoryStorage();
        map.set(dmHistoryKey(7), JSON.stringify({
            v: 1,
            conversations: [
                { friend: 2, lastAt: 3, lines: [line(1), { ...line(2), dir: 'sideways' }, { ...line(3), k: 'e' }] },
                { friend: -1, lastAt: 1, lines: [line(1)] },
                { friend: 4, lastAt: 1, lines: [{ at: 'soon' }] },
                { friend: 2, lastAt: 9, lines: [line(9)] },
            ],
        }));
        const history = new DmHistory(storage, 7, LIMITS);
        expect(history.friends()).toEqual([2]);
        expect(history.conversation(2)).toEqual([line(1)]);
    });

    it('costs a refused write and nothing more, and works with no storage at all', () => {
        const { storage, fill } = memoryStorage();
        const history = new DmHistory(storage, 7, LIMITS);
        history.append(2, line(1));
        fill();
        expect(() => history.append(2, line(2))).not.toThrow();
        expect(history.conversation(2)).toEqual([line(1)]);

        const none = new DmHistory(null, 7, LIMITS);
        expect(none.append(2, line(1))).toEqual([line(1)]);
        expect(none.conversation(2)).toEqual([]);
        expect(() => none.clearAll()).not.toThrow();

        const throwing: DmHistoryStorage = {
            getItem: () => { throw new Error('blocked'); },
            setItem: () => { throw new Error('blocked'); },
            removeItem: () => { throw new Error('blocked'); },
        };
        const blocked = new DmHistory(throwing, 7, LIMITS);
        expect(blocked.conversation(2)).toEqual([]);
        expect(() => blocked.append(2, line(1))).not.toThrow();
        expect(() => blocked.clearAll()).not.toThrow();
    });

    it('takes its shipped bounds from BALANCE.friendMessages: 100 lines, 30 conversations', () => {
        expect(BALANCE.friendMessages.historyLinesPerFriend).toBe(100);
        expect(BALANCE.friendMessages.historyMaxConversations).toBe(30);
    });
});
