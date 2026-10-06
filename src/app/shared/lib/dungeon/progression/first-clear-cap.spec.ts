import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { BALANCE } from '../../../config/balance.config';
import { DUNGEON_REGISTRY, recommendedLevel } from '../../../config/dungeon-registry';
import { PIT_ENTRY_LEVEL } from '../../../config/pit-config';
import {
    firstClearCapPreview,
    partyFirstClearCapPreview,
} from '../../../components/dialog/dungeon-select-dialog/dungeon-entry-info';
import { applyLevelSync } from '../dojo/level-sync';
import { createRosterStats } from '../turn-system/entity-stats-factory';
import {
    bankedLevel,
    everyMemberCleared,
    firstClearEntrant,
    firstClearLevelCap,
    strictestLevelCap,
} from './first-clear-cap';
import { levelForXp, xpForLevel } from './xp-engine';

/**
 * The first-clear level cap (doc 02 §3.1, owner 2026-09-28): the first time
 * through a dungeon, every party Pokémon above its recommended level (never
 * below the starting level) enters at that level, with stats rebuilt FOR that level and its own moves; after
 * the first clear the cap is gone. The run is the only thing capped — the
 * save keeps the real level and banks the XP. Only a dungeon recommended for
 * `BALANCE.firstClearCapMinRecommendedLevel` (70) or higher caps at all
 * (owner, 2026-10-06).
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom).
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SCENE_SRC = join(nodeProcess?.cwd() ?? '', 'src/app/core/scenes/dungeon/dungeon.scene.ts');

const THRESHOLD = BALANCE.firstClearCapMinRecommendedLevel;
const DUNGEON_20 = DUNGEON_REGISTRY.find(def => recommendedLevel(def.index) === 20)!;
/** The boundary: recommended for exactly the threshold — it caps. */
const DUNGEON_70 = DUNGEON_REGISTRY.find(def => recommendedLevel(def.index) === THRESHOLD)!;
/** One level under the boundary — it never caps. */
const DUNGEON_69 = DUNGEON_REGISTRY.find(def => recommendedLevel(def.index) === THRESHOLD - 1)!;
const TINY_WOODS = DUNGEON_REGISTRY.find(def => def.index === 1)!;
const DUNGEON_2 = DUNGEON_REGISTRY.find(def => def.index === 2)!;
const UNCLEARED = { kind: 'expedition', cleared: false } as const;

function entry(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'roster-1',
        species: 'Charmander',
        dexNo: 4,
        level: 30,
        xp: xpForLevel(30) + 500,
        // Two of these are learned well above Lv 20 — the cap keeps them.
        moves: ['Flamethrower', 'Dragon Claw', 'Dig', 'Slash'],
        pp: [10, 5, 5, 5],
        partySlot: 0,
        isBossRecruit: false,
        recruitedAt: '2026-09-28T00:00:00.000Z',
        ...overrides,
    };
}

/** The numbers a fight reads. */
function combatNumbers(stats: ReturnType<typeof createRosterStats>) {
    const { hp, maxHp, atk, def, spAtk, spDef, speed, level, iq, combatBonuses } = stats;
    return { hp, maxHp, atk, def, spAtk, spDef, speed, level, iq, combatBonuses };
}

describe('first-clear level cap (doc 02 §3.1)', () => {
    it('found dungeons recommended for Lv 20, 69 and 70 to test against', () => {
        expect(THRESHOLD).toBe(70);
        expect(DUNGEON_20).toBeDefined();
        expect(DUNGEON_69).toBeDefined();
        expect(DUNGEON_70).toBeDefined();
    });

    describe('the stat recompute', () => {
        it('a capped Pokémon fights exactly like one natively at the cap, with the same moves', () => {
            const capped = firstClearEntrant(entry(), 20);
            const native = entry({ level: 20, xp: xpForLevel(20) });

            expect(combatNumbers(createRosterStats(capped))).toEqual(
                combatNumbers(createRosterStats(native)),
            );
            expect(capped.moves).toEqual(['Flamethrower', 'Dragon Claw', 'Dig', 'Slash']);
        });

        it('is a rebuild, not a scale-down: vitamins and IQ come back on exactly as for the native one', () => {
            const extras = {
                statBoosts: { atk: 3, def: 2, maxHp: 5 },
                iq: 120,
            } satisfies Partial<PmdRosterEntry>;
            const capped = firstClearEntrant(entry(extras), 20);
            const native = entry({ ...extras, level: 20, xp: xpForLevel(20) });

            expect(combatNumbers(createRosterStats(capped))).toEqual(
                combatNumbers(createRosterStats(native)),
            );
        });

        it('marks the stats it builds, so the engine banks XP rather than levelling the body', () => {
            const stats = createRosterStats(firstClearEntrant(entry(), 20));
            expect(stats.level).toBe(20);
            expect(stats.levelCap).toBe(20);
            // The REAL total rides along — the capped body is still that Pokémon
            expect(stats.xp).toBe(xpForLevel(30) + 500);
            expect(bankedLevel(stats)).toBe(30);
        });

        it('banks from the real level even for a member saved with xp 0 (every starter)', () => {
            const capped = firstClearEntrant(entry({ level: 30, xp: 0 }), 20);
            expect(capped.xp).toBe(xpForLevel(30));
            expect(bankedLevel(createRosterStats(capped))).toBe(30);
        });

        it('hands back a copy and never touches the saved entry', () => {
            const saved = entry();
            const capped = firstClearEntrant(saved, 20);

            expect(capped).not.toBe(saved);
            expect(capped.moves).not.toBe(saved.moves);
            expect(saved.level).toBe(30);
            expect(saved.xp).toBe(xpForLevel(30) + 500);
            expect('levelCap' in saved).toBe(false);
            // PP is the real run's PP — the cap is not a rest
            expect(capped.pp).toEqual([10, 5, 5, 5]);
        });

        it('leaves a member at or under the cap untouched', () => {
            const atCap = entry({ level: 20 });
            const under = entry({ level: 12 });

            expect(firstClearEntrant(atCap, 20)).toBe(atCap);
            expect(firstClearEntrant(under, 20)).toBe(under);
            expect(createRosterStats(firstClearEntrant(under, 20)).levelCap).toBeUndefined();
        });

        it('leaves everyone untouched with no cap at all', () => {
            const saved = entry();
            expect(firstClearEntrant(saved, null)).toBe(saved);
        });
    });

    describe('the cleared / uncleared switch', () => {
        it('an uncleared dungeon recommended for Lv 70+ caps at its recommended level', () => {
            const capping = DUNGEON_REGISTRY.filter(def => recommendedLevel(def.index) >= THRESHOLD);
            expect(capping.length).toBeGreaterThan(0);
            for (const def of capping) {
                expect(firstClearLevelCap(def, UNCLEARED), def.id).toBe(recommendedLevel(def.index));
            }
        });

        it('a dungeon recommended below Lv 70 never caps, whatever the records say', () => {
            const below = DUNGEON_REGISTRY.filter(def => recommendedLevel(def.index) < THRESHOLD);
            expect(below.length).toBeGreaterThan(0);
            for (const def of below) {
                for (const cleared of [false, true]) {
                    for (const hostFirstClear of [undefined, false, true]) {
                        expect(
                            firstClearLevelCap(def, { kind: 'expedition', cleared, hostFirstClear }),
                            `${def.id} cleared=${cleared} hostFirstClear=${hostFirstClear}`,
                        ).toBeNull();
                    }
                }
            }
        });

        it('the boundary: exactly Lv 70 caps, Lv 69 does not', () => {
            expect(firstClearLevelCap(DUNGEON_70, UNCLEARED)).toBe(THRESHOLD);
            expect(firstClearLevelCap(DUNGEON_69, UNCLEARED)).toBeNull();
        });

        it('a new save\'s starters enter the early dungeons uncapped', () => {
            // Tiny Woods (Lv 3) and dungeon 2 (Lv 4) sit under the starters'
            // Lv 5 and far under the threshold: no cap at all, so nobody is
            // pulled down (owner, 2026-09-28).
            const starter = entry({ level: BALANCE.starterLevel, xp: 0 });
            for (const def of [TINY_WOODS, DUNGEON_2]) {
                expect(recommendedLevel(def.index), def.id).toBeLessThan(BALANCE.starterLevel);
                const cap = firstClearLevelCap(def, UNCLEARED);
                expect(cap, def.id).toBeNull();
                expect(firstClearEntrant(starter, cap)).toBe(starter);
            }
        });

        it('a Lv 30 Pokémon enters a Lv 20 dungeon at its own level on the first visit', () => {
            const saved = entry();
            const cap = firstClearLevelCap(DUNGEON_20, UNCLEARED);
            expect(cap).toBeNull();
            expect(firstClearEntrant(saved, cap)).toBe(saved);
            expect(createRosterStats(firstClearEntrant(saved, cap)).levelCap).toBeUndefined();
        });

        it('a cleared one has no cap, for good', () => {
            for (const def of [TINY_WOODS, DUNGEON_2, DUNGEON_20, DUNGEON_69, DUNGEON_70]) {
                expect(firstClearLevelCap(def, { kind: 'expedition', cleared: true }), def.id).toBeNull();
            }
        });

        it('no dungeon (free roam) has no cap', () => {
            expect(firstClearLevelCap(null, { kind: 'expedition', cleared: false })).toBeNull();
        });

        it('the same party enters capped the first time and uncapped after', () => {
            const saved = entry({ level: 80, xp: xpForLevel(80) + 500 });
            const first = firstClearEntrant(saved, firstClearLevelCap(DUNGEON_70, UNCLEARED));
            const again = firstClearEntrant(
                saved,
                firstClearLevelCap(DUNGEON_70, { kind: 'expedition', cleared: true }),
            );

            expect(createRosterStats(first).level).toBe(70);
            expect(createRosterStats(first).levelCap).toBe(70);
            expect(createRosterStats(again).level).toBe(80);
            expect(again).toBe(saved);
        });
    });

    describe('the existing caps and restrictions still govern', () => {
        it('the pit, a raid and the dojo take their own rule, never this one', () => {
            for (const kind of ['pit', 'raid', 'dojo'] as const) {
                for (const def of [DUNGEON_20, DUNGEON_70]) {
                    expect(firstClearLevelCap(def, { kind, cleared: false }), `${kind} ${def.id}`).toBeNull();
                }
            }
        });

        it('a pit segment never brings its dungeon\'s cap into the pit', () => {
            // The pit's segments WEAR registry dungeons, and Tiny Woods is
            // recommended for Lv 3 — under the pit's Lv 5. Read as that
            // dungeon, it would pull every pit entrant down. As the pit it
            // brings nothing, so the pit's own entry level is the only rule.
            for (const def of DUNGEON_REGISTRY) {
                const cap = firstClearLevelCap(def, { kind: 'pit', cleared: false });
                expect(strictestLevelCap(PIT_ENTRY_LEVEL, cap), def.id).toBe(PIT_ENTRY_LEVEL);
            }
        });

        it('the stricter of two caps wins, and no cap is not a cap', () => {
            expect(strictestLevelCap(15, 20)).toBe(15);
            expect(strictestLevelCap(20, 15)).toBe(15);
            expect(strictestLevelCap(null, 20)).toBe(20);
            expect(strictestLevelCap(20, undefined)).toBe(20);
            expect(strictestLevelCap(null, undefined)).toBeNull();
            expect(strictestLevelCap()).toBeNull();
        });

        it('a body already synced lower is not raised by a looser first-clear cap', () => {
            const synced = applyLevelSync(entry(), 15);
            const entrant = firstClearEntrant(synced, 20);
            expect(entrant).toBe(synced);
            expect(entrant.level).toBe(15);
        });
    });

    describe('the save keeps the real Pokémon', () => {
        it('bankedLevel is the level for an uncapped body, the XP\'s level for a capped one', () => {
            expect(bankedLevel({ level: 12, xp: xpForLevel(40) })).toBe(12);
            expect(bankedLevel({ level: 20, xp: xpForLevel(33) + 1, levelCap: 20 })).toBe(33);
            // Never below the body's own level, however the XP reads
            expect(bankedLevel({ level: 20, xp: 0, levelCap: 20 })).toBe(20);
        });

        it('the XP curve inverts exactly at every threshold, so banking never drops a level', () => {
            for (let level = 1; level <= 100; level++) {
                expect(levelForXp(xpForLevel(level)), `Lv ${level}`).toBe(level);
            }
        });

        it('the scene writes bankedLevel back for the leader and every ally, never stats.level', () => {
            const source = readFileSync(SCENE_SRC, 'utf8');
            const persist =
                /private\s+async\s+persistLeader\(\)[\s\S]*?\n {4}\}/.exec(source)?.[0] ?? '';

            expect(persist).not.toBe('');
            expect(persist.match(/level: bankedLevel\(/g)?.length).toBe(2);
            expect(persist).not.toMatch(/level:\s*[\w.]*stats\.level/);
        });

        it('the scene caps the leader and the allies through the same function', () => {
            const source = readFileSync(SCENE_SRC, 'utf8');
            const spawnAllies =
                /private\s+async\s+spawnPartyAllies\([\s\S]*?\n {4}\}/.exec(source)?.[0] ?? '';

            expect(spawnAllies).toContain('firstClearEntrant(m, this.firstClearCap)');
            expect(source).toContain(
                'this.leaderEntry = firstClearEntrant(this.leaderEntry, this.firstClearCap)',
            );
        });
    });

    describe('the gate\'s preview (the same computation as the entrants)', () => {
        const party = [
            entry({ id: 'lead', species: 'Charmander', level: 80, partySlot: 0 }),
            entry({ id: 'ally', species: 'Pikachu', level: 70, partySlot: 1 }),
            entry({ id: 'kid', species: 'Bulbasaur', level: 9, partySlot: 2 }),
        ];

        it('names the cap and only the members over it', () => {
            expect(firstClearCapPreview(DUNGEON_70, false, party)).toEqual({
                level: 70,
                affected: [{ species: 'Charmander', ownLevel: 80 }],
            });
        });

        it('says nothing once the dungeon is cleared', () => {
            expect(firstClearCapPreview(DUNGEON_70, true, party)).toBeNull();
        });

        it('says nothing for a dungeon recommended below Lv 70, cleared or not', () => {
            for (const def of [DUNGEON_20, DUNGEON_69]) {
                expect(firstClearCapPreview(def, false, party), def.id).toBeNull();
                expect(firstClearCapPreview(def, true, party), def.id).toBeNull();
            }
        });

        it('agrees with the entrants member by member', () => {
            const preview = firstClearCapPreview(DUNGEON_70, false, party)!;
            const cappedIds = party
                .filter(member => firstClearEntrant(member, preview.level) !== member)
                .map(member => member.species);
            expect(preview.affected.map(member => member.species)).toEqual(cappedIds);
        });
    });

    /**
     * The run's ONE cap (owner, 2026-10-05; doc 55 §4.7): no member enters
     * uncapped while any member of the run has not cleared the dungeon.
     */
    describe('one cap per party run', () => {
        it('every member asked answered cleared: nobody brings the cap', () => {
            const answers = new Map([
                ['peer-a', true],
                ['peer-b', true],
            ]);
            expect(everyMemberCleared(['peer-a', 'peer-b'], answers)).toBe(true);
        });

        it('one member has not cleared it: the party is capped', () => {
            const answers = new Map([
                ['peer-a', true],
                ['peer-b', false],
            ]);
            expect(everyMemberCleared(['peer-a', 'peer-b'], answers)).toBe(false);
        });

        it('a silent member counts as not cleared (doc 55 §5.1)', () => {
            expect(everyMemberCleared(['peer-a', 'peer-b'], new Map([['peer-a', true]]))).toBe(false);
        });

        it('an older build answering without `cleared` counts as not cleared', () => {
            const answers = new Map<string, boolean | undefined>([['peer-a', undefined]]);
            expect(everyMemberCleared(['peer-a'], answers)).toBe(false);
        });

        it('an answer from someone never asked changes nothing', () => {
            expect(everyMemberCleared([], new Map([['stranger', false]]))).toBe(true);
        });

        it('a cleared save under `hostFirstClear` enters capped, a veteran included', () => {
            expect(
                firstClearLevelCap(DUNGEON_70, { kind: 'expedition', cleared: true, hostFirstClear: true }),
            ).toBe(70);
        });

        it('below Lv 70 an uncleared member caps nobody, the veteran nor themselves', () => {
            for (const def of [DUNGEON_20, DUNGEON_69]) {
                // The veteran under the starter's flag, and the uncleared member.
                expect(
                    firstClearLevelCap(def, { kind: 'expedition', cleared: true, hostFirstClear: true }),
                    def.id,
                ).toBeNull();
                expect(
                    firstClearLevelCap(def, { kind: 'expedition', cleared: false, hostFirstClear: true }),
                    def.id,
                ).toBeNull();
            }
        });

        it('a late joiner who has not cleared it is capped by their own record only at Lv 70+', () => {
            // No `hostFirstClear` on the run: everyone inside had cleared it.
            const lateJoiner = { kind: 'expedition', cleared: false, hostFirstClear: false } as const;
            expect(firstClearLevelCap(DUNGEON_70, lateJoiner)).toBe(70);
            expect(firstClearLevelCap(DUNGEON_69, lateJoiner)).toBeNull();
            expect(firstClearLevelCap(DUNGEON_20, lateJoiner)).toBeNull();
        });

        describe('the online gate', () => {
            const entrants = [
                { species: 'Charmander', level: 80 },
                { species: 'Pichu', level: 9 },
            ];

            it('your own first clear makes the cap certain', () => {
                expect(partyFirstClearCapPreview(DUNGEON_70, false, entrants)).toEqual({
                    level: 70,
                    affected: [{ species: 'Charmander', ownLevel: 80 }],
                    certain: true,
                });
            });

            it('cleared, it still states the cap any teammate could bring — as a possibility', () => {
                expect(partyFirstClearCapPreview(DUNGEON_70, true, entrants)).toEqual({
                    level: 70,
                    affected: [{ species: 'Charmander', ownLevel: 80 }],
                    certain: false,
                });
            });

            it('below Lv 70 it says nothing at all, whoever you are', () => {
                for (const def of [DUNGEON_20, DUNGEON_69]) {
                    expect(partyFirstClearCapPreview(def, false, entrants), def.id).toBeNull();
                    expect(partyFirstClearCapPreview(def, true, entrants), def.id).toBeNull();
                }
            });
        });
    });
});
