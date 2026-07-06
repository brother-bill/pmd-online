import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    DEFAULT_BOARD_DUNGEONS,
    PmdSaveBlobSchema,
    SAVE_SCHEMA_VERSION,
    generateDailyBoard,
} from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY } from '../../config/dungeon-registry';

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { env: Record<string, string | undefined>; cwd(): string } }).process;
const BOARD_GOLDEN_PATH = join(nodeProcess?.cwd() ?? '', 'src/testing/goldens/daily-board.golden.json');
const BOARD_GOLDEN_DATE = '2026-01-15';
const UPDATE_GOLDENS = nodeProcess?.env['UPDATE_GOLDENS'] === '1';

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

    it('pins the daily-board golden (doc 11 §3.3; pnpm test:goldens:update)', () => {
        const board = generateDailyBoard(BOARD_GOLDEN_DATE);
        if (UPDATE_GOLDENS) {
            writeFileSync(BOARD_GOLDEN_PATH, JSON.stringify(board, null, 2) + '\n');
            return;
        }
        // The same fixture must hold server-side — the generator is shared,
        // so a diff here is a cross-client/server board change. Review it.
        const golden = JSON.parse(readFileSync(BOARD_GOLDEN_PATH, 'utf8')) as Mission[];
        expect(board).toEqual(golden);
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

    it('back-fills storage and missions on pre-storage blobs (doc 09 §2)', () => {
        const minimal = {
            profile: {
                id: 'main',
                teamName: 'Team Test',
                money: 0,
                rankPoints: 0,
                storyFlags: {},
                updatedAt: '2026-07-04T00:00:00.000Z',
            },
            roster: [],
            bag: [],
            progress: {
                id: 'main',
                highestUnlockedIndex: 1,
                clearedIds: [],
                updatedAt: '2026-07-04T00:00:00.000Z',
            },
            savedAt: '2026-07-04T00:00:00.000Z',
            schemaVersion: SAVE_SCHEMA_VERSION,
        };
        const parsed = PmdSaveBlobSchema.parse(minimal);
        expect(parsed.storage).toEqual([]);
        expect(parsed.missions).toEqual([]);
    });
});
