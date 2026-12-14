import {
    LAST_SYNCED_KEY,
    acceptedRunKeys,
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
    });

    it('names the parked runs the server was told about, and never refuses a stamp for them (job 9023)', () => {
        writeLastSynced({ savedAt: '2026-12-09T13:40:00.000Z', contentHash: 'abc', suspendedRuns: ['sky-tower@2026-12-09T13:40:00.000Z'], userId: 7 });
        expect(acceptedRunKeys(readLastSynced())).toEqual(new Set(['sky-tower@2026-12-09T13:40:00.000Z']));
        localStorage.setItem(LAST_SYNCED_KEY, JSON.stringify({ savedAt: '2026-12-09', suspendedRuns: [3, 'pit@x'] }));
        expect(readLastSynced()?.suspendedRuns).toEqual(['pit@x']);
        localStorage.setItem(LAST_SYNCED_KEY, JSON.stringify({ savedAt: '2026-12-09', suspendedRuns: 'sky-tower' }));
        expect(readLastSynced()).toEqual({ savedAt: '2026-12-09', contentHash: null, userId: null });
        expect(acceptedRunKeys(null)).toEqual(new Set());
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
