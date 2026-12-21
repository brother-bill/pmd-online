import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../../shared/config/balance.config';
import { getMoveMechanics, getPMDMove } from '../../../../shared/lib/pokemon-data';
import { STATS_ROSE_STATUS_EFFECTS } from '../../../../shared/lib/pokemon-data/move-rules/status-chance';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { pushLogKeys } from '../../../../../testing/log-text';
import { PEER_ID, SHEET, partyStrikeWorld } from '../../../../../testing/party-strike.harness';
import { parseCombatSheet, parseFloorEvent } from '../../../multiplayer/lib/parse';
import type { CombatSheet, PeerSelfEffect } from '../../../multiplayer/lib/protocol';
import { DungeonStateManager } from '../dungeon-state';
import { resolveHostedStrike } from '../../scenes/host-strike';
import { combatSheetOf } from './combat-sheet';
import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { StatusEngine, hasStatus } from './status-engine';
import { TurnEngine } from './turn-engine';

/**
 * Alluring Voice and Burning Jealousy (doc 83 §3.11, doc 06 §3.11, #7114):
 * the status lands only on a target whose stats rose this turn.
 *
 * The dex writes each move's secondary as a bare 100% chance whose `onHit`
 * checks the target, which combat never runs, so both played as plain
 * damage. Now the mechanics read it as the status's secondary marked
 * `whenStatsRose`, every stage writer tells the turn engine of a raise
 * (`noteStageRaises`), and `applySecondaryEffects` lays the status only when
 * `statsRoseThisTurn` says so. The chance is still drawn on every landed hit,
 * so the seeded stream is the same whether the target rose or not.
 *
 * The strikes are the real `CombatResolver.resolve` with the gameplay RNG
 * pinned at 0.2: under every accuracy and both chances (Alluring Voice's 30%
 * cap, Burning Jealousy's 100%), over the critical rate. A real
 * `StatusEngine` with its own stream sits behind `applyStatusToEntity`.
 */

const PIN = 0.2;

function body(id: string, species: string, x: number, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 20);
    // No ability unless a test gives one: Shield Dust or Serene Grace would
    // move what this spec reads.
    stats.ability = undefined;
    stats.maxHp = stats.hp = 999;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: 'right',
        stats,
        statuses: [],
        moves: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

/**
 * A user at x 1 and a target at x 2, and a context that keeps the raise
 * record the way `TurnEngine` does: the turn each body's stats last rose.
 */
function board(target = body('target', 'Rattata', 2)) {
    const user = body('user', 'Meowth', 1, { isPlayer: true });
    const entities = [user, target];
    const engine = new StatusEngine(() => 0.5);
    const keys: string[] = [];
    const rose = new Map<string, number>();
    let turn = 1;
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => turn,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllEnemies: () => [target],
        getFloorBodies: () => entities,
        addMessage: pushLogKeys(keys),
        removeEntity: () => undefined,
        applyStatusToEntity: (who, status, source, data) => engine.apply(who, status, pushLogKeys(keys), source, data),
        noteStatsRose: entity => void rose.set(entity.id, turn),
        statsRoseThisTurn: entity => rose.get(entity.id) === turn,
    };
    return { user, target, context, keys, rose, nextTurn: () => void turn++ };
}

/** Resolve `moveName` from `attacker` with every draw pinned, counting the draws. */
function strike(attacker: DungeonEntity, moveName: string, context: TurnEngineContext): number {
    let draws = 0;
    setGameplayRng(() => {
        draws++;
        return PIN;
    });
    const results = CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
    expect(results.some(result => result.hit)).toBe(true);
    return draws;
}

const CASES = [
    { move: 'Alluring Voice', status: 'confusion' as const },
    { move: 'Burning Jealousy', status: 'burn' as const },
];

describe('Alluring Voice and Burning Jealousy: the mechanics', () => {
    it('reads each bare secondary as its status, laid only on a raised target', () => {
        expect(Object.keys(STATS_ROSE_STATUS_EFFECTS).sort()).toEqual(['alluringvoice', 'burningjealousy']);
        const [voice] = getMoveMechanics('Alluring Voice').effects;
        // Confusion costs turns, and EoS never had the move: doc 83 §4.1's cap.
        expect(voice).toMatchObject({
            lays: 'confusion',
            volatileStatus: 'confusion',
            whenStatsRose: true,
            chance: BALANCE.nonEosStatusChanceCap,
            dexChance: 100,
            source: 'rule',
        });
        const [jealousy] = getMoveMechanics('Burning Jealousy').effects;
        // A burn costs no turn, so the dex's 100% stands.
        expect(jealousy).toMatchObject({ lays: 'burn', status: 'brn', whenStatsRose: true, chance: 1, source: 'dex' });
        expect(getMoveMechanics('Alluring Voice').effects).toHaveLength(1);
        expect(getMoveMechanics('Burning Jealousy').effects).toHaveLength(1);
        for (const { move } of CASES) expect(getMoveMechanics(move).categories).toContain('status-chance');
        // Every other secondary is unconditional.
        expect(getMoveMechanics('Ember').effects.every(effect => !effect.whenStatsRose)).toBe(true);
    });

    it("gives Burning Jealousy its dex target, every adjacent foe, as the around-1 burst; Alluring Voice is sound's", () => {
        expect(getPMDMove('Burning Jealousy')).toMatchObject({ range: 'around-1', target: 'enemy' });
        // A damaging sound move is the Bug Buzz family's burst (`classifyMove`).
        expect(getPMDMove('Alluring Voice')).toMatchObject({ range: 'around-1', target: 'enemy' });
    });
});

describe('Alluring Voice and Burning Jealousy: the status', () => {
    for (const { move, status } of CASES) {
        it(`${move}: no ${status} on a target whose stats did not rise`, () => {
            const { user, target, context } = board();
            strike(user, move, context);
            expect(hasStatus(target, status)).toBe(false);
        });

        it(`${move}: ${status} on a target that raised its own stats earlier that turn`, () => {
            const { user, target, context } = board();
            strike(target, 'Swords Dance', context);
            expect(context.statsRoseThisTurn?.(target)).toBe(true);
            strike(user, move, context);
            expect(hasStatus(target, status)).toBe(true);
        });

        it(`${move}: no ${status} the turn after the raise`, () => {
            const { user, target, context, nextTurn } = board();
            strike(target, 'Swords Dance', context);
            nextTurn();
            strike(user, move, context);
            expect(hasStatus(target, status)).toBe(false);
        });

        it(`${move}: the same draws on a raised target as on one that did not rise`, () => {
            const plain = board();
            const raised = board();
            strike(raised.target, 'Swords Dance', raised.context);
            expect(strike(raised.user, move, raised.context)).toBe(strike(plain.user, move, plain.context));
            expect(hasStatus(raised.target, status)).toBe(true);
            expect(hasStatus(plain.target, status)).toBe(false);
        });
    }

    it('with no record in the context (a context with no turns), plays as plain damage', () => {
        const { user, target, context } = board();
        strike(target, 'Swords Dance', context);
        const bare: TurnEngineContext = { ...context, statsRoseThisTurn: undefined };
        strike(user, 'Burning Jealousy', bare);
        expect(hasStatus(target, 'burn')).toBe(false);
    });

    it('a raise the user lays on the target (Swagger) counts, and so does a drop answered by Defiant', () => {
        const swagger = board();
        strike(swagger.user, 'Swagger', swagger.context);
        expect(swagger.context.statsRoseThisTurn?.(swagger.target)).toBe(true);

        const defiant = board();
        defiant.target.stats.ability = 'Defiant';
        strike(defiant.user, 'Growl', defiant.context);
        expect(defiant.context.statsRoseThisTurn?.(defiant.target)).toBe(true);

        const growl = board();
        strike(growl.user, 'Growl', growl.context);
        expect(growl.context.statsRoseThisTurn?.(growl.target)).toBe(false);
    });

    it('Shield Dust says nothing when there was nothing to refuse', () => {
        const { user, target, context, keys } = board();
        target.stats.ability = 'Shield Dust';
        strike(user, 'Burning Jealousy', context);
        expect(keys).not.toContain('dungeon.log.ability.shield-dust');
    });
});

describe('what counts as a raise', () => {
    it('a replicated or item stage delta that landed upward, never a drop or one clamped at the top', () => {
        const { target, context } = board();
        CombatResolver.applyStatStageDeltas(target, { atk: -2 }, [], context);
        expect(context.statsRoseThisTurn?.(target)).toBe(false);
        target.stats.statStages.def = 20;
        CombatResolver.applyStatStageDeltas(target, { def: 2 }, [], context);
        expect(context.statsRoseThisTurn?.(target)).toBe(false);
        CombatResolver.applyStatStageDeltas(target, { spAtk: 2 }, [], context);
        expect(context.statsRoseThisTurn?.(target)).toBe(true);
    });

    it('Psych Up and a stage swap set stages rather than raise them, and are no raise', () => {
        const psych = board();
        psych.target.stats.statStages.atk = 16;
        strike(psych.user, 'Psych Up', psych.context);
        expect(psych.user.stats.statStages.atk).toBe(16);
        expect(psych.context.statsRoseThisTurn?.(psych.user)).toBe(false);

        const swap = board();
        swap.target.stats.statStages.atk = 16;
        strike(swap.user, 'Power Swap', swap.context);
        expect(swap.user.stats.statStages.atk).toBe(16);
        expect(swap.context.statsRoseThisTurn?.(swap.user)).toBe(false);
    });
});

/** A `TurnEngine` with `leader` as its player, on a turn counter the spec moves. */
function makeEngine(leader: DungeonEntity, others: DungeonEntity[]) {
    const grid = new EntityGrid();
    grid.add(leader);
    for (const other of others) grid.add(other);
    const logged: LogLine[] = [];
    let turn = 4;
    const store = {
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        syncEntities: vi.fn(),
        turnNumber: vi.fn(() => turn),
        phase: () => 'player',
    };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never, new DungeonStateManager());
    return { engine, nextTurn: () => void turn++ };
}

describe('the turn engine keeps whose stats rose', () => {
    it('a raise holds for the rest of its turn, and not the next', () => {
        const rattata = body('enemy-1', 'Rattata', 2);
        const h = makeEngine(body('player', 'Meowth', 1, { isPlayer: true }), [rattata]);
        expect(h.engine.statsRoseThisTurn(rattata)).toBe(false);
        h.engine.noteStatsRose(rattata);
        expect(h.engine.statsRoseThisTurn(rattata)).toBe(true);
        h.nextTurn();
        expect(h.engine.statsRoseThisTurn(rattata)).toBe(false);
    });

    it('a stage raise resolved through the engine is noted on it', () => {
        const rattata = body('enemy-1', 'Rattata', 2);
        const h = makeEngine(body('player', 'Meowth', 1, { isPlayer: true }), [rattata]);
        CombatResolver.applyStatStageDeltas(rattata, { atk: 2 }, [], h.engine);
        expect(h.engine.statsRoseThisTurn(rattata)).toBe(true);
    });
});

describe('a party member raised on its own game (doc 55)', () => {
    it("rides the strike's sheet only when true, and survives the parse", () => {
        const member = body('player', 'Meowth', 1, { isPlayer: true });
        expect(combatSheetOf(member)).not.toHaveProperty('statsRose');
        expect(combatSheetOf(member, { statsRose: false })).not.toHaveProperty('statsRose');
        const sheet = combatSheetOf(member, { statsRose: true });
        expect(sheet.statsRose).toBe(true);
        expect(parseCombatSheet(JSON.parse(JSON.stringify(sheet)))?.statsRose).toBe(true);
        expect(parseCombatSheet({ ...sheet, statsRose: 'yes' })).toBeNull();
    });

    it("is noted on the floor host's engine against the mirror when the sheet says so", () => {
        for (const statsRose of [true, undefined]) {
            const world = partyStrikeWorld();
            const noted: string[] = [];
            const engine: TurnEngineContext = { ...world.ctx, noteStatsRose: entity => void noted.push(entity.id) };
            const outcome = resolveHostedStrike(
                {
                    engine,
                    floorSeed: 1,
                    localPeerId: 'aaa-host',
                    runCap: undefined,
                    sharedPos: () => ({ ...world.mirror.position }),
                    mirrorAt: () => world.mirror,
                    bystanders: () => [],
                    note: () => undefined,
                },
                PEER_ID,
                1,
                { kind: 'strike', direction: 'right', sheet: { ...SHEET, ...(statsRose ? { statsRose } : {}) }, hitDelayMs: 0, animMs: 0 },
            );
            expect(typeof outcome).not.toBe('string');
            expect(noted).toEqual(statsRose ? [world.mirror.id] : []);
        }
    });
});

describe('a party member that copies or steals stages (doc 55, doc 83 §3.11)', () => {
    const MOVES = ['Psych Up', 'Spectral Thief', 'Swords Dance', 'Take Down'];

    /** The floor host resolves the member's `moveName` against a Rattata on +3 Attack. */
    function hosted(moveName: string) {
        const sheet: CombatSheet = { ...SHEET, moves: MOVES, moveLinks: [false, false, false] };
        const world = partyStrikeWorld(sheet);
        world.enemies[0].stats.statStages.atk = 16;
        const noted: string[] = [];
        const engine: TurnEngineContext = { ...world.ctx, noteStatsRose: entity => void noted.push(entity.id) };
        setGameplayRng(() => PIN);
        const outcome = resolveHostedStrike(
            {
                engine,
                floorSeed: 1,
                localPeerId: 'aaa-host',
                runCap: undefined,
                sharedPos: () => ({ ...world.mirror.position }),
                mirrorAt: () => world.mirror,
                bystanders: () => [],
                note: () => undefined,
            },
            PEER_ID,
            1,
            { kind: 'strike', direction: 'right', moveName, sheet, hitDelayMs: 0, animMs: 0 },
        );
        if (typeof outcome === 'string') throw new Error(`refused: ${outcome}`);
        return { self: outcome.self ?? {}, noted, mirror: world.mirror };
    }

    /** The member's own engine applies `self` to its leader: does its next sheet say it rose? */
    function ownerAfter(self: PeerSelfEffect) {
        const leader = body('player', 'Pikachu', 1, { isPlayer: true });
        const { engine } = makeEngine(leader, []);
        engine.applyOwnStrikeSelf(onTheWire(self)!);
        const rose = engine.statsRoseThisTurn(leader);
        return { leader, rose, sheet: combatSheetOf(leader, { statsRose: rose }) };
    }

    /** `self` the way the owner gets it: in a `strikeResolved`, over the wire and through the parse. */
    function onTheWire(self: unknown): PeerSelfEffect | null {
        const event = {
            seq: 1,
            floor: 1,
            body: {
                kind: 'strikeResolved',
                peerId: PEER_ID,
                seq: 1,
                moveName: 'Psych Up',
                direction: 'right',
                at: { x: 2, y: 2 },
                strikes: [],
                self,
                log: [],
            },
        };
        const parsed = parseFloorEvent(JSON.parse(JSON.stringify(event)));
        if (!parsed) return null;
        if (parsed.body.kind !== 'strikeResolved') throw new Error('unreachable');
        return parsed.body.self ?? {};
    }

    for (const move of ['Psych Up', 'Spectral Thief']) {
        it(`${move}: the stages come home, and neither side counts them as a raise`, () => {
            const { self, noted, mirror } = hosted(move);
            expect(mirror.stats.statStages.atk).toBe(16);
            expect(self.boosts).toEqual(expect.objectContaining({ atk: 6 }));
            expect(self).not.toHaveProperty('statsRose');
            expect(noted).toEqual([]);

            const owner = ownerAfter(self);
            expect(owner.leader.stats.statStages.atk).toBe(16);
            expect(owner.rose).toBe(false);
            expect(owner.sheet).not.toHaveProperty('statsRose');
        });
    }

    it('a raise the host noted on the mirror (Swords Dance) is said, and the owner records it too', () => {
        const { self, noted, mirror } = hosted('Swords Dance');
        expect(noted).toEqual([mirror.id]);
        expect(self.statsRose).toBe(true);
        const owner = ownerAfter(self);
        expect(owner.rose).toBe(true);
        expect(owner.sheet.statsRose).toBe(true);
    });

    it("a host built before the flag sends boosts alone: the owner records nothing, the host's own record has it", () => {
        expect(ownerAfter({ boosts: { atk: 4 } }).rose).toBe(false);
    });

    it('the flag survives the parse only as true', () => {
        expect(onTheWire({ boosts: { atk: 2 }, statsRose: true })?.statsRose).toBe(true);
        expect(onTheWire({ boosts: { atk: 2 } })).not.toHaveProperty('statsRose');
        expect(onTheWire({ statsRose: 'yes' })).toBeNull();
    });
});

