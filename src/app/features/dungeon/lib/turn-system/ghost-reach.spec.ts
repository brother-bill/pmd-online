import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the one
// shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { getPMDMove, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import {
    DUNGEON_REGISTRY,
    clampSpawnLevel,
    dungeonBossLevel,
    dungeonEnemyLevel,
    dungeonLevel,
    type DungeonDef,
    type SpawnEntry,
} from '../../../../shared/config/dungeon-registry';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import { seedGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { DUNGEON_SPAWN_TABLES } from '../../config/dungeon-spawn-tables.generated';
import { PARTNER_CANDIDATES } from '../../../story/config/partner-registry';
import { QUIZ_STARTERS } from '../../../story/scenes/personality-quiz/quiz-sitting';
import { CombatResolver } from './combat-resolver';
import { getDefaultMoveset } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { makeEnemy, partyStrikeWorld } from '../../../../../testing/party-strike.harness';

/**
 * Normal and Fighting moves reach a Ghost at half damage, as in Explorers of
 * Sky (owner 2026-12-06, #5647 Option A), and fixed damage reads no type.
 * Before, both were true immunities: a team whose moves were all Normal had
 * nothing but the regular attack against an early Ghost (#5657).
 */

const gen = pmdGenerations.get(9);
const isGhost = (species: string) => gen.species.get(species)?.types.includes('Ghost') ?? false;

/**
 * `users` side by side at (2, 2), all facing a foe at (3, 2): the shape of a
 * leader and a partner taking turns on one Ghost.
 */
function fight(users: readonly { species: string; level: number }[], foeSpecies: string, foeLevel: number) {
    const attackers = users.map(({ species, level }, i) => {
        const user: DungeonEntity = makeEnemy(`user-${i}`, species, { x: 2, y: 2 }, level);
        user.isAlly = true;
        user.direction = 'right';
        return user;
    });
    const foe = makeEnemy('foe', foeSpecies, { x: 3, y: 2 }, foeLevel);
    const world = partyStrikeWorld();
    const log: LogLine[] = [];
    const ctx = {
        ...world.ctx,
        getEntityAt: (pos: { x: number; y: number }) => (pos.x === 3 && pos.y === 2 ? foe : undefined),
        getEntitiesById: (id: string) => (id === 'foe' ? foe : attackers.find(a => a.id === id)),
        movePpFraction: () => 1,
        addMessage: (key: string | LogLine, params?: LogLine['params']) => {
            log.push(typeof key === 'string' ? { key, params } : key);
        },
    };
    /** `attacker` uses `moveName` on the foe; the result that names the foe, if any. */
    const use = (moveName: string, attacker = 0) => {
        log.length = 0;
        const results = CombatResolver.resolve(attackers[attacker], { type: 'attack', moveName, direction: 'right' }, ctx);
        return results.find(r => r.targetId === 'foe');
    };
    return { foe, log, use };
}

function duel(userSpecies: string, foeSpecies: string, userLevel: number, foeLevel: number) {
    return fight([{ species: userSpecies, level: userLevel }], foeSpecies, foeLevel);
}

const keys = (log: LogLine[]) => log.map(line => line.key);

describe('Normal and Fighting into a Ghost: half damage, "It had little effect" (EoS)', () => {
    afterEach(() => setGameplayRng(Math.random));

    it.each([
        ['Eevee', 'Tackle'],
        ['Machop', 'Karate Chop'],
    ])("%s's %s lands real damage on a Haunter and says it had little effect", (user, move) => {
        setGameplayRng(() => 0.5); // a hit, no critical
        const { foe, log, use } = duel(user, 'Haunter', 20, 20);
        const hit = use(move)!;
        expect(hit.hit).toBe(true);
        expect(hit.damage).toBeGreaterThan(1);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - hit.damage);
        expect(keys(log)).toContain('dungeon.log.combat.little-effect');
        expect(keys(log)).not.toContain('dungeon.log.combat.no-effect');
        expect(keys(log)).not.toContain('dungeon.log.combat.not-very-effective');
    });

    it('a plain resistance still says it is not very effective', () => {
        setGameplayRng(() => 0.5);
        const { log, use } = duel('Eevee', 'Geodude', 20, 20);
        expect(use('Tackle')!.damage).toBeGreaterThan(0);
        expect(keys(log)).toContain('dungeon.log.combat.not-very-effective');
        expect(keys(log)).not.toContain('dungeon.log.combat.little-effect');
    });

    it('Ghost into a Normal type is half damage too: no type is immune to another (owner 2026-12-10)', () => {
        setGameplayRng(() => 0.5);
        const { foe, log, use } = duel('Gastly', 'Rattata', 20, 20);
        const hit = use('Lick')!;
        expect(hit.damage).toBeGreaterThan(1);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - hit.damage);
        expect(keys(log)).toContain('dungeon.log.combat.little-effect');
        expect(keys(log)).not.toContain('dungeon.log.combat.no-effect');
    });

    it.each([
        ['Machop', 'Gastly', 'Seismic Toss'],
        ['Gastly', 'Rattata', 'Night Shade'],
    ])("%s's fixed damage reaches a %s in full (%s)", (user, target, move) => {
        setGameplayRng(() => 0.5);
        const { log, use } = duel(user, target, 20, 20);
        expect(use(move)!.damage).toBe(20);
        expect(keys(log)).not.toContain('dungeon.log.combat.no-effect');
    });
});

/** The quiz starters and the partners: the bodies a new team is made of. */
const TEAM_SPECIES = [...new Set([...Object.values(QUIZ_STARTERS).flat(), ...PARTNER_CANDIDATES])];

/** The dungeons a team of dungeon level 3 to 5 is sent into. */
const EARLY = DUNGEON_REGISTRY.filter(def => dungeonLevel(def.index) >= 3 && dungeonLevel(def.index) <= 5);

/** Every Ghost a run of `def` spawns, at the highest level it spawns at there, and its guardian if a Ghost. */
function ghostsOf(def: DungeonDef): { species: string; level: number }[] {
    const table: readonly SpawnEntry[] = DUNGEON_SPAWN_TABLES[def.id] ?? [];
    const out = new Map<string, number>();
    for (let floor = 1; floor <= def.floors; floor++) {
        for (const entry of table) {
            if (!isGhost(entry.species)) continue;
            if (entry.floors && (floor < entry.floors[0] || floor > entry.floors[1])) continue;
            const level = entry.level === undefined
                ? dungeonEnemyLevel(def, floor)
                : clampSpawnLevel(entry.level, dungeonLevel(def.index), floor, def.floors);
            out.set(entry.species, Math.max(out.get(entry.species) ?? 0, level));
        }
    }
    if (isGhost(def.boss.species)) out.set(def.boss.species, dungeonBossLevel(def));
    return [...out].map(([species, level]) => ({ species, level }));
}

/** A kit's damaging moves, when every one of them is Normal-type; else null. */
function normalOnlyAttacks(kit: readonly string[]): string[] | null {
    const attacks = kit.filter(name => getPMDMove(name).category !== 'Status');
    return attacks.length > 0 && attacks.every(name => getPMDMove(name).type === 'Normal') ? attacks : null;
}

/** One team member's Normal attacks with the PP each has, spent in kit order. */
interface Member {
    species: string;
    attacks: string[];
}

/** The PP a member has left across its Normal attacks: a fresh team's whole budget for this fight. */
const ppOf = (member: Member) => member.attacks.reduce((sum, name) => sum + getPMDMove(name).pp, 0);

describe('#5657: a Normal-only team of dungeon level 3 to 5 can knock out every early Ghost', () => {
    // The resolver traces every hit to the console; thousands of them here.
    beforeEach(() => vi.spyOn(console, 'debug').mockImplementation(() => undefined));
    afterEach(() => {
        setGameplayRng(Math.random);
        vi.restoreAllMocks();
    });

    it('the early dungeons do spawn Ghosts (else this guard guards nothing)', () => {
        expect(EARLY.length).toBeGreaterThan(0);
        expect(EARLY.flatMap(ghostsOf).length).toBeGreaterThan(0);
    });

    // A leader and a partner of another species (the partner pick leaves out
    // the quiz's), both at the dungeon's level with their own kits there,
    // take turns with their Normal moves alone: the Ghost goes down before
    // the two have spent those moves' PP. No regular attack, no items, no
    // level-ups on the way, the deepest floor's level: the worst case. The
    // team fielded is the weakest two, by what each deals over its whole PP
    // alone, so every other team does at least as well.
    it('every early Ghost goes down to the weakest leader and partner whose moves are all Normal, inside their PP', async () => {
        let fights = 0;
        for (const def of EARLY) {
            const dl = dungeonLevel(def.index);
            const members: Member[] = [];
            for (const species of TEAM_SPECIES) {
                const attacks = normalOnlyAttacks(await getDefaultMoveset(species, dl));
                if (attacks) members.push({ species, attacks });
            }
            // At least two starters or partners fight with Normal moves alone.
            expect(members.length, def.id).toBeGreaterThanOrEqual(2);
            for (const ghost of ghostsOf(def)) {
                seedGameplayRng(++fights);
                const budget = new Map(members.map(member => {
                    const { foe, use } = duel(member.species, ghost.species, dl, ghost.level);
                    let dealt = 0;
                    for (const move of member.attacks) {
                        for (let n = getPMDMove(move).pp; n > 0; n--) {
                            foe.stats.hp = foe.stats.maxHp;
                            const hit = use(move);
                            // A landed Normal hit on a Ghost always does something.
                            if (hit?.hit) expect(hit.damage, `${member.species} ${move} on ${ghost.species}`).toBeGreaterThan(0);
                            dealt += hit?.damage ?? 0;
                        }
                    }
                    return [member, dealt] as const;
                }));
                const team = [...members].sort((a, b) => budget.get(a)! - budget.get(b)!).slice(0, 2);
                const { foe, use } = fight(team.map(m => ({ species: m.species, level: dl })), ghost.species, ghost.level);
                const pp = team.map(m => m.attacks.map(name => getPMDMove(name).pp));
                for (let turn = 0; foe.stats.hp > 0 && pp.flat().some(left => left > 0); turn++) {
                    const who = turn % 2;
                    const slot = pp[who].findIndex(left => left > 0);
                    if (slot < 0) continue;
                    pp[who][slot]--;
                    use(team[who].attacks[slot], who);
                }
                expect(foe.stats.hp, `${team[0].species} and ${team[1].species} (Lv${dl}, ${ppOf(team[0])} + ${ppOf(team[1])} PP) `
                    + `on ${ghost.species} Lv${ghost.level} (${foe.stats.maxHp} HP) in ${def.id}`).toBeLessThanOrEqual(0);
            }
        }
    });
});
