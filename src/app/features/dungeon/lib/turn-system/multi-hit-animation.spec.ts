import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { PlayerEntityAdapter } from './player-entity-adapter';
import type { DungeonPlayer } from '../dungeon-player/dungeon-player';
import { TurnEngine } from './turn-engine';
import type { PlayerStrike } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { CombatResult } from './combat-resolver';
import type { ReplicatedHit } from '../../../multiplayer/lib/protocol';
import { EventBus, AppEvents } from '../../../../shared/events';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

function entity(id: string, isPlayer: boolean, speciesName = 'Spearow', moves = ['Fury Attack']): DungeonEntity {
    return {
        id, isPlayer, isAlly: false, speciesName, pokemonId: '0021',
        position: { x: isPlayer ? 1 : 2, y: 1 },
        direction: isPlayer ? 'right' : 'left',
        stats: { ...createEntityStats(speciesName, 10), hp: 1000, maxHp: 1000 },
        moves,
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: vi.fn(() => new Promise<void>(resolve => setTimeout(resolve, 60))),
        ...(isPlayer ? { beginChainedAttack: vi.fn() } : {}),
        getAttackHitDelayMs: () => 20,
        playDamageFlash: vi.fn(() => new Promise<void>(resolve => setTimeout(resolve, 10))),
        destroy: vi.fn(),
    };
}

function harness(speciesName?: string, moves?: string[]) {
    const player = entity('player', true, speciesName, moves);
    const enemy = entity('enemy', false);
    const grid = new EntityGrid();
    grid.add(player);
    grid.add(enemy);
    const store = {
        inventory: () => [], currentWeather: () => null, turnNumber: () => 1,
        phase: () => 'player', addMessage: vi.fn(), addDamageTrace: vi.fn(),
        syncEntities: vi.fn(),
    };
    const engine = new TurnEngine(store as never, grid, {} as never, player as never, {} as never);
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    engine.setEnemies([enemy]);
    engine.localPeerId = () => 'self';
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        executeAttackStrike(action: EntityAction, deductPp: boolean): Promise<void>;
        applyStruggleDamage(attacker: DungeonEntity, action: { direction?: string }): CombatResult[];
        performEntityAttack(attacker: DungeonEntity, action: EntityAction): Promise<void>;
        attackMirror: { action: EntityAction; sent: boolean } | null;
        playCombatStrikes(attacker: DungeonEntity, action: EntityAction, first: Promise<void>,
            report: (results: CombatResult[]) => void): Promise<void>;
        buildReplicatedHits(results: CombatResult[]): ReplicatedHit[];
        defeatEntity(target: DungeonEntity): Promise<void>;
        handleDefeatedEntities(results: CombatResult[], killer?: DungeonEntity): Promise<void>;
    };
    internal.ppTracker.initEntity(player.id, player.moves);
    return { engine, internal, player, enemy, grid, store };
}

const action: EntityAction = { type: 'attack', moveName: 'Fury Attack' };

describe('multi-hit animation and replication', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0.5);
    });
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('lands each player hit at its own hit frame, flashes separately, and pays PP once', async () => {
        const { engine, internal, player, enemy, store } = harness();
        const ppBefore = engine.getPpSnapshot(player.id)![0];
        // Doc 51 §1: each strike goes on the wire at its own hit frame — the
        // first carries the turn, the rest are follow-ups.
        const strikes: { at: number; strike: PlayerStrike }[] = [];
        engine.onPlayerStrikeHit = strike => void strikes.push({ at: Date.now(), strike });
        internal.attackMirror = { action, sent: false };
        const started = Date.now();
        const pending = internal.executeAttackStrike(action, true);
        expect(player.executeAction).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(19);
        expect(enemy.stats.hp).toBe(1000);
        expect(strikes).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(strikes).toHaveLength(1);
        expect(store.addDamageTrace).toHaveBeenCalledTimes(1);
        expect(enemy.playDamageFlash).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(40);
        expect(player.executeAction).toHaveBeenCalledTimes(2);
        expect(store.addDamageTrace).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(20);
        expect(store.addDamageTrace).toHaveBeenCalledTimes(2);
        await vi.runAllTimersAsync();
        await pending;
        expect(player.executeAction).toHaveBeenCalledTimes(3);
        expect(enemy.playDamageFlash).toHaveBeenCalledTimes(3);
        expect(engine.getPpSnapshot(player.id)![0]).toBe(ppBefore - 1);
        expect(strikes.map(({ strike }) => strike.followUp)).toEqual([false, true, true]);
        expect(strikes.map(({ at }) => at - started)).toEqual([20, 80, 140]);
        expect(strikes.every(({ strike }) => strike.action.moveName === 'Fury Attack')).toBe(true);
        expect(strikes.every(({ strike }) => strike.vfx.length === 1)).toBe(true);
    });

    // In-game report from build 2026.12.24: the text promised several hits and
    // the move struck once. That build had no strike count for it (#3623 did).
    it("plays a leader's Rollout as five hits in one turn, each its own swing, for one PP", async () => {
        const { engine, internal, player, enemy } = harness('Phanpy', ['Rollout']);
        const ppBefore = engine.getPpSnapshot(player.id)![0];
        const hpAfterEach: number[] = [];
        engine.onPlayerStrikeHit = () => void hpAfterEach.push(enemy.stats.hp);
        const rollout: EntityAction = { type: 'attack', moveName: 'Rollout' };
        internal.attackMirror = { action: rollout, sent: false };
        const pending = internal.executeAttackStrike(rollout, true);
        await vi.runAllTimersAsync();
        await pending;
        expect(player.executeAction).toHaveBeenCalledTimes(5);
        // The prompt starts the first swing's animation; nothing else would start the other four.
        expect(vi.mocked((player as unknown as PlayerEntityAdapter).beginChainedAttack).mock.calls).toEqual(Array(4).fill(['Rollout']));
        expect(enemy.playDamageFlash).toHaveBeenCalledTimes(5);
        expect(engine.getPpSnapshot(player.id)![0]).toBe(ppBefore - 1);
        const damage = hpAfterEach.map((hp, strike) => (hpAfterEach[strike - 1] ?? 1000) - hp);
        expect(damage).toHaveLength(5);
        expect(damage.every(dealt => dealt > 0)).toBe(true);
        expect(damage).toEqual([...damage].sort((a, b) => a - b));
        expect(damage[4]).toBeGreaterThan(damage[0]);
    });

    it("a leader's second swing takes as long as a partner's: its hit frame, then the rest of its animation", async () => {
        const pound: EntityAction = { type: 'attack', moveName: 'Pound', direction: 'right' };
        /** From the second swing's start: when it lands and when it is over. */
        const second = async (who: 'leader' | 'partner') => {
            const { engine, player, enemy, grid } = harness('Lotad', ['Pound']);
            vi.spyOn(engine, 'getWeather').mockReturnValue('rain');
            const walker = {
                currentGridPosition: { x: 1, y: 1 }, direction: 'right', turnLocked: false,
                onTurnActionComplete: undefined as (() => void) | undefined,
                getAttackHitDelayMs: () => 20,
                useMove: vi.fn(() => void setTimeout(() => walker.onTurnActionComplete?.(), 60)),
            };
            let attacker = player;
            if (who === 'leader') {
                attacker = new PlayerEntityAdapter(walker as unknown as DungeonPlayer, 'Lotad', '0270', 10) as DungeonEntity;
                attacker.moves = ['Pound'];
            } else {
                attacker = Object.assign(entity('mate', false, 'Lotad', ['Pound']), { isAlly: true, position: { x: 1, y: 1 }, direction: 'right' });
            }
            attacker.stats.ability = 'Swift Swim';
            attacker.statuses = [{ type: 'sureShot', turnsLeft: 9 }];
            grid.remove(player);
            grid.add(attacker);
            const loop = engine as unknown as {
                running: boolean; playerAdapter: DungeonEntity;
                executeExtraSwing(action: EntityAction): Promise<void>;
                performPartnerWeatherRepeat(partner: DungeonEntity, action: EntityAction): Promise<void>;
            };
            loop.running = true;
            if (who === 'leader') loop.playerAdapter = attacker;
            const began = Date.now();
            let lands = -1;
            vi.mocked(enemy.playDamageFlash!).mockImplementation(() => (lands = Date.now() - began, Promise.resolve()));
            const over = (who === 'leader' ? loop.executeExtraSwing(pound) : loop.performPartnerWeatherRepeat(attacker, pound)).then(() => Date.now() - began);
            await vi.runAllTimersAsync();
            return { lands, over: await over, animations: walker.useMove.mock.calls.length };
        };
        expect(await second('partner')).toEqual({ lands: 20, over: 60, animations: 0 });
        expect(await second('leader')).toEqual({ lands: 20, over: 60, animations: 1 });
    });

    it('does not start another animation after a KO and handles the defeat once', async () => {
        const { internal, player, enemy } = harness();
        enemy.stats.hp = 1;
        const defeat = vi.spyOn(internal, 'defeatEntity').mockResolvedValue();
        const pending = internal.performEntityAttack(player, action);
        await vi.runAllTimersAsync();
        await pending;
        expect(player.executeAction).toHaveBeenCalledTimes(1);
        expect(enemy.playDamageFlash).toHaveBeenCalledTimes(1);
        expect(defeat).toHaveBeenCalledTimes(1);
    });

    it('replicates separate host strikes and puppets apply their numbers without RNG', async () => {
        const host = harness();
        const packets: ReplicatedHit[][] = [];
        const first = host.enemy.executeAction(action, host.engine);
        await vi.advanceTimersByTimeAsync(20);
        const pending = host.internal.playCombatStrikes(host.enemy, action, first, results => {
            packets.push(host.internal.buildReplicatedHits(results));
        });
        await vi.runAllTimersAsync();
        await pending;
        expect(packets).toHaveLength(3);
        expect(packets.every(hits => hits.length === 1 && hits[0].targetPeerId === 'self')).toBe(true);

        const puppet = harness();
        const rng = vi.fn(() => { throw new Error('Puppets must not roll combat'); });
        setGameplayRng(rng);
        const damage = vi.spyOn(EventBus, 'emit');
        // Deliver the entire cast in a burst, as a delayed network may do.
        const replays = packets.map(hits =>
            puppet.engine.applyReplicatedEnemyAttack('enemy', 'left', 'Fury Attack', hits),
        );
        await vi.advanceTimersByTimeAsync(20);
        expect(puppet.enemy.executeAction).toHaveBeenCalledTimes(1);
        expect(puppet.player.playDamageFlash).toHaveBeenCalledTimes(1);
        await vi.runAllTimersAsync();
        await Promise.all(replays);
        expect(puppet.player.stats.hp).toBe(host.player.stats.hp);
        expect(puppet.enemy.executeAction).toHaveBeenCalledTimes(3);
        expect(puppet.player.playDamageFlash).toHaveBeenCalledTimes(3);
        expect(damage.mock.calls.filter(([event]) => event === AppEvents.ENTITY_DAMAGED)).toHaveLength(3);
        expect(rng).not.toHaveBeenCalled();
    });

    it('encodes and replays host enemy damage to a shared mission escort', async () => {
        const host = harness();
        const hostEscort = entity('escort-daily-escort', false);
        hostEscort.isAlly = true;
        hostEscort.position = { x: 3, y: 1 };
        host.grid.add(hostEscort);

        const packets: ReplicatedHit[][] = [];
        host.enemy.direction = 'right';
        const attack: EntityAction = { ...action, direction: 'right' };
        const first = host.enemy.executeAction(attack, host.engine);
        const pending = host.internal.playCombatStrikes(host.enemy, attack, first, results => {
            packets.push(host.internal.buildReplicatedHits(results));
        });
        await vi.runAllTimersAsync();
        await pending;

        expect(hostEscort.stats.hp).toBeLessThan(1000);
        expect(packets.length).toBeGreaterThan(0);
        expect(packets.every(hits => hits.length === 1 && hits[0].targetEscortId === hostEscort.id))
            .toBe(true);

        const puppet = harness();
        const puppetEscort = entity(hostEscort.id, false);
        puppetEscort.isAlly = true;
        puppetEscort.position = { x: 3, y: 1 };
        puppet.grid.add(puppetEscort);
        const rng = vi.fn(() => { throw new Error('Puppets must not roll combat'); });
        setGameplayRng(rng);
        const replay = packets.map(hits => puppet.engine.applyReplicatedEnemyAttack(
            'enemy', 'right', 'Fury Attack', hits,
        ));
        await vi.runAllTimersAsync();
        await Promise.all(replay);

        expect(puppetEscort.stats.hp).toBe(hostEscort.stats.hp);
        puppet.engine.setReplicatedEscortHp(hostEscort.id, hostEscort.stats.hp);
        expect(puppetEscort.stats.hp).toBe(hostEscort.stats.hp);
        expect(rng).not.toHaveBeenCalled();
    });

    it('keeps a Struggle KO in the host hit packet after the escort leaves the grid', async () => {
        const host = harness();
        const escort = entity('escort-daily-escort', false);
        escort.isAlly = true;
        escort.position = { x: 3, y: 1 };
        escort.stats.hp = 1;
        host.grid.add(escort);

        const results = host.internal.applyStruggleDamage(host.enemy, { direction: 'right' });
        // The KO leaves through the one defeat pipeline, as the enemy phase runs it.
        await host.internal.handleDefeatedEntities(results, host.enemy);
        expect(host.grid.getById(escort.id)).toBeUndefined();

        expect(host.internal.buildReplicatedHits(results)).toEqual([
            expect.objectContaining({
                targetEscortId: escort.id,
                damage: 1,
            }),
        ]);
    });
});
