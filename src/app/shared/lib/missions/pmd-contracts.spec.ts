import {
    DEFAULT_BOARD_DUNGEONS,
    PmdSaveBlobSchema,
    SAVE_SCHEMA_VERSION,
    generateDailyBoard,
} from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY } from '../../config/dungeon-registry';

describe('@singularity/pmd-contracts (shared with api-time)', () => {
    it('generates a deterministic 8–12 mission board per date', () => {
        const a = generateDailyBoard('2026-07-04');
        const b = generateDailyBoard('2026-07-04');
        expect(a).toEqual(b);
        expect(a.length).toBeGreaterThanOrEqual(8);
        expect(a.length).toBeLessThanOrEqual(12);
        expect(a.map(m => m.id)).toEqual([...new Set(a.map(m => m.id))]);
    });

    it('rotates the board between dates', () => {
        expect(generateDailyBoard('2026-07-04')).not.toEqual(generateDailyBoard('2026-07-05'));
    });

    it('only targets dungeons in the shared snapshot, spread across the range', () => {
        const board = generateDailyBoard('2026-07-04');
        const ids = new Set(DEFAULT_BOARD_DUNGEONS.map(d => d.id));
        for (const mission of board) {
            expect(ids.has(mission.dungeonId)).toBe(true);
        }
        const difficulties = new Set(board.map(m => m.difficulty));
        expect(difficulties.size).toBeGreaterThan(1);
    });

    it('keeps the snapshot in lockstep with the app registry (doc 09)', () => {
        expect(DEFAULT_BOARD_DUNGEONS.length).toBe(DUNGEON_REGISTRY.length);
        DUNGEON_REGISTRY.forEach((d, i) => {
            expect(DEFAULT_BOARD_DUNGEONS[i]).toEqual({ id: d.id, index: d.index });
        });
    });

    it('validates a well-formed save blob and rejects a bad one', () => {
        const blob = {
            profile: {
                id: 'main',
                teamName: 'Team Test',
                quizCompletedAt: null,
                quizNature: null,
                money: 100,
                rankPoints: 0,
                storyFlags: {},
                updatedAt: '2026-07-04T00:00:00.000Z',
            },
            roster: [
                {
                    id: 'charmander-1',
                    species: 'Charmander',
                    dexNo: 4,
                    level: 5,
                    xp: 125,
                    moves: ['Scratch', 'Growl'],
                    heldItem: null,
                    partySlot: 0,
                    isBossRecruit: false,
                    recruitedAt: '2026-07-04T00:00:00.000Z',
                },
            ],
            bag: [{ itemId: 'oran_berry', qty: 2 }],
            progress: {
                id: 'main',
                highestUnlockedIndex: 2,
                clearedIds: ['tiny-woods'],
                updatedAt: '2026-07-04T00:00:00.000Z',
            },
            savedAt: '2026-07-04T00:00:00.000Z',
            schemaVersion: SAVE_SCHEMA_VERSION,
        };
        expect(() => PmdSaveBlobSchema.parse(blob)).not.toThrow();
        expect(() =>
            PmdSaveBlobSchema.parse({ ...blob, schemaVersion: 999 }),
        ).toThrow();
    });
});
