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

    it('restores silently onto a fresh install (returning user, new device)', () => {
        expect(
            decideSyncAction({
                serverSavedAt: '2026-07-01T00:00:00.000Z',
                localUpdatedAt: '2026-07-04T00:00:00.000Z',
                localIsFresh: true,
            }),
        ).toBe('restore-silent');
    });

    it('pushes when local is as new or newer (client-authoritative)', () => {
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
});
