import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine, hasStatus } from './status-engine';
import { abilityActsLast, abilityQuickensMove, abilityTurnsQuickMove, isQuickMove } from './ability-engine';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { calcAbilityOf } from '../../../../shared/lib/pokemon-data/pmd-damage';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * The priority abilities (#6486, part 5): Prankster, Triage, Armor Tail,
 * Dazzling, Queenly Majesty, Stall and Mycelium Might. A dungeon has no
 * priority bracket, so a quick move is read through speed levels (one more
 * action, once a turn), the guards' refusal (the three tail and dazzle
 * abilities) and the order swings land in (Stall, Mycelium Might). Each is
 * proved where it is read: the real `CombatResolver` for the refusals, the
 * real turn loop for the actions.
 */

const R = BALANCE.abilities.teamAbilityRadius;

/** Math.random pinned to 0.5: a 90-accuracy move hits, no crit at the base rate. */
const PINNED_RANDOM = 0.5;

type Side = 'player' | 'ally' | 'foe';

function body(id: string, speciesName: string, x: number, side: Side, ability?: string, y = 5): DungeonEntity {
    const stats = createEntityStats(speciesName, 20);
    if (ability) {
        stats.ability = ability;
        delete stats.secondAbility;
    }
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { x, y },
        // A foe faces the team, standing to its right.
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function makeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    statusEngine.getFloorBodies = () => entities.filter(e => e.stats.hp > 0);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        getWeather: () => null,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getFloorBodies: () => entities.filter(e => e.stats.hp > 0),
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
    };
    return { context, messages };
}

const cast = (moveName: string, direction: EntityAction['direction'] = 'left'): EntityAction => ({
    type: 'attack',
    moveName,
    direction,
});

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('quick moves: what Prankster and Triage quicken', () => {
    it('Prankster quickens status moves, Triage the moves that restore HP, draining ones included', () => {
        const prankster = body('a', 'Whimsicott', 1, 'foe', 'Prankster');
        const triage = body('b', 'Comfey', 1, 'foe', 'Triage');
        expect(abilityQuickensMove(prankster, 'Thunder Wave')?.name).toBe('Prankster');
        expect(abilityQuickensMove(prankster, 'Tackle')).toBeUndefined();
        expect(abilityQuickensMove(prankster, undefined)).toBeUndefined();
        for (const move of ['Recover', 'Giga Drain', 'Draining Kiss', 'Heal Pulse']) {
            expect(abilityQuickensMove(triage, move)?.name, move).toBe('Triage');
        }
        expect(abilityQuickensMove(triage, 'Thunder Wave')).toBeUndefined();
    });

    it('a move the dex gives priority is quick for anyone; a plain one only through an ability', () => {
        const plain = body('a', 'Rattata', 1, 'foe');
        expect(isQuickMove(plain, 'Quick Attack')).toBe(true);
        expect(isQuickMove(plain, 'Sucker Punch')).toBe(true);
        expect(isQuickMove(plain, 'Tackle')).toBe(false);
        expect(isQuickMove(plain, 'Thunder Wave')).toBe(false);
        expect(isQuickMove(body('b', 'Klefki', 1, 'foe', 'Prankster'), 'Thunder Wave')).toBe(true);
    });
});

describe('Armor Tail, Dazzling, Queenly Majesty: quick moves turned away', () => {
    it.each(['Armor Tail', 'Dazzling', 'Queenly Majesty'])('%s turns away a foe\'s Quick Attack at its holder', ability => {
        const holder = body('player', 'Farigiraf', 1, 'player', ability);
        const foe = body('foe', 'Rattata', 2, 'foe');
        const { context, messages } = makeContext([holder, foe]);
        const hp = holder.stats.hp;
        const [result] = CombatResolver.resolve(foe, cast('Quick Attack'), context);
        expect(result.hit).toBe(false);
        expect(holder.stats.hp).toBe(hp);
        expect(messages.join('\n')).toContain(ability);
    });

    it('lets a move with no priority through', () => {
        const holder = body('player', 'Bruxish', 1, 'player', 'Dazzling');
        const foe = body('foe', 'Rattata', 2, 'foe');
        const hp = holder.stats.hp;
        CombatResolver.resolve(foe, cast('Tackle'), makeContext([holder, foe]).context);
        expect(holder.stats.hp).toBeLessThan(hp);
    });

    it(`guards a teammate within ${R} tiles of the holder, and not one further off`, () => {
        const near = () => {
            const holder = body('holder', 'Tsareena', 2 - R, 'ally', 'Queenly Majesty');
            const mate = body('player', 'Pikachu', 2, 'player');
            const foe = body('foe', 'Rattata', 3, 'foe');
            return { holder, mate, foe, bodies: [holder, mate, foe] };
        };
        const guarded = near();
        expect(abilityTurnsQuickMove(guarded.foe, guarded.mate, 'Quick Attack', guarded.bodies)).toMatchObject({
            kind: 'guard',
            holder: guarded.holder,
            ability: 'Queenly Majesty',
        });
        const hp = guarded.mate.stats.hp;
        CombatResolver.resolve(guarded.foe, cast('Quick Attack'), makeContext(guarded.bodies).context);
        expect(guarded.mate.stats.hp).toBe(hp);

        const far = near();
        far.holder.position = { x: 1 - R, y: 5 };
        expect(abilityTurnsQuickMove(far.foe, far.mate, 'Quick Attack', far.bodies)).toBeUndefined();
    });

    it("turns away a Prankster foe's quickened status move, and never a teammate's", () => {
        const holder = body('player', 'Farigiraf', 1, 'player', 'Armor Tail');
        const prankster = body('foe', 'Whimsicott', 2, 'foe', 'Prankster');
        CombatResolver.resolve(prankster, cast('Thunder Wave'), makeContext([holder, prankster]).context);
        expect(hasStatus(holder, 'paralysis')).toBe(false);

        const mate = body('mate', 'Comfey', 2, 'ally', 'Triage');
        expect(abilityTurnsQuickMove(mate, holder, 'Heal Pulse', [holder, mate])).toBeUndefined();
    });

    it("a Mold Breaker foe walks past the holder's guard and a teammate's", () => {
        const holder = body('player', 'Bruxish', 1, 'player', 'Dazzling');
        const foe = body('foe', 'Rattata', 2, 'foe', 'Mold Breaker');
        const hp = holder.stats.hp;
        CombatResolver.resolve(foe, cast('Quick Attack'), makeContext([holder, foe]).context);
        expect(holder.stats.hp).toBeLessThan(hp);

        const mate = body('mate', 'Pikachu', 1, 'ally', undefined, 4);
        expect(abilityTurnsQuickMove(foe, mate, 'Quick Attack', [holder, mate, foe])).toBeUndefined();
    });

    it('no longer hands Dazzling to the damage calculator, so Bruxish hits with Strong Jaw', () => {
        expect(calcAbilityOf(['Dazzling', 'Strong Jaw'], 'attacker')).toBe('Strong Jaw');
        for (const name of ['Armor Tail', 'Dazzling', 'Queenly Majesty']) {
            expect(calcAbilityOf([name], 'defender'), name).toBeUndefined();
        }
    });
});

describe("Prankster: a Dark-type foe is unaffected by its status moves", () => {
    it('Thunder Wave from a Prankster does nothing to a Dark type, and lands on anyone else', () => {
        const prankster = body('foe', 'Klefki', 2, 'foe', 'Prankster');
        const dark = body('player', 'Umbreon', 1, 'player', 'Synchronize');
        const { context, messages } = makeContext([dark, prankster]);
        CombatResolver.resolve(prankster, cast('Thunder Wave'), context);
        expect(hasStatus(dark, 'paralysis')).toBe(false);
        expect(messages.join('\n')).toContain('Dark-type');

        const plain = body('player', 'Pikachu', 1, 'player', 'Static');
        plain.stats.types = ['Normal'];
        CombatResolver.resolve(prankster, cast('Thunder Wave'), makeContext([plain, prankster]).context);
        expect(hasStatus(plain, 'paralysis')).toBe(true);
    });

    it("a Dark-type teammate is not immune: only a foe's type turns it", () => {
        const prankster = body('mate', 'Klefki', 2, 'ally', 'Prankster');
        const dark = body('player', 'Umbreon', 1, 'player');
        expect(abilityTurnsQuickMove(prankster, dark, 'Thunder Wave', [dark, prankster])).toBeUndefined();
    });
});

describe('Mycelium Might and Stall: acting last, and the status moves that ignore abilities', () => {
    it('Stall puts off every swing; Mycelium Might only its status moves', () => {
        const stall = body('a', 'Sableye', 1, 'foe', 'Stall');
        const mycelium = body('b', 'Toedscool', 1, 'foe', 'Mycelium Might');
        expect(abilityActsLast(stall, undefined)).toBe(true);
        expect(abilityActsLast(stall, 'Tackle')).toBe(true);
        expect(abilityActsLast(mycelium, 'Spore')).toBe(true);
        expect(abilityActsLast(mycelium, 'Mega Drain')).toBe(false);
        expect(abilityActsLast(body('c', 'Rattata', 1, 'foe'), undefined)).toBe(false);
    });

    it("Mycelium Might's status move gets past Good as Gold, which stops anyone else's", () => {
        const gold = () => body('player', 'Gholdengo', 1, 'player', 'Good as Gold');
        const target = gold();
        target.stats.types = ['Steel'];
        const mycelium = body('foe', 'Toedscool', 2, 'foe', 'Mycelium Might');
        CombatResolver.resolve(mycelium, cast('Thunder Wave'), makeContext([target, mycelium]).context);
        expect(hasStatus(target, 'paralysis')).toBe(true);

        const shielded = gold();
        shielded.stats.types = ['Steel'];
        const plain = body('foe', 'Toedscool', 2, 'foe', 'Run Away');
        CombatResolver.resolve(plain, cast('Thunder Wave'), makeContext([shielded, plain]).context);
        expect(hasStatus(shielded, 'paralysis')).toBe(false);
    });
});

/**
 * The real run loop, with the strikes faked: what is counted is who the
 * loop gave an action to, and the order the swings landed in
 * (speed-full-actions.spec.ts's fixture, with abilities and named moves).
 */
function loop(opts: {
    rounds: number;
    leader?: EntityAction[];
    leaderAbility?: string;
    leaderSpeed?: number;
    foes?: { id: string; ability?: string; move?: string; x: number; speed?: number }[];
    ally?: { ability?: string; move?: string; speed?: number };
}) {
    let turns = 0;
    const log: string[] = [];
    const store = {
        dungeonActive: () => turns < opts.rounds,
        turnNumber: () => turns,
        advanceTurn: () => {
            log.push(`world:${turns}`);
            turns++;
        },
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        allyTactic: () => 'normal' as const,
        addMessage: pushLog([]),
    };
    const script = [...(opts.leader ?? [])];
    const leaderStats = { ...createEntityStats('Whimsicott', 10), travelSpeed: opts.leaderSpeed ?? 1 };
    leaderStats.ability = opts.leaderAbility ?? 'Infiltrator';
    delete leaderStats.secondAbility;
    const leader = {
        id: 'player', speciesName: 'Whimsicott', pokemonId: '0547',
        position: { x: 1, y: 1 }, direction: 'right' as const,
        stats: leaderStats,
        moves: ['Thunder Wave', 'Tackle'], isPlayer: true, isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            log.push(`leader:${turns}`);
            return Promise.resolve<EntityAction>(script.shift() ?? { type: 'wait' });
        },
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        getAttackHitDelayMs: () => 0,
        beginChainedAttack: vi.fn(),
    };
    const grid = new EntityGrid();
    grid.add(leader as never);
    const npc = (id: string, at: { x: number; y: number }, ally: boolean, ability?: string, move?: string, speed = 1): DungeonEntity => {
        const stats = { ...createEntityStats('Rattata', 5), travelSpeed: speed, hp: 999, maxHp: 999 };
        stats.ability = ability ?? 'Run Away';
        delete stats.secondAbility;
        return {
            id, speciesName: 'Rattata', pokemonId: '0019', position: at,
            direction: 'left', stats,
            moves: [move ?? 'Tackle'], isPlayer: false, isAlly: ally, statuses: [],
            waitForAction: () => {
                log.push(`${id}:${turns}`);
                return Promise.resolve<EntityAction>({ type: 'attack', direction: 'left', moveName: move });
            },
            executeAction: () => Promise.resolve(),
            destroy: vi.fn(),
        };
    };
    const engine = new TurnEngine(
        store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never,
        {
            getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [],
            getBuriedItemLocations: () => [], getTileStateAt: () => undefined,
            monsterHouseArmed: () => false,
        } as never,
    );
    vi.spyOn(
        (engine as unknown as { tileHandler: { checkTile(): unknown } }).tileHandler,
        'checkTile',
    ).mockReturnValue({ type: 'none' });
    if (opts.ally) grid.add(npc('ally', { x: 1, y: 2 }, true, opts.ally.ability, opts.ally.move, opts.ally.speed));
    const foes = (opts.foes ?? []).map(f => npc(f.id, { x: f.x, y: 1 }, false, f.ability, f.move, f.speed));
    for (const foe of foes) grid.add(foe);
    engine.setEnemies(foes);
    const internals = engine as unknown as {
        yieldFrame(): Promise<void>;
        delayMs(ms: number): Promise<void>;
        playCombatStrikes(attacker: DungeonEntity, action: EntityAction): Promise<void>;
    };
    vi.spyOn(internals, 'yieldFrame').mockResolvedValue();
    vi.spyOn(internals, 'delayMs').mockResolvedValue();
    // The strike itself is faked; everything around it (PP, the quick
    // move's note, the order) is the engine's own.
    vi.spyOn(internals, 'playCombatStrikes').mockImplementation(
        async (attacker, action) => void log.push(`${attacker.id}-swing:${action.moveName ?? 'regular'}`),
    );
    return { engine, log };
}

const leaderCast = (moveName?: string): EntityAction => ({ type: 'attack', direction: 'right', moveName });

describe('Prankster and Triage in the turn loop: one more action, once a turn', () => {
    it('a Prankster foe that uses a status move acts once more that turn, and only once', async () => {
        const { engine, log } = loop({ rounds: 2, foes: [{ id: 'foe', ability: 'Prankster', move: 'Thunder Wave', x: 2 }] });
        await engine.run();
        expect(log).toEqual([
            'leader:0', 'foe:0', 'foe-swing:Thunder Wave', 'foe:0', 'foe-swing:Thunder Wave', 'world:0',
            'leader:1', 'foe:1', 'foe-swing:Thunder Wave', 'foe:1', 'foe-swing:Thunder Wave', 'world:1',
        ]);
    });

    it('nothing more for a damaging move, or without the ability', async () => {
        const tackle = loop({ rounds: 1, foes: [{ id: 'foe', ability: 'Prankster', move: 'Tackle', x: 2 }] });
        await tackle.engine.run();
        expect(tackle.log).toEqual(['leader:0', 'foe:0', 'foe-swing:Tackle', 'world:0']);
        const plain = loop({ rounds: 1, foes: [{ id: 'foe', move: 'Thunder Wave', x: 2 }] });
        await plain.engine.run();
        expect(plain.log).toEqual(['leader:0', 'foe:0', 'foe-swing:Thunder Wave', 'world:0']);
    });

    it('at the top speed level there is no level above, so nothing more', async () => {
        const { engine, log } = loop({ rounds: 1, foes: [{ id: 'foe', ability: 'Prankster', move: 'Thunder Wave', x: 2, speed: 4 }] });
        await engine.run();
        expect(log.filter(e => e.startsWith('foe-swing'))).toHaveLength(4);
    });

    it('a Triage partner that uses Recover takes its extra action after the round', async () => {
        const { engine, log } = loop({ rounds: 1, ally: { ability: 'Triage', move: 'Recover' } });
        await engine.run();
        expect(log).toEqual(['leader:0', 'ally:0', 'ally-swing:Recover', 'ally:0', 'ally-swing:Recover', 'world:0']);
    });

    it("the leader's quick status move does not end its turn: it is asked again before anyone moves", async () => {
        const { engine, log } = loop({
            rounds: 1,
            leaderAbility: 'Prankster',
            leader: [leaderCast('Thunder Wave'), leaderCast('Tackle')],
            foes: [{ id: 'foe', move: 'Tackle', x: 3 }],
        });
        await engine.run();
        expect(log).toEqual([
            'leader:0', 'player-swing:Thunder Wave', 'leader:0', 'player-swing:Tackle',
            'foe:0', 'foe-swing:Tackle', 'world:0',
        ]);
    });

    it("a leader's damaging move, or a second status move, ends its turn as before", async () => {
        const { engine, log } = loop({
            rounds: 2,
            leaderAbility: 'Prankster',
            leader: [leaderCast('Tackle'), leaderCast('Thunder Wave'), leaderCast('Thunder Wave')],
        });
        await engine.run();
        expect(log).toEqual([
            'leader:0', 'player-swing:Tackle', 'world:0',
            'leader:1', 'player-swing:Thunder Wave', 'leader:1', 'player-swing:Thunder Wave', 'world:1',
        ]);
    });

    it('a co-op leader gets no extra action: its actions a round are the party allowance', async () => {
        const { engine, log } = loop({ rounds: 1, leaderAbility: 'Prankster', leader: [leaderCast('Thunder Wave')] });
        const quick = engine as unknown as { noteQuickMove(entity: unknown, move: string): void; quickEarned: Set<string> };
        engine.mpRoundMode = () => true;
        quick.noteQuickMove((engine as unknown as { playerAdapter: unknown }).playerAdapter, 'Thunder Wave');
        expect(quick.quickEarned.size).toBe(0);
        expect(log).toEqual([]);
    });
});

describe('Stall and Mycelium Might in the turn loop: their swing lands last', () => {
    it("a Stall foe's swing lands after a foe further off, though it is asked first", async () => {
        const { engine, log } = loop({
            rounds: 1,
            foes: [
                { id: 'sableye', ability: 'Stall', move: 'Tackle', x: 2 },
                { id: 'rattata', move: 'Tackle', x: 4 },
            ],
        });
        await engine.run();
        expect(log.filter(e => e.includes('-swing'))).toEqual(['rattata-swing:Tackle', 'sableye-swing:Tackle']);
    });

    it("a Stall partner's swing lands after the foes'", async () => {
        const { engine, log } = loop({
            rounds: 1,
            ally: { ability: 'Stall', move: 'Tackle' },
            foes: [{ id: 'foe', move: 'Tackle', x: 3 }],
        });
        await engine.run();
        expect(log.filter(e => e.includes('-swing'))).toEqual(['foe-swing:Tackle', 'ally-swing:Tackle']);
    });

    it("Mycelium Might holds back a status move, never a damaging one", async () => {
        const status = loop({
            rounds: 1,
            foes: [
                { id: 'toedscool', ability: 'Mycelium Might', move: 'Spore', x: 2 },
                { id: 'rattata', move: 'Tackle', x: 4 },
            ],
        });
        await status.engine.run();
        expect(status.log.filter(e => e.includes('-swing'))).toEqual(['rattata-swing:Tackle', 'toedscool-swing:Spore']);
        const damaging = loop({
            rounds: 1,
            foes: [
                { id: 'toedscool', ability: 'Mycelium Might', move: 'Mega Drain', x: 2 },
                { id: 'rattata', move: 'Tackle', x: 4 },
            ],
        });
        await damaging.engine.run();
        expect(damaging.log.filter(e => e.includes('-swing'))).toEqual(['toedscool-swing:Mega Drain', 'rattata-swing:Tackle']);
    });
});
