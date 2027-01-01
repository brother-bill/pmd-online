import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import type { AllyTactic } from './ally-tactics';
import { highestStrike } from './ally-move-scoring';
import { CombatResolver } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { PPTracker } from './pp-tracker';
import { allyHoldsForBond, leavesBondedFoe } from './spare-bonded-foe';
import { TurnEngine } from './turn-engine';

/**
 * Partners leave a foe alone while its Destiny Bond would pass a knockout on
 * to a teammate (owner 2027-01-01), on a real engine: the real AI, the real
 * damage, the real order of a partner phase. One open room, 9 by 7.
 */

const WIDTH = 9;
const HEIGHT = 7;
const onFloor = (pos: GridPosition) => pos.x >= 0 && pos.x < WIDTH && pos.y >= 0 && pos.y < HEIGHT;

function body(id: string, at: GridPosition, over: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(over.speciesName ?? 'Bulbasaur', 20);
    stats.ability = 'Synchronize';
    delete stats.secondAbility;
    stats.maxHp = stats.hp = 900;
    const self: DungeonEntity = {
        id,
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { ...at },
        direction: 'right',
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: (context: Parameters<DungeonEntity['waitForAction']>[0]) =>
            Promise.resolve(EnemyAI.decide(self, context)),
        executeAction: vi.fn((action: EntityAction) => {
            if (action.direction) self.direction = action.direction;
            return Promise.resolve();
        }),
        destroy: vi.fn(),
        ...over,
    } as unknown as DungeonEntity;
    return self;
}

interface BoardOptions {
    /** The partners, the first at (4,3), the second at (6,3). */
    partners?: Partial<DungeonEntity>[];
    /** The foes, `enemy-0` first. By default one at (5,3), between the two. */
    foes?: GridPosition[];
    /** Every partner's standing order. */
    tactic?: AllyTactic;
}

function board(opts: BoardOptions = {}) {
    const store = {
        inventory: () => [],
        currentWeather: () => null,
        turnNumber: () => 1,
        floorNumber: () => 1,
        phase: () => 'ally',
        setPhase: vi.fn(),
        addMessage: vi.fn(),
        addDamageTrace: vi.fn(),
        syncEntities: vi.fn(),
        dungeonActive: () => true,
        isAllyMoveOff: () => false,
        allyTacticFor: () => opts.tactic,
    };
    const grid = new EntityGrid();
    const leader = body('player', { x: 4, y: 4 }, { isPlayer: true });
    const spots = [{ x: 4, y: 3 }, { x: 6, y: 3 }];
    const partners = (opts.partners ?? [{}]).map((over, i) => body(`partner-${i}`, spots[i], { isAlly: true, ...over }));
    const foes = (opts.foes ?? [{ x: 5, y: 3 }]).map((at, i) => body(`enemy-${i}`, at, { speciesName: 'Rattata' }));
    for (const one of [leader, ...partners, ...foes]) grid.add(one);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: (x: number, y: number) => (onFloor({ x, y }) ? { type: 2, roomIndex: 0 } : null) } as never,
        leader as never,
        { getTileStateAt: () => undefined, getStairLocations: () => [], getTrapLocations: () => [], hasBuriedItemAt: () => false } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(onFloor);
    engine.setEnemies(foes);
    const internal = engine as unknown as {
        running: boolean;
        ppTracker: PPTracker;
        tileHandler: { checkTile(): unknown };
        castableChainFor(action: EntityAction, entity: DungeonEntity): string[];
        performLinkedEntityAttack(entity: DungeonEntity, action: EntityAction): Promise<void>;
        processEntity(entity: DungeonEntity, opts?: object): Promise<void>;
    };
    internal.running = true;
    vi.spyOn(internal.tileHandler, 'checkTile').mockReturnValue({ type: 'none' });
    for (const one of [leader, ...partners, ...foes]) internal.ppTracker.initEntity(one.id, one.moves);

    return {
        engine, internal, leader, partners, foes, store,
        decide: (who = partners[0]) => EnemyAI.decide(who, engine),
        pp: (who: DungeonEntity) => internal.ppTracker.getMoveSlotsForEntity(who.id)!.map(slot => slot.currentPp),
        attacks: (who: DungeonEntity) =>
            vi.mocked(who.executeAction).mock.calls.map(([action]) => action as EntityAction).filter(a => a.type === 'attack'),
        /** A partner phase: everyone decides, then the swings land one by one. */
        phase: async () => {
            const queue: (() => Promise<void>)[] = [];
            for (const who of partners) {
                await internal.processEntity(who, {
                    deferMoveAnim: () => undefined,
                    deferAttack: (run: () => Promise<void>) => queue.push(run),
                });
            }
            for (const run of queue) await run();
        },
    };
}

/** `foe` has laid its Destiny Bond on `holder`, who has `hp` left. */
function bond(foe: DungeonEntity, holder: DungeonEntity, hp: number): void {
    holder.stats.hp = hp;
    holder.statuses = [{ type: 'destinyBond', turnsLeft: BALANCE.destinyBondTurns, data: { sourceId: foe.id } }];
}

const aimsAt = (who: DungeonEntity, action: EntityAction, foe: DungeonEntity) =>
    action.type === 'attack' &&
    chebyshev(who.position, foe.position) === 1 &&
    action.direction === (foe.position.x > who.position.x ? 'right' : 'left');

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => {
    resetGameplayRng();
    vi.restoreAllMocks();
});

describe('a foe whose Destiny Bond would pass on a knockout', () => {
    it('is left alone from the HP the hardest hit could take, and fought one HP above it', () => {
        const b = board();
        const [partner] = b.partners;
        const most = Math.max(highestStrike(partner, b.foes[0], 'Tackle', b.engine), highestStrike(partner, b.foes[0], undefined, b.engine));
        expect(most).toBeGreaterThan(1);

        bond(b.foes[0], b.leader, most);
        expect(b.decide()).toEqual({ type: 'wait' });

        bond(b.foes[0], b.leader, most + 1);
        expect(aimsAt(partner, b.decide(), b.foes[0])).toBe(true);
    });

    it('is left alone whoever on the team is linked: a partner, the striker itself, an escort', () => {
        const b = board({ partners: [{}, {}] });
        const [partner, other] = b.partners;
        for (const linked of [other, partner]) {
            bond(b.foes[0], linked, 1);
            expect(b.decide(), linked.id).toMatchObject({ type: expect.stringMatching(/wait|move/) });
            linked.statuses = [];
            linked.stats.hp = 900;
        }
        const escort = board({ partners: [{ id: 'escort-client' }] });
        bond(escort.foes[0], escort.partners[0], 1);
        expect(leavesBondedFoe(escort.partners[0], escort.foes[0], escort.engine)).toBe(true);
    });

    it('is passed over for another foe, a nearer one included', () => {
        const b = board({ foes: [{ x: 5, y: 3 }, { x: 3, y: 3 }] });
        bond(b.foes[0], b.leader, 1);
        expect(aimsAt(b.partners[0], b.decide(), b.foes[1])).toBe(true);
        bond(b.foes[1], b.leader, 1);
        expect(aimsAt(b.partners[0], b.decide(), b.foes[0])).toBe(true);
    });

    it('is never caught by an area move aimed at another', () => {
        const at = { foes: [{ x: 5, y: 3 }, { x: 3, y: 3 }], partners: [{ moves: ['Blizzard'] }] };
        const free = board(at);
        expect(free.decide().moveName).toBe('Blizzard');
        const b = board(at);
        bond(b.foes[0], b.leader, 1);
        const action = b.decide();
        expect(action.moveName).toBeUndefined();
        expect(aimsAt(b.partners[0], action, b.foes[1])).toBe(true);
    });

    it('draws the partner back to the leader, and is not hunted once out of sight', () => {
        const b = board({ tactic: 'go-after-foes', foes: [{ x: 8, y: 3 }] });
        const [partner] = b.partners;
        partner.position = { x: 7, y: 3 };
        bond(b.foes[0], b.leader, 1);
        const back = b.decide();
        expect(back.type).toBe('move');
        expect(chebyshev(back.targetPosition!, b.leader.position)).toBeLessThan(chebyshev(partner.position, b.leader.position));
        expect((partner as { lastKnownPlayerPos?: GridPosition }).lastKnownPlayerPos).toBeUndefined();
    });

    it('does not keep a partner from healing the hurt leader', () => {
        const b = board({ partners: [{ moves: ['Tackle', 'Life Dew'] }] });
        bond(b.foes[0], b.leader, 1);
        expect(b.decide()).toMatchObject({ type: 'attack', moveName: 'Life Dew' });
    });

    it('is the leader’s to hit: nothing holds the player’s own attack, a wild’s or a mirror’s', () => {
        const b = board();
        bond(b.foes[0], b.leader, 1);
        expect(allyHoldsForBond(b.partners[0], 'Tackle', 'right', b.engine)).toBe(true);
        expect(allyHoldsForBond(b.leader, 'Tackle', 'right', b.engine)).toBe(false);
        const mirror = Object.assign(b.partners[0], { isRemotePeer: true });
        expect(allyHoldsForBond(mirror, 'Tackle', 'right', b.engine)).toBe(false);
    });

    it('is fought again once the link is gone', () => {
        const b = board();
        bond(b.foes[0], b.leader, 1);
        expect(b.decide().type).toBe('wait');
        b.leader.statuses = [];
        expect(aimsAt(b.partners[0], b.decide(), b.foes[0])).toBe(true);
    });
});

describe('asked again as each swing comes', () => {
    it('the second partner stands down when the first one’s blow has left the leader too low', async () => {
        const b = board({ partners: [{}, {}] });
        const [first, second] = b.partners;
        const most = highestStrike(first, b.foes[0], 'Tackle', b.engine);
        // Safe for either one of them, not for both.
        bond(b.foes[0], b.leader, most + 1);
        const before = b.pp(second);

        await b.phase();

        expect(b.attacks(first)).toHaveLength(1);
        expect(b.leader.stats.hp).toBeGreaterThan(0);
        expect(b.leader.stats.hp).toBeLessThan(most + 1);
        expect(b.attacks(second)).toEqual([]);
        expect(b.pp(second)).toEqual(before);
    });

    it('a linked chain stops before the link that could knock the leader out', async () => {
        const b = board({ partners: [{ moves: ['Tackle', 'Vine Whip'] }] });
        const [partner] = b.partners;
        vi.spyOn(b.internal, 'castableChainFor').mockReturnValue(['Tackle', 'Vine Whip']);
        const most = Math.max(...partner.moves.map(move => highestStrike(partner, b.foes[0], move, b.engine)));
        bond(b.foes[0], b.leader, most + 1);

        await b.internal.performLinkedEntityAttack(partner, { type: 'attack', direction: 'right', moveName: 'Tackle' });

        expect(b.attacks(partner).map(action => action.moveName)).toEqual(['Tackle']);
        expect(b.leader.stats.hp).toBeGreaterThan(0);
    });
});

describe('the hardest a move can hit', () => {
    const MOVES = ['Tackle', 'Slash', 'Double Kick', 'Triple Kick', 'Fury Swipes', 'Magnitude', 'Psywave', 'False Swipe', undefined];

    it.each(MOVES)('%s: no roll, critical or count passes on more, and some use comes close', moveName => {
        const b = board({ partners: [{ moves: moveName ? [moveName] : ['Tackle'] }] });
        const [partner] = b.partners;
        const [foe] = b.foes;
        for (const foeHp of [900, 12]) {
            foe.stats.hp = foeHp;
            const most = highestStrike(partner, foe, moveName, b.engine);
            let seen = 0;
            // Only the share: Magnitude shakes the leader himself as well.
            let shared = 0;
            vi.spyOn(b.engine, 'recordFatalDamage').mockImplementation((_, cause) => {
                if (cause.move === 'Destiny Bond') shared += cause.damage ?? 0;
            });
            for (let seed = 1; seed <= 400; seed++) {
                foe.stats.hp = foeHp;
                bond(foe, b.leader, 100_000);
                shared = 0;
                setGameplayRng(mulberry32(seed));
                CombatResolver.resolve(partner, { type: 'attack', moveName, direction: 'right' }, b.engine);
                seen = Math.max(seen, shared);
            }
            expect(seen, `at ${foeHp} HP`).toBeLessThanOrEqual(most);
            expect(seen, `at ${foeHp} HP`).toBeGreaterThan(most * 0.6);
        }
    });

    it('cannot bound a move only the resolver works out, so the foe is left alone by it', () => {
        const b = board();
        expect(highestStrike(b.partners[0], b.foes[0], 'Comeuppance', b.engine)).toBe(Infinity);
        bond(b.foes[0], b.leader, 900);
        expect(leavesBondedFoe(b.partners[0], b.foes[0], b.engine)).toBe(false);
        expect(leavesBondedFoe(b.partners[0], b.foes[0], b.engine, 'Comeuppance')).toBe(true);
    });

    it('a Fling is held wherever the foe stands, since it may be the one struck', () => {
        const b = board({ foes: [{ x: 5, y: 3 }, { x: 8, y: 5 }] });
        bond(b.foes[1], b.leader, BALANCE.flingDamage);
        expect(allyHoldsForBond(b.partners[0], 'Fling', 'right', b.engine)).toBe(true);
        bond(b.foes[1], b.leader, 899);
        expect(allyHoldsForBond(b.partners[0], 'Fling', 'right', b.engine)).toBe(false);
    });
});
