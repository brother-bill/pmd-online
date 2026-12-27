import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { mulberry32 } from '@singularity/pmd-contracts';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Player report 2026-12-26: one partner fells a foe, and the other, which had
 * already picked a move for it, uses the move anyway and wastes the PP.
 *
 * Partners all decide first, and their swings then land one at a time. These
 * drive that order for real: `processEntity` with its attack queued, the real
 * AI, the real PP, and the queued swing run once the board has changed.
 */

const SIZE = 7;
const onFloor = (pos: GridPosition) => pos.x >= 0 && pos.x < SIZE && pos.y >= 0 && pos.y < SIZE;

function body(id: string, at: GridPosition, over: Partial<DungeonEntity> = {}): DungeonEntity {
    const self: DungeonEntity = {
        id,
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { ...at },
        direction: 'right',
        stats: createEntityStats('Bulbasaur', 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: (context: Parameters<DungeonEntity['waitForAction']>[0]) =>
            Promise.resolve(EnemyAI.decide(self, context)),
        // As `EnemyEntity` does: it turns to where the action is aimed
        executeAction: vi.fn((action: EntityAction) => {
            if (action.direction) self.direction = action.direction;
            return Promise.resolve();
        }),
        destroy: vi.fn(),
        ...over,
    } as unknown as DungeonEntity;
    return self;
}

function board(opts: { foes: GridPosition[]; partners?: Partial<DungeonEntity>[]; partnerIds?: string[] }) {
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
        allyTacticFor: () => undefined,
    };
    const grid = new EntityGrid();
    const leader = body('player', { x: 3, y: 5 }, { isPlayer: true, isAlly: true });
    // One on each side of the first foe, which stands at 3,3 between them
    const spots = [{ x: 2, y: 3 }, { x: 4, y: 3 }];
    const partners = (opts.partners ?? [{}, {}]).map((over, i) =>
        body(opts.partnerIds?.[i] ?? `partner-${i}`, spots[i], { isAlly: true, ...over }));
    const foes = opts.foes.map((at, i) => {
        const foe = body(`enemy-${i}`, at, { speciesName: 'Rattata' });
        foe.stats = createEntityStats('Rattata', 40);
        return foe;
    });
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
        leaderWalkedSinceAllies: boolean;
        tileHandler: { checkTile(): unknown };
        delayMs(ms: number): Promise<void>;
        processEntity(entity: DungeonEntity, opts?: object): Promise<void>;
    };
    internal.running = true;
    vi.spyOn(internal.tileHandler, 'checkTile').mockReturnValue({ type: 'none' });
    for (const one of [...partners, ...foes]) internal.ppTracker.initEntity(one.id, one.moves);
    const pp = (who: DungeonEntity) => internal.ppTracker.getMoveSlotsForEntity(who.id)!.map(slot => slot.currentPp);
    /** `who` decides now; what comes back is its queued swing. */
    const decide = async (who: DungeonEntity): Promise<() => Promise<void>> => {
        const queue: (() => Promise<void>)[] = [];
        await internal.processEntity(who, {
            deferMoveAnim: () => undefined,
            deferAttack: (run: () => Promise<void>) => queue.push(run),
        });
        expect(queue, `${who.id} chose an attack`).toHaveLength(1);
        return queue[0];
    };
    const played = (who: DungeonEntity) => vi.mocked(who.executeAction).mock.calls.map(([action]) => action as EntityAction);
    return { engine, internal, leader, partners, foes, pp, decide, played, store };
}

afterEach(() => resetGameplayRng());

describe('a partner whose target is gone when its swing comes', () => {
    it('spends no PP and swings at nothing when a teammate has felled the only foe', async () => {
        setGameplayRng(() => 0.5);
        const b = board({ foes: [{ x: 3, y: 3 }] });
        const [first, second] = b.partners;
        b.foes[0].stats.hp = 1;
        const swings = [await b.decide(first), await b.decide(second)];
        const before = b.pp(second);

        for (const swing of swings) await swing();

        expect(b.foes[0].stats.hp).toBeLessThanOrEqual(0);
        expect(b.pp(second)).toEqual(before);
        expect(b.played(second).filter(action => action.type === 'attack')).toEqual([]);
    });

    it('strikes another foe it can reach, and pays for that one cast', async () => {
        setGameplayRng(() => 0.5);
        const b = board({ foes: [{ x: 3, y: 3 }, { x: 5, y: 3 }] });
        const [first, second] = b.partners;
        b.foes[0].stats.hp = 1;
        // Held to the first foe for its first choice, whichever the AI would have scored higher
        const own = second.waitForAction;
        second.waitForAction = () => {
            second.waitForAction = own;
            return Promise.resolve<EntityAction>({ type: 'attack', direction: 'left', moveName: 'Tackle' });
        };
        const swings = [await b.decide(first), await b.decide(second)];
        const [ppBefore] = b.pp(second);
        const foeHp = b.foes[1].stats.hp;

        for (const swing of swings) await swing();

        expect(b.foes[1].stats.hp).toBeLessThan(foeHp);
        const attacks = b.played(second).filter(action => action.type === 'attack');
        expect(attacks.map(action => action.direction)).toEqual(['right']);
        expect(b.pp(second)[0]).toBe(ppBefore - (attacks[0].moveName ? 1 : 0));
    });

    it('takes its step at once when it chooses one, on the board and not only on screen', async () => {
        setGameplayRng(() => 0.5);
        const b = board({ foes: [{ x: 3, y: 3 }] });
        const [, second] = b.partners;
        const swing = await b.decide(second);
        b.engine.removeEntity(b.foes[0]);
        second.waitForAction = () =>
            Promise.resolve<EntityAction>({ type: 'move', direction: 'down', targetPosition: { x: 4, y: 4 } });

        await swing();

        expect(second.position).toEqual({ x: 4, y: 4 });
        expect(b.engine.getEntityAt({ x: 4, y: 4 })).toBe(second);
        expect(b.engine.getEntityAt({ x: 4, y: 3 })).toBeUndefined();
    });

    // A guest's own partner: the foe leaves its board on the host's word, not by a blow struck here.
    it('spends no PP when the foe left the board some other way, a teammate player\'s kill included', async () => {
        setGameplayRng(() => 0.5);
        const b = board({ foes: [{ x: 3, y: 3 }] });
        const [, second] = b.partners;
        const swing = await b.decide(second);
        const before = b.pp(second);
        b.engine.removeEntity(b.foes[0], { keepBody: true });

        await swing();

        expect(b.pp(second)).toEqual(before);
        expect(b.played(second).filter(action => action.type === 'attack')).toEqual([]);
    });

    // The one ally a floor host plays for everybody: its second choice goes out like its first would have.
    it('tells the party of the step a shared escort takes instead', async () => {
        setGameplayRng(() => 0.5);
        const b = board({ foes: [{ x: 3, y: 3 }], partnerIds: ['partner-0', 'escort-job'] });
        const [, escort] = b.partners;
        const onEscortMoved = vi.fn();
        b.engine.onEscortMoved = onEscortMoved;
        const swing = await b.decide(escort);
        b.engine.removeEntity(b.foes[0]);
        escort.waitForAction = () =>
            Promise.resolve<EntityAction>({ type: 'move', direction: 'down', targetPosition: { x: 4, y: 4 } });

        await swing();

        expect(onEscortMoved).toHaveBeenCalledExactlyOnceWith(escort, { x: 4, y: 4 }, 'down');
    });

    it('is told the leader walked, as it was when it first chose', async () => {
        setGameplayRng(() => 0.5);
        const b = board({ foes: [{ x: 3, y: 3 }] });
        const [, second] = b.partners;
        b.internal.leaderWalkedSinceAllies = true;
        const swing = await b.decide(second);
        b.internal.leaderWalkedSinceAllies = false; // the round's own clear, after everyone decided
        b.engine.removeEntity(b.foes[0]);
        let told: boolean | undefined;
        second.waitForAction = context => {
            told = context.leaderWalked?.();
            return Promise.resolve<EntityAction>({ type: 'wait' });
        };

        await swing();

        expect(told).toBe(true);
        expect(b.engine.leaderWalked()).toBe(false);
    });
});

describe('a partner whose choice still stands', () => {
    it.each<[string, EntityAction]>([
        ['a move that never needed a foe', { type: 'attack', direction: 'left', moveName: 'Swords Dance' }],
        ['a two-turn release, whose charge is paid', { type: 'attack', direction: 'left', moveName: 'Tackle', chargedRelease: true }],
    ])('is not asked again: %s', async (_what, action) => {
        setGameplayRng(() => 0.5);
        const b = board({ foes: [{ x: 3, y: 3 }], partners: [{}, { moves: ['Tackle', 'Swords Dance'] }] });
        const [, second] = b.partners;
        second.waitForAction = vi.fn(() => Promise.resolve(action));
        const swing = await b.decide(second);
        b.engine.removeEntity(b.foes[0]);

        await swing();

        expect(second.waitForAction).toHaveBeenCalledOnce();
        expect(b.played(second).map(({ moveName }) => moveName)).toEqual([action.moveName]);
    });

    // Seeded runs: only a turn that would have been wasted is any different.
    it('draws the same rolls and lands the same blows as before the question was asked', async () => {
        const play = async (ask: boolean) => {
            const roll = mulberry32(0xc0ffee);
            let draws = 0;
            setGameplayRng(() => (draws++, roll()));
            const b = board({ foes: [{ x: 3, y: 3 }] });
            if (!ask) vi.spyOn(b.internal as unknown as { aimedAtFoe(): boolean }, 'aimedAtFoe').mockReturnValue(false);
            for (let round = 0; round < 3; round++) {
                const swings = [await b.decide(b.partners[0]), await b.decide(b.partners[1])];
                for (const swing of swings) await swing();
            }
            return { draws, foeHp: b.foes[0].stats.hp, pp: b.partners.map(b.pp) };
        };
        const asked = await play(true);
        expect(asked.foeHp).toBeGreaterThan(0);
        expect(asked).toEqual(await play(false));
    });
});
