import {
    LAST_SYNCED_KEY,
    clearLastSynced,
    readLastSynced,
    stampForUser,
    writeLastSynced,
} from './last-synced';

describe('the last-synced stamp (doc 09 §2)', () => {
    it('round-trips through storage', () => {
        writeLastSynced({ savedAt: '2026-09-22T08:00:00.000Z', contentHash: 'abc', userId: 7 });
        expect(readLastSynced()).toEqual({
            savedAt: '2026-09-22T08:00:00.000Z',
            contentHash: 'abc',
            userId: 7,
        });
        clearLastSynced();
        expect(readLastSynced()).toBeNull();
    });

    it('reads a damaged or half-written value as "never synced"', () => {
        // Which is the behaviour this mechanism improves on, not a new
        // failure: the timestamp comparison then decides, as it always did.
        localStorage.setItem(LAST_SYNCED_KEY, '{not json');
        expect(readLastSynced()).toBeNull();
        localStorage.setItem(LAST_SYNCED_KEY, JSON.stringify({ contentHash: 'abc' }));
        expect(readLastSynced()).toBeNull();
    });

    it('tolerates a stamp written before there was a hash to write', () => {
        localStorage.setItem(LAST_SYNCED_KEY, JSON.stringify({ savedAt: '2026-09-22' }));
        expect(readLastSynced()).toEqual({
            savedAt: '2026-09-22',
            contentHash: null,
            userId: null,
        });
    });

    it('ignores a stamp that belongs to a different account', () => {
        const stamp = { savedAt: '2026-09-22T08:00:00.000Z', contentHash: 'abc', userId: 7 };
        expect(stampForUser(stamp, 7)).toBe(stamp);
        expect(stampForUser(stamp, 9)).toBeNull();
    });

    it('keeps the stamp when either side is unknown', () => {
        // `/auth/current-user` unreachable leaves the session standing and
        // the profile unknown. Refusing the stamp there would bring the
        // every-refresh prompt straight back for an offline player.
        const stamp = { savedAt: '2026-09-22T08:00:00.000Z', contentHash: 'abc', userId: 7 };
        expect(stampForUser(stamp, null)).toBe(stamp);
        expect(stampForUser({ ...stamp, userId: null }, 9)).not.toBeNull();
        expect(stampForUser(null, 7)).toBeNull();
    });
});
