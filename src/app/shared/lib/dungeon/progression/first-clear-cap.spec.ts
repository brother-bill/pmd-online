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
 * save keeps the real level and banks the XP.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom).
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SCENE_SRC = join(nodeProcess?.cwd() ?? '', 'src/app/core/scenes/dungeon/dungeon.scene.ts');

const DUNGEON_20 = DUNGEON_REGISTRY.find(def => recommendedLevel(def.index) === 20)!;
const TINY_WOODS = DUNGEON_REGISTRY.find(def => def.index === 1)!;
const DUNGEON_2 = DUNGEON_REGISTRY.find(def => def.index === 2)!;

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
    it('found a dungeon recommended for Lv 20 to test against', () => {
        expect(DUNGEON_20).toBeDefined();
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
        it('an uncleared dungeon caps at its recommended level, never below the starting level', () => {
            for (const def of DUNGEON_REGISTRY) {
                expect(firstClearLevelCap(def, { kind: 'expedition', cleared: false }), def.id).toBe(
                    Math.max(recommendedLevel(def.index), BALANCE.starterLevel),
                );
            }
        });

        it('Tiny Woods and dungeon 2 (recommended below it) cap at the starting level', () => {
            // Owner, 2026-09-28: a new save's Lv 5 starters are not pulled down
            // to Lv 3 against a Lv 8 boss.
            expect(recommendedLevel(TINY_WOODS.index)).toBeLessThan(BALANCE.starterLevel);
            expect(recommendedLevel(DUNGEON_2.index)).toBeLessThan(BALANCE.starterLevel);
            for (const def of [TINY_WOODS, DUNGEON_2]) {
                expect(firstClearLevelCap(def, { kind: 'expedition', cleared: false }), def.id).toBe(
                    BALANCE.starterLevel,
                );
            }
        });

        it('a new save\'s starters enter Tiny Woods at their own level, uncapped', () => {
            const starter = entry({ level: BALANCE.starterLevel, xp: 0 });
            const cap = firstClearLevelCap(TINY_WOODS, { kind: 'expedition', cleared: false });
            expect(firstClearEntrant(starter, cap)).toBe(starter);
        });

        it('a dungeon recommended above the starting level caps at its recommendation', () => {
            expect(recommendedLevel(DUNGEON_20.index)).toBeGreaterThan(BALANCE.starterLevel);
            expect(firstClearLevelCap(DUNGEON_20, { kind: 'expedition', cleared: false })).toBe(20);
        });

        it('a cleared one has no cap, for good', () => {
            for (const def of [TINY_WOODS, DUNGEON_2, DUNGEON_20]) {
                expect(firstClearLevelCap(def, { kind: 'expedition', cleared: true }), def.id).toBeNull();
            }
        });

        it('no dungeon (free roam) has no cap', () => {
            expect(firstClearLevelCap(null, { kind: 'expedition', cleared: false })).toBeNull();
        });

        it('the same party enters capped the first time and uncapped after', () => {
            const saved = entry();
            const first = firstClearEntrant(
                saved,
                firstClearLevelCap(DUNGEON_20, { kind: 'expedition', cleared: false }),
            );
            const again = firstClearEntrant(
                saved,
                firstClearLevelCap(DUNGEON_20, { kind: 'expedition', cleared: true }),
            );

            expect(createRosterStats(first).level).toBe(20);
            expect(createRosterStats(again).level).toBe(30);
            expect(again).toBe(saved);
        });
    });

    describe('the existing caps and restrictions still govern', () => {
        it('the pit, a raid and the dojo take their own rule, never this one', () => {
            for (const kind of ['pit', 'raid', 'dojo'] as const) {
                expect(firstClearLevelCap(DUNGEON_20, { kind, cleared: false }), kind).toBeNull();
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
            entry({ id: 'lead', species: 'Charmander', level: 30, partySlot: 0 }),
            entry({ id: 'ally', species: 'Pikachu', level: 20, partySlot: 1 }),
            entry({ id: 'kid', species: 'Bulbasaur', level: 9, partySlot: 2 }),
        ];

        it('names the cap and only the members over it', () => {
            expect(firstClearCapPreview(DUNGEON_20, false, party)).toEqual({
                level: 20,
                affected: [{ species: 'Charmander', ownLevel: 30 }],
            });
        });

        it('says nothing once the dungeon is cleared', () => {
            expect(firstClearCapPreview(DUNGEON_20, true, party)).toBeNull();
        });

        it('agrees with the entrants member by member', () => {
            const preview = firstClearCapPreview(DUNGEON_20, false, party)!;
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
                firstClearLevelCap(DUNGEON_20, { kind: 'expedition', cleared: true, hostFirstClear: true }),
            ).toBe(20);
        });

        describe('the online gate', () => {
            const entrants = [
                { species: 'Charmander', level: 30 },
                { species: 'Pichu', level: 9 },
            ];

            it('your own first clear makes the cap certain', () => {
                expect(partyFirstClearCapPreview(DUNGEON_20, false, entrants)).toEqual({
                    level: 20,
                    affected: [{ species: 'Charmander', ownLevel: 30 }],
                    certain: true,
                });
            });

            it('cleared, it still states the cap any teammate could bring — as a possibility', () => {
                expect(partyFirstClearCapPreview(DUNGEON_20, true, entrants)).toEqual({
                    level: 20,
                    affected: [{ species: 'Charmander', ownLevel: 30 }],
                    certain: false,
                });
            });
        });
    });
});
