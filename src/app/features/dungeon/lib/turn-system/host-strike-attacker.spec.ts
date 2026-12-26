import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine, type HostStrikeRequest, type HostStrikeTicket } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { AppEvents, EventBus } from '../../../../shared/events';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';

/**
 * The attacker's own turn on a host-combat floor (doc 55 §4.4, ticket 7),
 * driven through the engine's real host-strike branch. What is pinned is
 * the split the owner asked for: the leader's own decisions (PP, a refused
 * cast) are made here at decision time, the `strike` leaves at once with
 * the leader's body, the swing's particles play at its hit frame along the
 * tiles the move reaches — and nothing is rolled, nothing is numbered and
 * no enemy HP moves until the floor host answers.
 */

const HIT_MS = 300;
const ANIM_MS = 700;

function makeStore() {
    const lines: string[] = [];
    return {
        lines,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        addMessage: vi.fn((key: string | LogLine) => void lines.push(typeof key === 'string' ? key : key.key)),
        syncEntities: vi.fn(),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        turnNumber: () => 1,
        addDamageTrace: vi.fn(),
        allyTacticFor: () => 'together',
    };
}

function makeAdapter(moves: string[]) {
    return {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 20),
        moves,
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        lockInput: vi.fn(),
        playDamageFlash: vi.fn(() => Promise.resolve()),
        getAttackHitDelayMs: () => HIT_MS,
        getAttackAnimMs: () => ANIM_MS,
        /** The swing the prompt started: it ends when its animation does. */
        executeAction: () => new Promise<void>(resolve => setTimeout(resolve, ANIM_MS)),
        destroy: vi.fn(),
    };
}

function makeEnemy(): DungeonEntity {
    return {
        id: 'enemy-1',
        speciesName: 'Wingull',
        pokemonId: '0278',
        position: { x: 1, y: 2 },
        direction: 'up',
        stats: createEntityStats('Wingull', 7),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

const OPEN_FLOOR = { getTileAt: () => ({ type: 1 }) };

function harness(moves = ['Ember', 'Thunder Shock'], links: boolean[] = [false]) {
    const store = makeStore();
    const grid = new EntityGrid();
    const adapter = makeAdapter(moves);
    const enemy = makeEnemy();
    const engine = new TurnEngine(store as never, grid, OPEN_FLOOR as never, adapter as never, {} as never);
    engine.setMoveLinks(adapter.id, links);
    grid.add(enemy);
    const internals = engine as never as {
        ppTracker: PPTracker;
        running: boolean;
        enemies: DungeonEntity[];
        executeHostStrike(
            action: EntityAction,
            send: (strike: HostStrikeRequest) => HostStrikeTicket | null,
        ): Promise<boolean>;
    };
    internals.ppTracker.initEntity(adapter.id, moves);
    internals.enemies = [enemy];
    internals.running = true;

    const requests: HostStrikeRequest[] = [];
    let settle: (landed: boolean) => void = () => undefined;
    const send = vi.fn((request: HostStrikeRequest): HostStrikeTicket | null => {
        requests.push(request);
        return { settled: new Promise<boolean>(resolve => (settle = resolve)), swungTo: () => undefined };
    });
    const ppOf = (move: string) =>
        internals.ppTracker.getMoveSlotsForEntity('player')!.find(slot => slot.name === move)!.currentPp;
    const maxPpOf = (move: string) =>
        internals.ppTracker.getMoveSlotsForEntity('player')!.find(slot => slot.name === move)!.maxPp;
    return {
        engine,
        store,
        adapter,
        enemy,
        requests,
        send,
        ppOf,
        maxPpOf,
        pp: internals.ppTracker,
        answer: (landed: boolean) => settle(landed),
        strike: (action: EntityAction, sender = send) => internals.executeHostStrike(action, sender),
    };
}

/** Everything the strike put on the bus, by kind, with the fake clock's time. */
function busLog(): { at: number; event: string; data: unknown }[] {
    const seen: { at: number; event: string; data: unknown }[] = [];
    vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, data: unknown) => {
        seen.push({ at: Date.now(), event, data });
        return true;
    }) as never);
    return seen;
}

describe("the attacker's turn on a host-combat floor (doc 55 §4.4)", () => {
    let draws = 0;

    beforeEach(() => {
        vi.useFakeTimers({ now: 0 });
        draws = 0;
        setGameplayRng(() => {
            draws++;
            return 0.5;
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        resetGameplayRng();
    });

    it('sends the strike at decision, then shows particles at the hit frame and nothing else', async () => {
        const h = harness();
        const seen = busLog();
        const hpBefore = h.enemy.stats.hp;
        const done = h.strike({ type: 'attack', moveName: 'Ember', direction: 'down' });

        // At decision: the strike is on its way, with the leader's body.
        expect(h.send).toHaveBeenCalledOnce();
        const [request] = h.requests;
        expect(request.action).toMatchObject({ type: 'attack', moveName: 'Ember', direction: 'down' });
        expect(request.sheet).toMatchObject({ species: 'Pikachu', level: 20, moves: ['Ember', 'Thunder Shock'] });
        expect(request).toMatchObject({ hitDelayMs: HIT_MS, animMs: ANIM_MS, deferred: false });
        expect(request.vfx).toEqual([
            expect.objectContaining({ attacker: { x: 1, y: 1 }, target: { x: 1, y: 2 } }),
        ]);
        // PP is the owner's, spent now.
        expect(h.ppOf('Ember')).toBe(h.maxPpOf('Ember') - 1);

        await vi.advanceTimersByTimeAsync(HIT_MS - 1);
        expect(seen).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        // The hit frame: the predicted particles, and only them.
        expect(seen.map(entry => entry.event)).toContain(AppEvents.PLAY_PARTICLE);
        expect(seen.every(entry => entry.at === HIT_MS)).toBe(true);
        expect(seen.map(entry => entry.event)).not.toContain(AppEvents.ENTITY_DAMAGED);
        expect(seen.map(entry => entry.event)).not.toContain(AppEvents.PLAY_BATTLE_SFX);
        expect(h.enemy.stats.hp).toBe(hpBefore);
        // No roll was made on this screen: accuracy, damage, crit are the host's.
        expect(draws).toBe(0);

        // The turn ends when the answer is drawn and the swing is over.
        let ended: boolean | undefined;
        void done.then(onWire => (ended = onWire));
        await vi.advanceTimersByTimeAsync(ANIM_MS * 2);
        expect(ended).toBeUndefined();
        h.answer(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(ended).toBe(true);
        expect(h.enemy.stats.hp).toBe(hpBefore);
    });

    it('spends PP for every move of a linked chain at decision, and sends the chain as one strike', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [true]);
        void h.strike({ type: 'attack', moveName: 'Ember', direction: 'down' });
        expect(h.send).toHaveBeenCalledOnce();
        expect(h.ppOf('Ember')).toBe(h.maxPpOf('Ember') - 1);
        expect(h.ppOf('Thunder Shock')).toBe(h.maxPpOf('Thunder Shock') - 1);
        expect(h.requests[0].sheet.moveLinks).toEqual([true]);
        h.answer(true);
        await vi.advanceTimersByTimeAsync(ANIM_MS);
    });

    describe('a linked chain says which of its moves were paid for', () => {
        const CHAIN = ['Ember', 'Thunder Shock', 'Growl'];
        const belly = (h: ReturnType<typeof harness>) =>
            (h.engine as never as { linkedChainCast: number }).linkedChainCast;

        async function cast(h: ReturnType<typeof harness>, action: Partial<EntityAction> = {}) {
            void h.strike({ type: 'attack', moveName: 'Ember', direction: 'down', ...action });
            h.answer(true);
            await vi.advanceTimersByTimeAsync(ANIM_MS);
            return h.requests[0];
        }

        it('names every move of a chain that has PP, one on its last point included', async () => {
            const h = harness(CHAIN, [true, true]);
            h.pp.applyPpSnapshot('player', [1, 1, 1]);
            const request = await cast(h);
            expect(request.paidMoves).toEqual(CHAIN);
            // What the sheet alone cannot tell apart from three dry moves.
            expect(request.sheet.pp?.map(slot => slot.current)).toEqual([0, 0, 0]);
            expect(belly(h)).toBe(3);
        });

        it('leaves out a dry link: not sent, no belly, not the last move used', async () => {
            const h = harness(CHAIN, [true, true]);
            h.pp.drainPP('player', 'Growl');
            const request = await cast(h);
            expect(request.paidMoves).toEqual(['Ember', 'Thunder Shock']);
            // The links go out as they are: they are not broken.
            expect(request.sheet.moveLinks).toEqual([true, true]);
            expect(belly(h)).toBe(2);
            expect(h.adapter.stats.lastMoveUsed).toBe('Thunder Shock');
            expect(h.adapter.stats.movesUsed).toEqual(['Ember', 'Thunder Shock']);
        });

        it('says so when only the first move is left', async () => {
            const h = harness(['Ember', 'Thunder Shock'], [true]);
            h.pp.drainPP('player', 'Thunder Shock');
            expect((await cast(h)).paidMoves).toEqual(['Ember']);
        });

        it('sends no list for a move that heads no chain, a charged release or a Struggle', async () => {
            expect(await cast(harness(CHAIN, [false, false]))).not.toHaveProperty('paidMoves');
            expect(await cast(harness(CHAIN, [true, true]), { chargedRelease: true })).not.toHaveProperty('paidMoves');
            const dry = harness(CHAIN, [true, true]);
            dry.pp.applyPpSnapshot('player', [0, 0, 0]);
            const struggle = await cast(dry);
            expect(struggle.struggle).toBe(true);
            expect(struggle).not.toHaveProperty('paidMoves');
        });

        it('refuses a dry first move, and pays for nothing behind it', async () => {
            const h = harness(CHAIN, [true, true]);
            h.pp.drainPP('player', 'Ember');
            await cast(h);
            expect(h.send).not.toHaveBeenCalled();
            expect(h.ppOf('Thunder Shock')).toBe(h.maxPpOf('Thunder Shock'));
            expect(belly(h)).toBe(0);
        });
    });

    it('a confused leader predicts nothing: no particles, the host rolls the swing', async () => {
        const h = harness();
        const seen = busLog();
        const done = h.strike({ type: 'attack', moveName: 'Ember', direction: 'down', deferredSwing: true });
        expect(h.requests[0]).toMatchObject({ deferred: true, vfx: [] });
        await vi.advanceTimersByTimeAsync(HIT_MS * 2);
        expect(seen).toEqual([]);
        h.answer(true);
        await vi.advanceTimersByTimeAsync(ANIM_MS);
        await expect(done).resolves.toBe(true);
    });

    it('a cast refused here (no PP) sends nothing, and mirrors as a spent attack', async () => {
        const h = harness();
        h.pp.drainPP('player', 'Ember');
        const done = h.strike({ type: 'attack', moveName: 'Ember', direction: 'down' });
        await vi.advanceTimersByTimeAsync(ANIM_MS);
        await expect(done).resolves.toBe(false);
        expect(h.send).not.toHaveBeenCalled();
        expect(h.store.lines).toContain('dungeon.log.move.no-pp');
    });

    it('a strike that could not be sent ends the swing and says the move did not go through', async () => {
        const h = harness();
        const done = h.strike({ type: 'attack', moveName: 'Ember', direction: 'down' }, vi.fn(() => null));
        await vi.advanceTimersByTimeAsync(ANIM_MS);
        await expect(done).resolves.toBe(true);
        expect(h.store.lines).toEqual(['dungeon.log.party.strike-lost']);
    });

    it('a lost strike ends the turn with nothing applied', async () => {
        const h = harness();
        const hpBefore = h.enemy.stats.hp;
        const done = h.strike({ type: 'attack', direction: 'down' });
        h.answer(false);
        await vi.advanceTimersByTimeAsync(ANIM_MS);
        await expect(done).resolves.toBe(true);
        expect(h.enemy.stats.hp).toBe(hpBefore);
        expect(draws).toBe(0);
    });
});

describe('what the host resolved, applied on our own screen (doc 55 §4.1, §4.5)', () => {
    afterEach(() => vi.restoreAllMocks());

    it("takes the strike's self effects onto the leader, printing nothing", () => {
        const h = harness();
        const seen = busLog();
        const hp = h.adapter.stats.hp;
        const atk = h.adapter.stats.statStages.atk;
        h.engine.applyOwnStrikeSelf({ damage: 5, status: ['burn'], boosts: { atk: 1 } });
        expect(h.adapter.stats.hp).toBe(hp - 5);
        expect(h.adapter.statuses.map(status => status.type)).toContain('burn');
        expect(h.adapter.stats.statStages.atk).toBe(atk + 1);
        expect(h.adapter.playDamageFlash).toHaveBeenCalledOnce();
        expect(seen.filter(entry => entry.event === AppEvents.ENTITY_DAMAGED).map(entry => entry.data)).toEqual([
            expect.objectContaining({ entityId: 'player', damage: 5 }),
        ]);
        // Every one of those lines is in the strike's own log already.
        expect(h.store.lines).toEqual([]);
    });

    it('shuts the moves the host says it got sealed, once each, and no move the leader does not know', () => {
        const h = harness();
        h.engine.applyOwnStrikeSelf({ sealed: ['Ember', 'Not My Move'] });
        h.engine.applyOwnStrikeSelf({ sealed: ['Ember'] });
        expect(h.adapter.stats.sealedMoves).toEqual(['Ember']);
        expect(h.engine.canEntityUseMove('player', 'Ember')).toBe(false);
    });

    it("replays a strike's enemy effects quietly — the event's log says them once", () => {
        const quiet = harness();
        quiet.engine.applyReplicatedEnemyEffect('enemy-1', ['paralysis'], { def: -1 }, { quiet: true });
        expect(quiet.enemy.statuses?.map(status => status.type)).toContain('paralysis');
        expect(quiet.enemy.stats.statStages.def).toBe(9);
        expect(quiet.store.lines).toEqual([]);

        // The old path, for an `enemyEffectSet`, still narrates.
        const loud = harness();
        loud.engine.applyReplicatedEnemyEffect('enemy-1', ['paralysis'], { def: -1 });
        expect(loud.store.lines.length).toBeGreaterThan(0);
    });
});
