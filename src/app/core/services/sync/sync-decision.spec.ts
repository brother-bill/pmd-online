import { decideSyncAction } from './sync-decision';

describe('login sync resolution (doc 09 §2)', () => {
    it('pushes when the server has no save yet', () => {
        expect(
            decideSyncAction({ serverSavedAt: null, localUpdatedAt: '2026-07-04', localIsFresh: false }),
        ).toBe('push');
        expect(
            decideSyncAction({ serverSavedAt: null, localUpdatedAt: null, localIsFresh: true }),
        ).toBe('push');
    });

    it('asks, never restores silently, over a save with play in it and no date (Discord, owner 2026-12-09)', () => {
        expect(
            decideSyncAction({ serverSavedAt: '2026-12-09T10:00:00.000Z', localUpdatedAt: null, localIsFresh: false }),
        ).toBe('offer-restore');
    });

    it('restores silently onto a fresh install (returning user, new device)', () => {
        expect(
            decideSyncAction({
                serverSavedAt: '2026-07-01T00:00:00.000Z',
                localUpdatedAt: '2026-07-04T00:00:00.000Z',
                localIsFresh: true,
            }),
        ).toBe('restore-silent');
    });

    it('never pushes over a save this device did not last sync, however new its own looks (user 2321)', () => {
        // Device A last synced S1, device B pushed S2, and A was played on
        // before its reconcile.
        expect(
            decideSyncAction({
                serverSavedAt: '2026-12-18T01:06:00.000Z',
                localUpdatedAt: '2026-12-21T22:54:13.000Z',
                localIsFresh: false,
                lastSyncedSavedAt: '2026-12-10T00:00:00.000Z',
            }),
        ).toBe('offer-restore');
    });

    it('asks a device that never synced when both saves have real progress, whatever the clocks say', () => {
        const input = {
            serverSavedAt: '2026-12-18T01:06:00.000Z',
            localUpdatedAt: '2026-12-21T22:56:22.000Z',
            localIsFresh: false,
            lastSyncedSavedAt: null,
        };
        expect(decideSyncAction({ ...input, bothHaveProgress: true })).toBe('offer-restore');
        expect(decideSyncAction({ ...input, bothHaveProgress: false })).toBe('push');
    });

    it('never synced, and not two games: pushes when local is as new or newer (client-authoritative)', () => {
        expect(
            decideSyncAction({
                serverSavedAt: '2026-07-01T00:00:00.000Z',
                localUpdatedAt: '2026-07-04T00:00:00.000Z',
                localIsFresh: false,
            }),
        ).toBe('push');
        expect(
            decideSyncAction({
                serverSavedAt: '2026-07-04T00:00:00.000Z',
                localUpdatedAt: '2026-07-04T00:00:00.000Z',
                localIsFresh: false,
            }),
        ).toBe('push');
    });

    it('offers the fork choice when the server save is newer', () => {
        expect(
            decideSyncAction({
                serverSavedAt: '2026-07-04T12:00:00.000Z',
                localUpdatedAt: '2026-07-04T00:00:00.000Z',
                localIsFresh: false,
            }),
        ).toBe('offer-restore');
    });

    /**
     * The repeating-prompt bug (owner 2026-09-22) in one assertion. A cloud
     * save is ALWAYS stamped later than the local profile it was built from —
     * `savedAt` moves at push time, `updatedAt` only when a profile field
     * changes — so on the clocks alone this is forever `offer-restore`, which
     * is what the player saw on every single refresh.
     */
    it('recognises the snapshot this device already accepted', () => {
        const accepted = '2026-07-04T12:00:00.000Z';
        expect(
            decideSyncAction({
                serverSavedAt: accepted,
                localUpdatedAt: '2026-07-04T00:00:00.000Z',
                localIsFresh: false,
                lastSyncedSavedAt: accepted,
            }),
        ).toBe('in-sync');
    });

    it('still offers when the server has moved on past the accepted snapshot', () => {
        expect(
            decideSyncAction({
                serverSavedAt: '2026-07-05T09:00:00.000Z',
                localUpdatedAt: '2026-07-04T00:00:00.000Z',
                localIsFresh: false,
                // Another device pushed after this one accepted: a genuine
                // fork, and the one question worth asking.
                lastSyncedSavedAt: '2026-07-04T12:00:00.000Z',
            }),
        ).toBe('offer-restore');
    });

    it('falls back to the clocks on a device that has never synced', () => {
        expect(
            decideSyncAction({
                serverSavedAt: '2026-07-04T12:00:00.000Z',
                localUpdatedAt: '2026-07-04T00:00:00.000Z',
                localIsFresh: false,
                lastSyncedSavedAt: null,
            }),
        ).toBe('offer-restore');
    });

    it('does not let a stale stamp outvote a fresh install', () => {
        // Storage kept the stamp, the database did not keep the save (a
        // cleared profile, a new browser profile). There is nothing here to
        // protect, so the cloud save lands without a question.
        expect(
            decideSyncAction({
                serverSavedAt: '2026-07-04T12:00:00.000Z',
                localUpdatedAt: '2026-07-01T00:00:00.000Z',
                localIsFresh: true,
                lastSyncedSavedAt: '2026-07-04T12:00:00.000Z',
            }),
        ).toBe('restore-silent');
    });
});
