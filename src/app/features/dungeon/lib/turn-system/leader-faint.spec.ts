import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { EntityGrid } from './entity-grid';
import { createEntityStats, createKecleonStats } from './entity-stats-factory';
import { captureEnemyCarry, EnemySpawner } from './enemy-spawner';
import { isReplicatedEnemyId, type DungeonEntity } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';
import type { PPTracker } from './pp-tracker';

/**
 * Leader faint (doc 03 §4, revised 2026-07-28): the leader going down ENDS
 * the run — the classic PMD rule. It used to promote the next living ally
 * ("Bulbasaur took the lead!"), which both broke the rule and dragged the
 * floor through a full turn-system rebuild.
 */
function makeEngine(opts: { mpSpectator?: boolean; openFloor?: boolean; walls?: readonly string[] } = {}) {
    const messages: string[] = [];
    const endReason: string[] = [];
    let active = true;
    const store = {
        belly: () => 100,
        depleteBelly: () => undefined,
        tickWeather: () => null,
        turnNumber: () => 1,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        dungeonActive: () => active,
        addMessage: pushLog(messages),
        syncEntities: () => undefined,
        setPhase: () => undefined,
        setEndReason: (r: string) => endReason.push(r),
        endDungeon: () => (active = false),
    };
    const grid = new EntityGrid();
    const playerStats = createEntityStats('Pikachu', 10);
    playerStats.hp = 0;
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: playerStats,
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        lockInput: () => undefined,
        warpTo(pos: { x: number; y: number }) {
            this.position = { ...pos };
        },
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        // `openFloor` gives the revive tests a board to stand up on —
        // every tile plain floor (DmaType 2), so walkability is not what
        // they are measuring.
        // `walls` are "x,y" tiles of wall (DmaType 0) on that board.
        {
            getTileAt: (x: number, y: number) =>
                opts.walls?.includes(`${x},${y}`)
                    ? { type: 0, roomIndex: 0 }
                    : opts.openFloor ? { type: 2, roomIndex: 0 } : null,
        } as never,
        playerAdapter as never,
        { getStairLocations: () => [] } as never,
    );
    if (opts.mpSpectator) engine.mpSpectatorDown = () => true;
    const down = () =>
        (engine as never as { handlePlayerDown(): Promise<boolean> }).handlePlayerDown();
    return { engine, grid, playerAdapter, messages, endReason, down, isActive: () => active };
}

function makeAlly(id = 'ally-1'): DungeonEntity {
    const stats = createEntityStats('Bulbasaur', 10);
    return {
        id,
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { x: 2, y: 2 },
        direction: 'down',
        stats,
        moves: ['Vine Whip'],
        isPlayer: false,
        isAlly: true,
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: async () => undefined,
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

describe('leader faint ends the run (single player)', () => {
    it('does NOT promote a surviving partner', async () => {
        const { grid, playerAdapter, messages, down } = makeEngine();
        grid.add(makeAlly());

        const survived = await down();

        expect(survived).toBe(false);
        // The partner must still be Bulbasaur, and the player must still be
        // Pikachu — no body-swap
        expect(playerAdapter.speciesName).toBe('Pikachu');
        expect(messages.join(' ')).not.toMatch(/took the lead/i);
    });

    it('ends the run with a defeat reason even with allies alive', async () => {
        const { grid, endReason, down, isActive } = makeEngine();
        grid.add(makeAlly());
        grid.add(makeAlly('ally-2'));

        await down();

        expect(endReason).toEqual(['defeat']);
        expect(isActive()).toBe(false);
    });

    it('spins the leader once as it goes down, however often the same down is asked about', async () => {
        const { playerAdapter, down } = makeEngine({ mpSpectator: true });
        const playFaintSpin = vi.fn();
        Object.assign(playerAdapter, { playFaintSpin });
        await down();
        await down();
        expect(playFaintSpin).toHaveBeenCalledTimes(1);
    });

    it('ends the run with no allies at all', async () => {
        const { endReason, down } = makeEngine();
        expect(await down()).toBe(false);
        expect(endReason).toEqual(['defeat']);
    });
});

describe('multiplayer keeps the spectator-down flow', () => {
    it('goes DOWN, not out, while teammates stand', async () => {
        const { endReason, messages, down, isActive } = makeEngine({ mpSpectator: true });

        expect(await down()).toBe(true);
        expect(endReason).toEqual([]);
        expect(isActive()).toBe(true);
        expect(messages.join(' ')).toMatch(/Reviver Seed/i);
    });

    it('still never promotes a teammate mirror into our body', async () => {
        const { grid, playerAdapter, down } = makeEngine({ mpSpectator: true });
        const mirror = makeAlly('peer-abc');
        (mirror as unknown as { isRemotePeer: boolean }).isRemotePeer = true;
        grid.add(mirror);

        await down();

        expect(playerAdapter.speciesName).toBe('Pikachu');
        expect(playerAdapter.pokemonId).toBe('0025');
    });
});

/**
 * Death leaves the BOARD (owner report 2026-09-21): "my dead body was
 * blocking a corridor so players couldn't walk past me". The combat defeat
 * pipeline already took the body off the grid, but the upkeep deaths —
 * starvation, DoT, weather, a trap — reach handlePlayerDown without passing
 * through it, and the corpse they left behind held its tile against the
 * teammate mirrors that reconcile onto it.
 */
describe('a downed body leaves the grid, and a revive puts it back', () => {
    it('takes the fallen player off the grid whichever way they died', async () => {
        const { grid, playerAdapter, down } = makeEngine({ mpSpectator: true });
        grid.add(playerAdapter as never);
        expect(grid.getAt({ x: 1, y: 1 })).toBe(playerAdapter as never);

        expect(await down()).toBe(true);

        expect(grid.getAt({ x: 1, y: 1 })).toBeUndefined();
        expect(grid.getById('player')).toBeUndefined();
    });

    it('is idempotent — a second faint on an already-empty tile is harmless', async () => {
        const { grid, playerAdapter, down } = makeEngine({ mpSpectator: true });
        grid.add(playerAdapter as never);
        await down();
        await down();
        expect(grid.getAt({ x: 1, y: 1 })).toBeUndefined();
    });

    it('stands back up where it fell when the tile is still free', () => {
        const { engine, grid, playerAdapter } = makeEngine({
            mpSpectator: true,
            openFloor: true,
        });
        engine.reviveDownedPlayer(7);
        expect(playerAdapter.position).toEqual({ x: 1, y: 1 });
        expect(grid.getAt({ x: 1, y: 1 })).toBe(playerAdapter as never);
        expect(playerAdapter.stats.hp).toBe(7);
    });

    it("a co-op teammate's revive stands up at HALF HP (`handleCoopRevive`), not the rescued resume's full", () => {
        const { engine, playerAdapter } = makeEngine({ mpSpectator: true, openFloor: true });
        const maxHp = playerAdapter.stats.maxHp;
        engine.reviveDownedPlayer(Math.floor(maxHp / 2));
        expect(playerAdapter.stats.hp).toBe(Math.floor(maxHp / 2));
        expect(playerAdapter.stats.hp).toBeLessThan(maxHp);
    });

    it('stands up on the NEAREST free tile when somebody took the one it fell on', () => {
        const { engine, grid, playerAdapter } = makeEngine({
            mpSpectator: true,
            openFloor: true,
        });
        // Exactly the case the board fix creates: a teammate walked through
        // the corridor while we lay there, and is standing on our tile now.
        const walker = makeAlly('peer-walker');
        walker.position = { x: 1, y: 1 };
        grid.add(walker);

        engine.reviveDownedPlayer(7);

        expect(grid.getAt({ x: 1, y: 1 })).toBe(walker);
        expect(playerAdapter.position).not.toEqual({ x: 1, y: 1 });
        // Nearest, not random: one chebyshev ring out, and never inside
        // another body
        const { x, y } = playerAdapter.position;
        expect(Math.max(Math.abs(x - 1), Math.abs(y - 1))).toBe(1);
        expect(grid.getAt({ x, y })).toBe(playerAdapter as never);
    });

    it('stands up on the nearest walkable tile when the tile it fell on is wall on this floor (owner 2026-12-02)', () => {
        // A rescue or a rejoin rebuilds the floor, and the tile the body lay
        // on can come back as wall. Standing up there put the player inside it.
        const { engine, grid, playerAdapter } = makeEngine({
            mpSpectator: true,
            openFloor: true,
            walls: ['1,1'],
        });

        engine.reviveDownedPlayer(7);

        const { x, y } = playerAdapter.position;
        expect({ x, y }).not.toEqual({ x: 1, y: 1 });
        expect(Math.max(Math.abs(x - 1), Math.abs(y - 1))).toBe(1);
        expect(grid.getAt({ x, y })).toBe(playerAdapter as never);
        expect(grid.getAt({ x: 1, y: 1 })).toBeUndefined();
    });

    /**
     * Discord report 2026-12-04: in a party, a revived player's move slots
     * were EMPTY (the moves themselves, not their PP) until the next floor.
     * A combat KO runs the leader through `defeatEntity`, whose
     * `removeEntity` dropped its PP slots, so the revive's half-PP restore
     * had nothing to restore and the HUD had no slots to show. The upkeep
     * deaths (starvation, a trap) never went through it, which is why it
     * looked random. Solo never saw it: the faint ends the run there.
     */
    it('a combat KO keeps the leader\'s moves, and the revive gives them back at half PP', async () => {
        const { engine, grid, playerAdapter, down } = makeEngine({
            mpSpectator: true,
            openFloor: true,
        });
        playerAdapter.moves = ['Tackle', 'Thunder Shock'];
        Object.assign(playerAdapter, { destroy: () => undefined });
        const pp = (engine as never as { ppTracker: PPTracker }).ppTracker;
        pp.initEntity('player', playerAdapter.moves);
        // Spent dry before the faint, so the half restore is visible.
        pp.applyPpSnapshot('player', [0, 0]);
        grid.add(playerAdapter as never);

        // The combat pipeline (`handleDefeatedEntities`), THEN the faint.
        await engine.defeatEntity(playerAdapter as never);
        expect(await down()).toBe(true);
        expect(grid.getAt({ x: 1, y: 1 })).toBeUndefined();

        engine.reviveDownedPlayer(Math.floor(playerAdapter.stats.maxHp / 2));

        const slots = pp.getMoveSlotsForEntity('player');
        expect(slots?.map(slot => slot.name)).toEqual(['Tackle', 'Thunder Shock']);
        for (const slot of slots ?? []) {
            expect(slot.currentPp).toBe(Math.ceil(slot.maxPp / 2));
        }
        expect(grid.getAt({ x: 1, y: 1 })).toBe(playerAdapter as never);
    });

    it('places a revive deterministically — no seeded RNG draw to desync the party', () => {
        const placements = [0, 1, 2].map(() => {
            const { engine, grid, playerAdapter } = makeEngine({
                mpSpectator: true,
                openFloor: true,
            });
            const walker = makeAlly('peer-walker');
            walker.position = { x: 1, y: 1 };
            grid.add(walker);
            engine.reviveDownedPlayer(7);
            return { ...playerAdapter.position };
        });
        expect(placements[1]).toEqual(placements[0]);
        expect(placements[2]).toEqual(placements[0]);
    });
});

/**
 * The floor must survive a mid-run turn-system rebuild. Re-running the
 * spawner put every enemy back at full HP on its original tile — the
 * "the floor reset when my leader died" report.
 */
describe('enemy carry across a mid-run rebuild', () => {
    function enemy(id: string, hp: number, pos: { x: number; y: number }): DungeonEntity {
        const stats = createEntityStats('Starmie', 16);
        stats.hp = hp;
        return {
            id,
            speciesName: 'Starmie',
            pokemonId: '0121',
            position: pos,
            direction: 'left',
            stats,
            moves: ['Water Gun'],
            isShiny: true,
        } as unknown as DungeonEntity;
    }

    it('captures the live state, not the spawn state', () => {
        const carry = captureEnemyCarry([enemy('enemy-0', 7, { x: 9, y: 4 })]);
        expect(carry).toHaveLength(1);
        expect(carry[0]).toMatchObject({
            id: 'enemy-0',
            species: 'Starmie',
            hp: 7,
            position: { x: 9, y: 4 },
            direction: 'left',
            shiny: true,
        });
    });

    it('drops enemies that are already dead', () => {
        const carry = captureEnemyCarry([
            enemy('enemy-0', 7, { x: 9, y: 4 }),
            enemy('enemy-1', 0, { x: 3, y: 3 }),
        ]);
        expect(carry.map(c => c.id)).toEqual(['enemy-0']);
    });

    it('deep-copies position and moves so later mutation cannot leak in', () => {
        const live = enemy('enemy-0', 7, { x: 9, y: 4 });
        const carry = captureEnemyCarry([live]);
        live.position.x = 99;
        live.moves.push('Surf');
        expect(carry[0].position.x).toBe(9);
        expect(carry[0].moves).toEqual(['Water Gun']);
    });

    // A leader switch is a rebuild on the SAME floor, so a foe comes back as
    // it stood (2026-12-04 audit): a switch used to wake every sleeper, undo
    // every stat drop, rebuild an outlaw without its mission edge, drop a
    // held item and send Kecleon to the nearest ring tile instead of his own.
    it('restores what a foe is on this floor: stats and stages, statuses, held item, post and memory', async () => {
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        const live = enemy('outlaw-m1', 30, { x: 6, y: 2 }) as DungeonEntity & {
            lastKnownPlayerPos?: { x: number; y: number };
            turnsSinceLastSeen?: number;
        };
        // The outlaw's +10% (spawnOutlaw), a lowered Defense, asleep, holding
        live.stats.atk = Math.round(live.stats.atk * 1.1);
        live.stats.statStages = { ...live.stats.statStages, def: -2 };
        live.statuses = [{ type: 'sleep', turnsLeft: 3 }];
        live.heldItem = 'oran_berry';
        live.shopPost = { x: 7, y: 2 };
        live.lastKnownPlayerPos = { x: 4, y: 4 };
        live.turnsSinceLastSeen = 2;

        const carry = captureEnemyCarry([live]);
        // Deep copies: the body they came off is destroyed by the teardown
        live.statuses[0].turnsLeft = 0;
        live.stats.statStages.def = 0;

        const [restored] = await EnemySpawner.respawnCarried(
            {} as never, new EntityGrid(), { loadPokemon: async () => ({}) } as never, carry,
        );
        const fresh = createEntityStats('Starmie', 16);
        expect(restored.stats.atk).toBe(Math.round(fresh.atk * 1.1));
        expect(restored.stats.statStages.def).toBe(-2);
        expect(restored.stats.hp).toBe(30);
        expect(restored.statuses).toEqual([{ type: 'sleep', turnsLeft: 3 }]);
        expect(restored.heldItem).toBe('oran_berry');
        expect(restored.shopPost).toEqual({ x: 7, y: 2 });
        expect(restored.lastKnownPlayerPos).toEqual({ x: 4, y: 4 });
        expect(restored.turnsSinceLastSeen).toBe(2);
        vi.restoreAllMocks();
    });
});


describe('shopkeeper rebuild state', () => {
    afterEach(() => vi.restoreAllMocks());
    it.each([true, false])('preserves passive=%s and the wounded combat profile', async isPassive => {
        const keeper = {
            id: 'kecleon-shopkeeper', speciesName: 'Kecleon', pokemonId: '0352',
            stats: { ...createKecleonStats(), hp: 123 }, position: { x: 2, y: 1 },
            direction: 'left', moves: ['Slash'], isPassive,
        } as DungeonEntity;
        // Stub rendering only; exercise the real capture, respawn and grid insertion.
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({
            sprite: {}, shadow: {},
        } as never);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        const carry = captureEnemyCarry([keeper]);
        expect(carry[0].isPassive).toBe(isPassive);
        const restored = await EnemySpawner.respawnCarried(
            {} as never, new EntityGrid(),
            { loadPokemon: async () => ({}) } as never, carry,
        );
        expect(restored[0].isPassive).toBe(isPassive);
        expect(restored[0].stats).toMatchObject({
            level: 90, hp: 123, maxHp: 330, atk: 255, def: 255, travelSpeed: 2,
        });
    });

    it('reports player damage to the keeper and posse through multiplayer authority', () => {
        expect(isReplicatedEnemyId('kecleon-shopkeeper')).toBe(true);
        expect(isReplicatedEnemyId('kecleon-thief-hunter-0-10')).toBe(true);
        expect(isReplicatedEnemyId('ally-kecleon')).toBe(false);
    });
});
