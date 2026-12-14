import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { blobPlaytime, sameSaveContent, sameSaveIgnoringPlaytime, saveContentHash, saveContentJson } from './save-content';

function blob(overrides: Partial<PmdSaveBlob> = {}): PmdSaveBlob {
    return {
        profile: {
            id: 'profile',
            teamName: 'Team Content',
            money: 900,
            rankPoints: 40,
            storyFlags: {},
            updatedAt: '2026-09-20T10:00:00.000Z',
        },
        roster: [],
        bag: [],
        storage: [],
        progress: {
            id: 'main',
            highestUnlockedIndex: 4,
            clearedIds: ['tiny-woods'],
            updatedAt: '2026-09-20T10:00:00.000Z',
        },
        missions: [],
        savedAt: '2026-09-20T10:00:00.000Z',
        schemaVersion: SAVE_SCHEMA_VERSION,
        ...overrides,
    } as PmdSaveBlob;
}

describe('save content comparison (doc 09 §2)', () => {
    it('ignores when the snapshot was built', () => {
        // The whole point: two snapshots of ONE save never share a `savedAt`,
        // so comparing blobs whole can only ever say "different".
        expect(sameSaveContent(blob(), blob({ savedAt: '2026-09-22T08:00:00.000Z' }))).toBe(true);
        expect(saveContentJson(blob())).not.toContain('savedAt');
    });

    it('ignores the lineage stamp, which every PUT answers anew (parent #5690)', () => {
        const stamped = blob({
            verifiedBase: {
                v: 1,
                origin: 'cloud-save',
                accountId: 1,
                slot: 1,
                revision: 3,
                savedAt: '2026-09-20T10:00:00.000Z',
                blobHash: 'a'.repeat(64),
                stampedAt: '2026-09-20T10:00:00.000Z',
                figures: { storyBeats: 0, clearedDungeons: 1, rosterSize: 0, money: 900, bankMoney: 0, rankPoints: 40, totalXp: 0, shinyCount: 0, highestUnlockedIndex: 4 },
                keyId: '2026-12',
                signature: 'c2lnbmF0dXJl',
            },
        });
        expect(sameSaveContent(blob(), stamped)).toBe(true);
        expect(saveContentHash(stamped)).toBe(saveContentHash(blob()));
        expect(saveContentJson(stamped)).not.toContain('verifiedBase');
    });

    it('sees a save that has actually moved', () => {
        const played = blob({
            profile: { ...blob().profile, money: 901 },
            savedAt: '2026-09-22T08:00:00.000Z',
        });
        expect(sameSaveContent(blob(), played)).toBe(false);
    });

    it('does not care what order the keys were written in', () => {
        // Canonical JSON sorts them — a blob rebuilt from RxDB and one parsed
        // off the wire agree on content and disagree on insertion order.
        const { profile, ...rest } = blob();
        const reordered = JSON.parse(JSON.stringify({ ...rest, profile })) as PmdSaveBlob;
        expect(sameSaveContent(blob(), reordered)).toBe(true);
    });

    it('no parked runs is one save whether sent as [] or left out by an older client (job 9023)', () => {
        expect(sameSaveContent(blob(), blob({ suspendedRuns: [] }))).toBe(true);
        expect(saveContentHash(blob({ suspendedRuns: [] }))).toBe(saveContentHash(blob()));
        // A parked run is part of the save, and moves it.
        expect(sameSaveContent(blob(), blob({ suspendedRuns: [{ dungeonId: 'sky-tower' }] }))).toBe(false);
    });

    it('refuses to claim a match it cannot serialise', () => {
        // `canonicalJson` throws on an undefined property rather than
        // dropping it. A guard that cannot compare must say so, because the
        // caller reads "equal" as "there is nothing to ask the player".
        const broken = blob({ missions: [{ id: undefined }] as never });
        expect(saveContentJson(broken)).toBeNull();
        expect(sameSaveContent(broken, broken)).toBe(false);
    });

    it('hashes the same content to the same digest, and moved content apart', () => {
        expect(saveContentHash(blob())).toBe(saveContentHash(blob({ savedAt: '2026-01-01' })));
        expect(saveContentHash(blob())).not.toBe(
            saveContentHash(blob({ profile: { ...blob().profile, money: 901 } })),
        );
        expect(saveContentHash(blob({ missions: [{ id: undefined }] as never }))).toBeNull();
    });

    describe('play time (#5150)', () => {
        /** The town-records docs as `buildSaveBlob` sends them, the main one carrying `devices` of play. */
        function withPlaytime(devices: Record<string, number> | undefined, extra: Record<string, unknown> = {}): PmdSaveBlob {
            return blob({
                townRecords: [
                    { id: 'main', updatedAt: '2026-11-20T10:00:00.000Z', fishing: { caught: 3 }, ...(devices ? { playtime: { devices } } : {}), ...extra },
                ],
            });
        }

        it('reads the main town-records doc’s play record, defensively', () => {
            expect(blobPlaytime(withPlaytime({ phone: 60, laptop: 30.7 })).devices).toEqual({ laptop: 30, phone: 60 });
            expect(blobPlaytime(blob()).devices).toEqual({});
            expect(blobPlaytime(withPlaytime(undefined)).devices).toEqual({});
            // One doc rather than a list (what `importSyncExtra` also takes).
            expect(blobPlaytime(blob({ townRecords: { id: 'main', playtime: { devices: { phone: 5 } } } })).devices)
                .toEqual({ phone: 5 });
            // Another doc's, or garbage, is not the save's play.
            expect(blobPlaytime(blob({ townRecords: [{ id: 'dojo', playtime: { devices: { phone: 5 } } }] })).devices).toEqual({});
            expect(blobPlaytime(blob({ townRecords: 'junk' })).devices).toEqual({});
            expect(blobPlaytime(blob({ townRecords: [{ id: 'main', playtime: { devices: { phone: -1 } } }] })).devices).toEqual({});
        });

        it('calls two copies apart only in play time (and its doc stamp) the same save', () => {
            const phone = withPlaytime({ phone: 60 });
            const both = withPlaytime({ phone: 900, laptop: 30 }, { updatedAt: '2026-11-25T10:00:00.000Z' });
            expect(sameSaveContent(phone, both)).toBe(false);
            expect(sameSaveIgnoringPlaytime(phone, both)).toBe(true);
            // A record on one side only.
            expect(sameSaveIgnoringPlaytime(withPlaytime(undefined), phone)).toBe(true);
        });

        it('still sees every other difference, in the town records or anywhere else', () => {
            const phone = withPlaytime({ phone: 60 });
            expect(sameSaveIgnoringPlaytime(phone, withPlaytime({ phone: 60 }, { fishing: { caught: 4 } }))).toBe(false);
            expect(sameSaveIgnoringPlaytime(phone, { ...phone, profile: { ...phone.profile, money: 901 } })).toBe(false);
            // A copy without town records at all is not one with an empty record.
            expect(sameSaveIgnoringPlaytime(blob(), phone)).toBe(false);
            const broken = withPlaytime({ phone: 60 }, { bad: undefined });
            expect(sameSaveIgnoringPlaytime(broken, broken)).toBe(false);
        });

        it('keeps play time in the content hash, so a change to it alone is still sent', () => {
            expect(saveContentHash(withPlaytime({ phone: 60 }))).not.toBe(saveContentHash(withPlaytime({ phone: 61 })));
            expect(saveContentJson(withPlaytime({ phone: 60 }))).toContain('playtime');
        });
    });
});
