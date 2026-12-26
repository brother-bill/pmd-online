import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    DAILY_POOLS_FROM_DAY,
    DEFAULT_BOARD_DUNGEONS,
    MIN_ESCORT_FLOOR,
    PmdSaveBlobSchema,
    SAVE_SCHEMA_VERSION,
    dungeonDailyJobs,
    generateDailyBoard,
} from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';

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

    it('never posts an escort to floor 1 (owner ruling 2026-12-04: it cannot be completed)', () => {
        const start = Date.UTC(2026, 0, 1);
        const escorts = Array.from({ length: 365 }, (_, i) =>
            generateDailyBoard(new Date(start + i * 86_400_000).toISOString().slice(0, 10)),
        )
            .flat()
            .filter(m => m.type === 'escort');
        expect(escorts.length).toBeGreaterThan(200);
        expect(Math.min(...escorts.map(m => m.targetFloor))).toBe(MIN_ESCORT_FLOOR);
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
            expect(DEFAULT_BOARD_DUNGEONS[i]).toEqual({ id: d.id, index: d.index, floors: d.floors });
        });
    });

    it("the dungeons' pools name only Pokémon with a sprite and items the game has", () => {
        const start = Date.parse(DAILY_POOLS_FROM_DAY);
        const jobs = Array.from({ length: 60 }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10))
            .flatMap(day => DUNGEON_REGISTRY.flatMap(({ id }) => dungeonDailyJobs(day, id)));
        const wantsItem = (m: Mission) => m.type === 'find-item' || m.type === 'deliver-item';
        const people = new Set(jobs.flatMap(m => (m.target && !wantsItem(m) ? [m.client, m.target] : [m.client])));
        const items = new Set(jobs.filter(wantsItem).map(m => m.target!));
        expect(people.size).toBeGreaterThan(100);
        expect([...people].filter(species => !getPMDSpriteInfo(species).hasSprite)).toEqual([]);
        expect(items.size).toBeGreaterThan(20);
        expect([...items].filter(item => !(item in ITEM_REGISTRY))).toEqual([]);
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

    it('carries a stuck HELD item across the wire (doc 30 §1.4)', () => {
        // `z.object` strips undeclared keys, so a stickiness the contract
        // has not heard of is cleansed for free by the first cloud
        // round-trip — and a Sticky Trap you can undo by syncing is not a
        // trap. The client-side proof is in `sticky-held-items.save.spec`;
        // this is the one that has to hold for api-time too, since both
        // sides parse with this exact schema.
        const blob = {
            profile: {
                id: 'main',
                teamName: 'Team Test',
                money: 0,
                rankPoints: 0,
                storyFlags: {},
                updatedAt: '2026-09-21T00:00:00.000Z',
            },
            roster: [
                {
                    id: 'bulbasaur-1',
                    species: 'Bulbasaur',
                    dexNo: 1,
                    level: 10,
                    xp: 0,
                    moves: ['Tackle'],
                    heldItem: 'power_band',
                    heldItemSticky: true,
                    partySlot: 1,
                    isBossRecruit: false,
                    recruitedAt: '2026-09-21T00:00:00.000Z',
                },
            ],
            bag: [],
            progress: {
                id: 'main',
                highestUnlockedIndex: 1,
                clearedIds: [],
                updatedAt: '2026-09-21T00:00:00.000Z',
            },
            savedAt: '2026-09-21T00:00:00.000Z',
            schemaVersion: SAVE_SCHEMA_VERSION,
        };
        const parsed = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(blob)));
        expect(parsed.roster[0].heldItemSticky).toBe(true);
        // Optional, so this is NOT a schema-version bump: a blob without the
        // key is a blob with nothing stuck, which every older save is.
        expect(SAVE_SCHEMA_VERSION).toBe(2);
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

    // ─── save schema v2 (doc 21 §3.6 / M-A) ───

    describe('save schema v2 — the story record survives the wire', () => {
        /** A v2 blob carrying everything v1 silently dropped. */
        function v2Blob() {
            return {
                profile: {
                    id: 'main',
                    teamName: 'Team Test',
                    money: 400,
                    bankMoney: 1200,
                    rankPoints: 90,
                    storyFlags: { 'act1-awakening': true },
                    story: {
                        beats: { 'spine.act1.awakening': true },
                        choices: { 'spine.bidoof-savings': 'lend' },
                        witnessed: { 'spine.act1.bell': true },
                    },
                    heroRosterId: 'charmander-1',
                    partnerRosterId: 'bulbasaur-2',
                    updatedAt: '2026-09-10T00:00:00.000Z',
                },
                roster: [],
                bag: [],
                progress: {
                    id: 'main',
                    highestUnlockedIndex: 4,
                    clearedIds: ['tiny-woods'],
                    updatedAt: '2026-09-10T00:00:00.000Z',
                },
                savedAt: '2026-09-10T00:00:00.000Z',
                schemaVersion: 2,
            };
        }

        it('stamps version 2', () => {
            expect(SAVE_SCHEMA_VERSION).toBe(2);
        });

        it('keeps story, cast anchors and bankMoney instead of stripping them', () => {
            const parsed = PmdSaveBlobSchema.parse(v2Blob());
            expect(parsed.profile.bankMoney).toBe(1200);
            expect(parsed.profile.heroRosterId).toBe('charmander-1');
            expect(parsed.profile.partnerRosterId).toBe('bulbasaur-2');
            expect(parsed.profile.story).toEqual({
                beats: { 'spine.act1.awakening': true },
                choices: { 'spine.bidoof-savings': 'lend' },
                witnessed: { 'spine.act1.bell': true },
            });
        });

        it('passes through story fields docs 20/21 add later (standing/tokens/keys)', () => {
            const blob = v2Blob();
            const parsed = PmdSaveBlobSchema.parse({
                ...blob,
                profile: {
                    ...blob.profile,
                    story: {
                        ...blob.profile.story,
                        standing: { kecleon: 3 },
                        tokens: { 'gang-favour': 2 },
                        keys: { 'play-yard': true },
                    },
                },
            });
            expect(parsed.profile.story).toMatchObject({
                standing: { kecleon: 3 },
                tokens: { 'gang-favour': 2 },
                keys: { 'play-yard': true },
            });
        });

        it('back-fills a partial story record rather than failing the whole push', () => {
            const blob = v2Blob();
            const parsed = PmdSaveBlobSchema.parse({
                ...blob,
                profile: { ...blob.profile, story: { beats: { 'spine.act1.awakening': true } } },
            });
            expect(parsed.profile.story).toEqual({
                beats: { 'spine.act1.awakening': true },
                choices: {},
                witnessed: {},
            });
        });

        it('carries home and townRecords opaquely (docs 22, 19 §8)', () => {
            const home = [{ id: 'main', theme: 'cave', furniture: [{ id: 'rug', x: 2, y: 3 }] }];
            const townRecords = [{ id: 'dojo-best', value: 41 }];
            const parsed = PmdSaveBlobSchema.parse({ ...v2Blob(), home, townRecords });
            expect(parsed.home).toEqual(home);
            expect(parsed.townRecords).toEqual(townRecords);
        });

        it('omits home and townRecords when the client never wrote them', () => {
            const parsed = PmdSaveBlobSchema.parse(v2Blob());
            expect('home' in parsed).toBe(false);
            expect('townRecords' in parsed).toBe(false);
        });

        it('still accepts a v1 blob, and still rejects an unknown version', () => {
            const v1 = { ...v2Blob(), profile: { ...v2Blob().profile }, schemaVersion: 1 };
            delete (v1.profile as { story?: unknown }).story;
            delete (v1.profile as { bankMoney?: unknown }).bankMoney;
            delete (v1.profile as { heroRosterId?: unknown }).heroRosterId;
            delete (v1.profile as { partnerRosterId?: unknown }).partnerRosterId;

            const parsed = PmdSaveBlobSchema.parse(v1);
            expect(parsed.schemaVersion).toBe(1);
            expect(parsed.profile.story).toBeUndefined();

            expect(() => PmdSaveBlobSchema.parse({ ...v2Blob(), schemaVersion: 3 })).toThrow();
        });
    });
});
