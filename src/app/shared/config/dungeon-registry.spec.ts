import {
    DUNGEON_FLOORS,
    DUNGEON_REGISTRY,
    WESTERN_CAVE_MEWTWO_KIT,
    MAX_DUNGEON_FLOORS,
    MIN_DUNGEON_FLOORS,
    bandFloorFor,
    bossFixedKit,
    bossLevel,
    bossUsesLevelKit,
    buriedItemDensityFor,
    dungeonBossLevel,
    dungeonEnemyLevel,
    dungeonExpLadderScale,
    dungeonLevel,
    enemyLevelForFloor,
    floorsForDungeon,
    getDungeonById,
    getDungeonByIndex,
    missionFloorFor,
    openingFloorLevelEase,
    parkedFloorFor,
    rankBand,
    rescaleFloorBand,
    weatherPoolFor,
} from './dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../features/dungeon/config/dungeon-spawn-tables.generated';
import { THREADS } from './regions/regions.config';
import { STORY_QUESTS } from '../../features/story/config/story-quests';
import { BALANCE } from './balance.config';

describe('dungeon registry', () => {
    it('has 104 contiguous entries in unlock order', () => {
        expect(DUNGEON_REGISTRY).toHaveLength(104);
        DUNGEON_REGISTRY.forEach((d, i) => expect(d.index).toBe(i + 1));
    });

    it('never reuses a tileset or id', () => {
        expect(new Set(DUNGEON_REGISTRY.map(d => d.tileset)).size).toBe(104);
        expect(new Set(DUNGEON_REGISTRY.map(d => d.id)).size).toBe(104);
    });

    it('opens with the Bidoof ×2 fight and ends on Pecharunt', () => {
        const first = getDungeonByIndex(1)!;
        expect(first.id).toBe('tiny-woods');
        expect(first.boss).toEqual({ species: 'Bidoof', dexNo: 399, count: 2 });

        const last = getDungeonByIndex(104)!;
        expect(last.boss.species).toBe('Pecharunt');
        expect(last.boss.dexNo).toBe(1025);
    });

    it('keeps bosses in strict National Dex order after the Bidoof opener', () => {
        for (let i = 2; i < DUNGEON_REGISTRY.length; i++) {
            expect(DUNGEON_REGISTRY[i].boss.dexNo).toBeGreaterThan(
                DUNGEON_REGISTRY[i - 1].boss.dexNo,
            );
        }
    });

    it('pins the doc 02 §3 sample points of the level ramp', () => {
        expect(dungeonLevel(1)).toBe(3);
        expect(dungeonLevel(2)).toBe(4);
        expect(dungeonLevel(27)).toBe(28);
        expect(dungeonLevel(54)).toBe(53);
        expect(dungeonLevel(80)).toBe(78);
        expect(dungeonLevel(104)).toBe(100);
    });

    it('spans floors DL..DL+4 (regen rebalance 2026-07-15) and caps the boss at 100', () => {
        expect(enemyLevelForFloor(10, 1)).toBe(10);
        expect(enemyLevelForFloor(10, 5)).toBe(14); // ramps into the DL+5 boss
        expect(enemyLevelForFloor(1, 1)).toBe(1); // floor of 1
        expect(enemyLevelForFloor(99, 5)).toBe(100); // ceiling of 100
        expect(bossLevel(10)).toBe(15);
        expect(bossLevel(100)).toBe(100);
    });

    it('gives only the two Buried Relics their own buried-item density, both above the default', () => {
        const overridden = DUNGEON_REGISTRY.filter(d => d.buriedItemDensity !== undefined);
        expect(overridden.map(d => d.id)).toEqual(['buried-relic', 'buried-relic-vault']);
        expect(overridden.map(d => d.index)).toEqual([6, 72]);
        for (const d of overridden) {
            expect(d.buriedItemDensity).toBeGreaterThan(BALANCE.buriedItemDensity);
        }
        expect(buriedItemDensityFor(getDungeonByIndex(6))).toBe(12);
        expect(buriedItemDensityFor(getDungeonByIndex(72))).toBe(15);
        expect(buriedItemDensityFor(getDungeonByIndex(1))).toBe(BALANCE.buriedItemDensity);
        expect(buriedItemDensityFor(null)).toBe(BALANCE.buriedItemDensity);
    });

    describe("the opening ease: Explorers of Sky's first dungeons (owner 2026-12-06)", () => {
        const levels = (index: number) => {
            const def = getDungeonByIndex(index)!;
            return Array.from({ length: def.floors }, (_, i) => dungeonEnemyLevel(def, i + 1));
        };

        it("puts Tiny Woods on Beach Cave's Lv 1-2 and its Bidoof pair at Team Skull's Koffing, Lv 6", () => {
            expect(levels(1)).toEqual([1, 2, 2]);
            expect(dungeonBossLevel(getDungeonByIndex(1)!)).toBe(6);
            expect(bossLevel(dungeonLevel(1))).toBe(8);
        });

        it("puts Frosty Forest on Drenched Bluff's Lv 3-5 and leaves Mt. Thunder on the ramp, Mt. Bristle's Lv 5-9", () => {
            expect(levels(2)).toEqual([3, 4, 4, 5]);
            expect(levels(3)).toEqual([5, 6, 7, 8, 9]);
            expect(dungeonBossLevel(getDungeonByIndex(3)!)).toBe(bossLevel(dungeonLevel(3)));
        });

        it("stands Frosty Forest's Articuno at Lv 7, the level a Tiny Woods clear leaves the team at (owner 2026-12-07)", () => {
            expect(bossLevel(dungeonLevel(2))).toBe(9);
            expect(dungeonBossLevel(getDungeonByIndex(2)!)).toBe(7);
        });

        it("eases Mt. Blaze's Moltres and Western Cave's Mewtwo as Articuno is: two levels off, half the wall, the level kit (owner 2026-12-09)", () => {
            for (const [index, ramp, eased, kit] of [[4, 11, 9, 'level'], [5, 12, 10, WESTERN_CAVE_MEWTWO_KIT]] as const) {
                const def = getDungeonByIndex(index)!;
                expect(bossLevel(dungeonLevel(index))).toBe(ramp);
                expect(dungeonBossLevel(def)).toBe(eased);
                expect(BALANCE.openingBossHpScale[def.id]).toBe(0.5);
                // Mewtwo's is its Explorers kit since 2026-12-16 (doc 01,
                // "Western Cave's Mewtwo retuned").
                expect(def.boss.kit).toEqual(kit);
                // Below the last floor's Lv 10 and 11: the owner's two levels,
                // with a legendary's stats still making it the wall.
                expect(dungeonBossLevel(def)).toBe(dungeonEnemyLevel(def, def.floors) - 1);
            }
            expect(getDungeonByIndex(2)!.boss.kit).toBe('level');
            expect(getDungeonByIndex(3)!.boss.kit).toBeUndefined();
        });

        it("names Mewtwo's Explorers kit for Mewtwo alone, and only the list holds it to a named kit", () => {
            const mewtwo = getDungeonById('western-cave')!.boss;
            expect(WESTERN_CAVE_MEWTWO_KIT).toEqual(['Disable', 'Confusion', 'Barrier']);
            expect(bossFixedKit(mewtwo, 'Mewtwo')).toEqual(WESTERN_CAVE_MEWTWO_KIT);
            // Another body on its floor (a crew's member) keeps the level kit.
            expect(bossFixedKit(mewtwo, 'Mew')).toBeUndefined();
            expect(bossFixedKit(getDungeonById('mt-blaze')!.boss, 'Moltres')).toBeUndefined();
            expect(bossFixedKit(getDungeonById('mt-thunder')!.boss, 'Zapdos')).toBeUndefined();
            // A named kit holds where the level kit would: not for a crew, a raid or the Pit.
            expect(bossUsesLevelKit(mewtwo, { crew: false, raid: false, pit: false })).toBe(true);
            expect(bossUsesLevelKit(mewtwo, { crew: true, raid: false, pit: false })).toBe(false);
            expect(bossUsesLevelKit(mewtwo, { crew: false, raid: true, pit: false })).toBe(false);
            expect(bossUsesLevelKit(mewtwo, { crew: false, raid: false, pit: true })).toBe(false);
        });

        it('never steps a floor down, and every boss stands above its last floor', () => {
            for (const index of [1, 2, 3]) {
                const floors = levels(index);
                for (let i = 1; i < floors.length; i++) expect(floors[i]).toBeGreaterThanOrEqual(floors[i - 1]);
                expect(dungeonBossLevel(getDungeonByIndex(index)!)).toBeGreaterThan(floors[floors.length - 1]);
            }
        });

        it('names only dungeons that exist, and never takes a floor below 1 or above the ramp', () => {
            for (const [id, ease] of Object.entries(BALANCE.openingFloorLevelEase)) {
                const def = getDungeonById(id)!;
                expect(def, id).toBeDefined();
                expect(ease.length).toBeLessThanOrEqual(def.floors);
                for (let floor = 1; floor <= def.floors; floor++) {
                    const ramp = enemyLevelForFloor(dungeonLevel(def.index), floor, def.floors);
                    expect(dungeonEnemyLevel(def, floor)).toBeGreaterThanOrEqual(1);
                    expect(dungeonEnemyLevel(def, floor)).toBeLessThanOrEqual(ramp);
                }
            }
            for (const id of Object.keys(BALANCE.openingBossLevelEase)) expect(getDungeonById(id), id).toBeDefined();
        });

        it("keeps today's curve on every other dungeon, and each of the first three opens within a level of the last one's end", () => {
            for (const def of DUNGEON_REGISTRY) {
                if (def.id in BALANCE.openingFloorLevelEase) continue;
                for (let floor = 1; floor <= def.floors; floor++) {
                    expect(openingFloorLevelEase(def.id, floor)).toBe(0);
                    expect(dungeonEnemyLevel(def, floor)).toBe(enemyLevelForFloor(dungeonLevel(def.index), floor, def.floors));
                }
                if (!(def.id in BALANCE.openingBossLevelEase)) expect(dungeonBossLevel(def)).toBe(bossLevel(dungeonLevel(def.index)));
            }
            for (const index of [2, 3]) {
                const before = levels(index - 1);
                expect(levels(index)[0] - before[before.length - 1]).toBeLessThanOrEqual(1);
            }
        });
    });

    describe('the EXP pace by dungeon (BALANCE.openingExpPace, owner 2026-12-09; BALANCE.mainQuestExpPace, owner 2026-12-26)', () => {
        const share = (index: number): number => dungeonExpLadderScale(getDungeonByIndex(index)!);

        it("pays EoS's full pace through dungeon 7, 0.8 from 12 through 40, and 0.4 from 70 on", () => {
            for (const def of DUNGEON_REGISTRY) {
                if (def.index <= 7) expect(dungeonExpLadderScale(def), def.id).toBe(1);
                if (def.index >= 12 && def.index <= 40) expect(dungeonExpLadderScale(def), def.id).toBe(0.8);
                if (def.index >= 70) expect(dungeonExpLadderScale(def), def.id).toBe(BALANCE.eosExpLadderScale);
            }
        });

        it('slides linearly between, never rising', () => {
            [0.96, 0.92, 0.88, 0.84].forEach((scale, i) => expect(share(8 + i)).toBeCloseTo(scale, 10));
            for (let index = 41; index < 70; index++) expect(share(index)).toBeCloseTo(0.8 - ((index - 40) * 0.4) / 30, 10);
            for (let index = 2; index <= DUNGEON_REGISTRY.length; index++) {
                expect(share(index), `dungeon ${index}`).toBeLessThanOrEqual(share(index - 1));
            }
        });
    });

    describe('floor counts (PMD-scaled, owner 2026-10-26)', () => {
        /** A dungeon's floors counting its boss floor — what a player counts. */
        const total = (index: number): number => floorsForDungeon(index) + 1;
        /** Doc 13 §6's acts, by dungeon index. */
        const ACT_1 = [1, 10] as const;
        const ACT_4_END = 55;

        it('authors one length per dungeon, and the registry rows carry it', () => {
            expect(DUNGEON_FLOORS).toHaveLength(DUNGEON_REGISTRY.length);
            for (const d of DUNGEON_REGISTRY) expect(d.floors).toBe(floorsForDungeon(d.index));
            expect(getDungeonById('tiny-woods')?.floors).toBe(3); // PMD Rescue Team: 3F
            expect(getDungeonById('magma-cavern')?.floors).toBe(22); // + boss = 23F, like PMD's
            expect(getDungeonById('sky-tower')?.floors).toBe(24); // + boss = 25F, like PMD's
            expect(getDungeonById('silent-chasm')?.floors).toBe(98); // + boss = 99F, the post-game marathon
            expect(MIN_DUNGEON_FLOORS).toBe(3);
            expect(MAX_DUNGEON_FLOORS).toBe(98);
        });

        it('keeps every Act 1 dungeon at 25 floors or fewer, its finale included', () => {
            for (let index = ACT_1[0]; index <= ACT_1[1]; index++) {
                expect(total(index), `D${index}`).toBeLessThanOrEqual(25);
            }
        });

        it('opens Act 1 much shorter than it closes, and never longer than the old formula', () => {
            expect(total(1)).toBeLessThanOrEqual(5);
            expect(floorsForDungeon(ACT_1[1])).toBeGreaterThanOrEqual(3 * floorsForDungeon(ACT_1[0]));
            for (let index = ACT_1[0]; index <= ACT_1[1]; index++) {
                if (index > ACT_1[0]) {
                    expect(floorsForDungeon(index), `D${index}`).toBeGreaterThanOrEqual(floorsForDungeon(index - 1));
                }
                // The formula this replaced: 5 regular floors for D1–5, 10 for D6–10.
                expect(floorsForDungeon(index), `D${index}`).toBeLessThanOrEqual(index <= 5 ? 5 : 10);
            }
        });

        it('puts close to half of all dungeons under 30 floors in total', () => {
            const under = DUNGEON_REGISTRY.filter(d => d.floors + 1 < 30).length;
            const share = under / DUNGEON_REGISTRY.length;
            expect(share).toBeGreaterThanOrEqual(0.45);
            expect(share).toBeLessThanOrEqual(0.6);
            // Which half: every dungeon through Act 4, and none after it.
            for (const d of DUNGEON_REGISTRY) {
                expect(d.floors + 1 < 30, `${d.id} (D${d.index})`).toBe(d.index <= ACT_4_END);
            }
        });

        it('lets the late game run long, ending on a 99F marathon', () => {
            expect(total(DUNGEON_REGISTRY.length)).toBe(99);
            // Each act's longest dungeon is longer than the previous act's.
            const acts: readonly (readonly [number, number])[] = [
                [1, 10], [11, 25], [26, 40], [41, 55], [56, 70], [71, 85], [86, 95], [96, 104],
            ];
            const longest = acts.map(([a, b]) => Math.max(...DUNGEON_FLOORS.slice(a - 1, b)));
            for (let i = 1; i < longest.length; i++) expect(longest[i]).toBeGreaterThan(longest[i - 1]);
        });

        it("keeps a side route shorter than the act's spine dungeons around it", () => {
            for (const thread of THREADS) {
                if (thread.role === 'challenge') continue; // a dare may run long
                for (const id of thread.dungeonIds) {
                    const def = getDungeonById(id)!;
                    const spine = DUNGEON_REGISTRY.filter(
                        d => Math.abs(d.index - def.index) <= 6 && !THREADS.some(t => t.dungeonIds.includes(d.id)),
                    );
                    const spineMax = Math.max(...spine.map(d => d.floors));
                    expect(def.floors, `${id} vs nearby spine`).toBeLessThanOrEqual(spineMax);
                }
            }
        });

        it('keeps every story quest objective inside its dungeon', () => {
            for (const quest of STORY_QUESTS) {
                const def = getDungeonById(quest.mission.dungeonId)!;
                expect(quest.mission.targetFloor, quest.id).toBeLessThanOrEqual(def.floors);
            }
        });
    });

    describe('rescaleFloorBand', () => {
        it('is the identity when the lengths match', () => {
            expect(rescaleFloorBand([1, 5], 13, 13)).toEqual([1, 5]);
            expect(rescaleFloorBand([6, 13], 13, 13)).toEqual([6, 13]);
        });

        it('keeps the first and last floor, and adjacent bands tiling, when squeezed or stretched', () => {
            const bands: [number, number][] = [[1, 4], [5, 9], [10, 13]];
            for (const target of [3, 5, 9, 13, 23, 40, 98]) {
                const out = bands.map(b => rescaleFloorBand(b, 13, target));
                expect(out[0][0]).toBe(1);
                expect(out[out.length - 1][1]).toBe(target);
                for (let i = 1; i < out.length; i++) expect(out[i][0]).toBeLessThanOrEqual(out[i - 1][1] + 1);
                for (const [lo, hi] of out) {
                    expect(lo).toBeLessThanOrEqual(hi);
                    expect(hi).toBeLessThanOrEqual(target);
                }
            }
        });

        it('never leaves a band past the end of the dungeon it was written for', () => {
            expect(rescaleFloorBand([20, 40], 29, 10)).toEqual([7, 10]);
        });
    });

    it("maps a re-depthed run's floor onto its source's own floors", () => {
        expect(bandFloorFor(7, 12, 12)).toBe(7); // the dungeon's own run: untouched
        expect(bandFloorFor(20, 20, 10)).toBe(10); // a 20-floor raid of a 10-floor source
        expect(bandFloorFor(1, 20, 10)).toBe(1);
        expect(bandFloorFor(11, 20, 10)).toBe(6);
        expect(bandFloorFor(1, 20, 26)).toBe(1);
        expect(bandFloorFor(20, 20, 26)).toBe(26); // a longer source still reaches its end
    });

    it('stages a job past the last regular floor ON the last regular floor', () => {
        expect(missionFloorFor(5, 3)).toBe(3); // a B5F board job in 3-floor Tiny Woods
        expect(missionFloorFor(3, 3)).toBe(3);
        expect(missionFloorFor(2, 22)).toBe(2);
        expect(missionFloorFor(0, 5)).toBe(1);
    });

    it('reads a run parked past the new boss floor as standing at the boss floor', () => {
        expect(parkedFloorFor(40, 15)).toBe(16); // parked on old B40F of a now-15-floor dungeon
        expect(parkedFloorFor(16, 15)).toBe(16); // a boss-floor collapse stays one
        expect(parkedFloorFor(7, 15)).toBe(7); // a floor that still exists is untouched
        expect(parkedFloorFor(0, 15)).toBe(1);
    });

    it('leaves no floor without a spawn pool at the longer lengths', () => {
        // 39 dungeons carry EoS floor bands, rescaled onto the authored
        // lengths (rescaleFloorBand). Every table also keeps some floorless
        // entries, and this holds every floor of every dungeon stocked.
        const thin: string[] = [];
        for (const d of DUNGEON_REGISTRY) {
            const entries = DUNGEON_SPAWN_TABLES[d.id];
            if (!entries) continue;
            for (let floor = 1; floor <= d.floors; floor++) {
                const eligible = entries.filter(
                    e => !e.floors || (floor >= e.floors[0] && floor <= e.floors[1]),
                );
                if (eligible.length === 0) thin.push(`${d.id} F${floor}`);
            }
        }
        expect(thin).toEqual([]);
    });

    it('keeps the DL..DL+4 band whatever the dungeon length', () => {
        // The ramp is proportional, so a 100-floor dungeon still ends one
        // level under its boss rather than 99 levels over it.
        for (const floors of [5, 20, 50, 100]) {
            expect(enemyLevelForFloor(10, 1, floors)).toBe(10);
            expect(enemyLevelForFloor(10, floors, floors)).toBe(14);
            for (let floor = 1; floor <= floors; floor++) {
                expect(enemyLevelForFloor(10, floor, floors)).toBeLessThan(bossLevel(10));
            }
        }
    });

    it('bands dungeons by team rank', () => {
        expect(rankBand(1)).toBe('Normal');
        expect(rankBand(11)).toBe('Bronze');
        expect(rankBand(55)).toBe('Gold');
        expect(rankBand(104)).toBe('Master');
    });

    it('has a generated spawn table of 8+ species for every dungeon', () => {
        for (const d of DUNGEON_REGISTRY) {
            const table = DUNGEON_SPAWN_TABLES[d.id];
            expect(table, `missing table for ${d.id}`).toBeDefined();
            expect(table.length, `pool too small for ${d.id}`).toBeGreaterThanOrEqual(8);
        }
    });

    it('looks up by id', () => {
        expect(getDungeonById('frosty-forest')?.boss.species).toBe('Articuno');
    });

    it('assigns bossScripts to the gimmick mythicals (doc 03 §1)', () => {
        expect(getDungeonById('miracle-sea')?.boss.script).toBe('add-waves');
        expect(getDungeonById('sky-peak-7th-pass')?.boss.script).toBe('flee-and-chase');
        // Swarms use count, not script
        expect(getDungeonById('tiny-woods')?.boss.count).toBe(2);
        expect(getDungeonById('tiny-woods')?.boss.script).toBeUndefined();
    });

    it('derives floor weather pools from theme tags (doc 02 §2)', () => {
        const frosty = getDungeonById('frosty-forest')!;
        expect(weatherPoolFor(frosty)).toContain('hail');

        // Hand-tuned override wins over derivation
        expect(weatherPoolFor({ ...frosty, weatherPool: ['fog'] })).toEqual(['fog']);

        // Untagged themes stay clear-skied — weather is a themed flourish, not universal
        expect(DUNGEON_REGISTRY.some(d => weatherPoolFor(d).length === 0)).toBe(true);
    });
});
