import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { sameSaveContent, saveContentHash, saveContentJson } from './save-content';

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
});
