import { GUILD_NIGHT_COLLECT_KEY, clearCollect, readCollects, recordCollect } from './guild-night-rules';

/** The keys guild night's rewards are collected under (doc 107 §7). */
describe('guild night collect keys', () => {
    const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

    it('keeps one key for a reward until it is cleared, stored before it is handed out', () => {
        const key = recordCollect(5, 7, 1);
        expect(key).toMatch(UUID);
        expect(readCollects(1)).toEqual([{ rewardId: 5, userId: 7, collectKey: key }]);
        expect(recordCollect(5, 7, 1)).toBe(key);
        const other = recordCollect(6, 7, 1);
        expect(other).not.toBe(key);
        clearCollect(5, 1);
        expect(readCollects(1)).toEqual([{ rewardId: 6, userId: 7, collectKey: other }]);
        clearCollect(6, 1);
        expect(localStorage.getItem(GUILD_NIGHT_COLLECT_KEY)).toBeNull();
    });

    it('has another key in the other save slot', () => {
        const first = recordCollect(5, 7, 1);
        const second = recordCollect(5, 7, 2);
        expect(second).not.toBe(first);
        clearCollect(5, 2);
        expect(recordCollect(5, 7, 1)).toBe(first);
    });

    it('hands out no key it could not store, and reads nothing out of a damaged note', () => {
        const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('QuotaExceededError');
        });
        expect(recordCollect(5, 7, 1)).toBeNull();
        full.mockRestore();
        localStorage.setItem(GUILD_NIGHT_COLLECT_KEY, '{');
        expect(readCollects(1)).toEqual([]);
        localStorage.setItem(GUILD_NIGHT_COLLECT_KEY, JSON.stringify([null, { rewardId: '5' }, { rewardId: 5, userId: 7, collectKey: 'k' }]));
        expect(readCollects(1)).toEqual([{ rewardId: 5, userId: 7, collectKey: 'k' }]);
    });
});
