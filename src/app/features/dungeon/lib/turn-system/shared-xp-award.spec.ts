import { TUTORIAL_FLOOR } from '../../../story/config/tutorial.config';
import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DEFAULT_ALLY_TACTIC } from './ally-tactics';
import { shareXp, xpForLevel, xpYield } from '../../../../shared/lib/xp-engine/xp-engine';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';
import { FloorHost } from '../../../multiplayer/lib/floor-host';
import {
    applyEvent,
    initialFloorState,
    participantsFor,
    seedEnemies,
    upsertPeer,
} from '../../../multiplayer/lib/floor-state';
import type { FloorSimState } from '../../../multiplayer/lib/floor-state';
import type { FloorEvent } from '../../../multiplayer/lib/protocol';

/**
 * Shared EXP (owner report 2026-09-21: "Exp is not shared among party
 * members when doing combat. It seems to be only the person who kills the
 * pokemon gets the xp").
 *
 * The fix pays every human who was in the enemy's fight, each on their own
 * client. `multiplayer/xp-participants.spec.ts` covers who that is; this
 * file covers what they are paid — and drives the whole thing across three
 * clients that share nothing but a host event log.
 */

const QUARRY = { speciesName: 'Rattata', level: 5 };
const LEADER_LEVEL = 10;

/** Banked XP. Absent reads as the level's floor, exactly as the engine does. */
function xpOf(entity: { stats: { xp?: number; level: number } }): number {
    return entity.stats.xp ?? xpForLevel(entity.stats.level);
}

/**
 * `BALANCE` is `as const` for readers; the knob under test is a knob, and
 * this is the one place that turns it. Restored in a `finally` — a leaked
 * 'split' would silently halve every other spec in this worker.
 */
function setShareMode(mode: 'full' | 'split'): void {
    (BALANCE as { multiplayerXpShare: 'full' | 'split' }).multiplayerXpShare = mode;
}

function bstOf(speciesName: string): number {
    const species = getPMDSpecies(speciesName);
    return species ? Object.values(species.baseStats).reduce((sum, v) => sum + v, 0) : 300;
}

/** What one recipient should get for QUARRY, by the doc 03 §5 rule. */
function expectedGain(receiverLevel: number, isKillersShare: boolean, shares = 1): number {
    const total = xpYield(bstOf(QUARRY.speciesName), QUARRY.level, receiverLevel);
    return Math.max(1, Math.round(shareXp(total, isKillersShare) / shares));
}

function makeEngine() {
    const store = {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTacticFor: () => DEFAULT_ALLY_TACTIC,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
    };
    const grid = new EntityGrid();
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', LEADER_LEVEL),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    playerAdapter.stats.xp = xpForLevel(LEADER_LEVEL);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    // The engine only pays while the floor is live (a straggler event must
    // not top up a run that already ended).
    (engine as unknown as { running: boolean }).running = true;
    return { engine, playerAdapter, grid, store };
}

function makeAlly(grid: EntityGrid) {
    const ally = {
        id: 'ally-1',
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { x: 2, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Bulbasaur', LEADER_LEVEL),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    ally.stats.xp = xpForLevel(LEADER_LEVEL);
    grid.add(ally as never);
    return ally;
}

/** The enemy as the LOCAL award path sees it (a real entity, not a wire payload). */
function makeQuarry() {
    return {
        id: 'enemy-9',
        speciesName: QUARRY.speciesName,
        stats: createEntityStats(QUARRY.speciesName, QUARRY.level),
        isPlayer: false,
        isAlly: false,
    };
}

/** The local kill path, reached the way the defeat pipeline reaches it. */
function awardLocally(engine: TurnEngine, killer: unknown, defeated: unknown): Promise<void> {
    return (
        engine as unknown as {
            awardExperience(killer: unknown, defeated: unknown): Promise<void>;
        }
    ).awardExperience(killer, defeated);
}

describe('shared EXP award (a teammate landed the kill)', () => {
    it('pays our leader the killer\'s share and our allies theirs', async () => {
        const { engine, playerAdapter, grid } = makeEngine();
        const ally = makeAlly(grid);

        await engine.awardSharedExperience(QUARRY, 2);

        expect(xpOf(playerAdapter)).toBe(
            xpForLevel(LEADER_LEVEL) + expectedGain(LEADER_LEVEL, true),
        );
        // The ally keeps the classic 50% — being on the other client's kill
        // doesn't change how a party splits its own share.
        expect(xpOf(ally)).toBe(xpForLevel(LEADER_LEVEL) + expectedGain(LEADER_LEVEL, false));
    });

    it('pays a teammate\'s kill exactly what our own kill pays', async () => {
        const mine = makeEngine();
        const theirs = makeEngine();

        await awardLocally(mine.engine, mine.playerAdapter, makeQuarry());
        await theirs.engine.awardSharedExperience(QUARRY, 2);

        expect(xpOf(theirs.playerAdapter)).toBe(xpOf(mine.playerAdapter));
    });

    it('pays a level-up through the real path — moves, stats, the message', async () => {
        const { engine, playerAdapter, store } = makeEngine();
        // One XP short of the next level: the award has to tip it over.
        playerAdapter.stats.xp = xpForLevel(LEADER_LEVEL + 1) - 1;
        const hpBefore = playerAdapter.stats.maxHp;

        await engine.awardSharedExperience(QUARRY, 1);

        expect(playerAdapter.stats.level).toBe(LEADER_LEVEL + 1);
        expect(playerAdapter.stats.maxHp).toBeGreaterThan(hpBefore);
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.exp.level-up',
            expect.objectContaining({ level: LEADER_LEVEL + 1 }),
        );
    });

    it('logs each share with what is left to the next level', async () => {
        const { engine, playerAdapter, grid, store } = makeEngine();
        const ally = makeAlly(grid);

        await engine.awardSharedExperience(QUARRY, 2);

        // Discord request 2026-12-05: the line says the EXP gained AND how
        // far the next level still is, for the leader and the ally alike.
        const next = xpForLevel(LEADER_LEVEL + 1);
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.exp.gained-next',
            expect.objectContaining({
                amount: expectedGain(LEADER_LEVEL, true),
                remaining: next - xpOf(playerAdapter),
                level: LEADER_LEVEL + 1,
            }),
        );
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.exp.gained-next',
            expect.objectContaining({
                amount: expectedGain(LEADER_LEVEL, false),
                remaining: next - xpOf(ally),
                level: LEADER_LEVEL + 1,
            }),
        );
    });

    it('logs the remaining EXP toward the level after a level-up', async () => {
        const { engine, playerAdapter, store } = makeEngine();
        playerAdapter.stats.xp = xpForLevel(LEADER_LEVEL + 1) - 1;

        await engine.awardSharedExperience(QUARRY, 1);

        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.exp.gained-next',
            expect.objectContaining({
                remaining: xpForLevel(LEADER_LEVEL + 2) - xpOf(playerAdapter),
                level: LEADER_LEVEL + 2,
            }),
        );
    });

    it('logs the plain line at the top level, where there is no next one', async () => {
        const { engine, playerAdapter, store } = makeEngine();
        playerAdapter.stats.level = 100;
        playerAdapter.stats.xp = xpForLevel(100);

        await engine.awardSharedExperience(QUARRY, 1);

        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.exp.gained',
            expect.objectContaining({ amount: expect.any(Number) }),
        );
        expect(store.addMessage).not.toHaveBeenCalledWith('dungeon.log.exp.gained-next', expect.anything());
    });

    it('pays nothing to a body that is down', async () => {
        const { engine, playerAdapter } = makeEngine();
        playerAdapter.stats.hp = 0;
        const before = xpOf(playerAdapter);

        await engine.awardSharedExperience(QUARRY, 2);

        // Owner call, documented: the roster keeps a player who was engaged
        // before they fell, but a fainted body still banks nothing — that is
        // the older rule and it wins.
        expect(xpOf(playerAdapter)).toBe(before);
    });

    it('pays nothing on a dojo mat', async () => {
        const { engine, playerAdapter } = makeEngine();
        engine.setXpDisabled(true);
        const before = xpOf(playerAdapter);

        await engine.awardSharedExperience(QUARRY, 2);

        expect(xpOf(playerAdapter)).toBe(before);
    });

    it('pays nothing once the floor has stopped', async () => {
        const { engine, playerAdapter } = makeEngine();
        (engine as unknown as { running: boolean }).running = false;
        const before = xpOf(playerAdapter);

        await engine.awardSharedExperience(QUARRY, 2);

        expect(xpOf(playerAdapter)).toBe(before);
    });

    it('divides by the participants only when BALANCE says split', async () => {
        // Default: PMD canon, every participating team paid in full
        expect(BALANCE.multiplayerXpShare).toBe('full');
        const full = makeEngine();
        await full.engine.awardSharedExperience(QUARRY, 2);
        expect(xpOf(full.playerAdapter) - xpForLevel(LEADER_LEVEL)).toBe(
            expectedGain(LEADER_LEVEL, true),
        );

        const before = BALANCE.multiplayerXpShare;
        setShareMode('split');
        try {
            const split = makeEngine();
            await split.engine.awardSharedExperience(QUARRY, 2);
            expect(xpOf(split.playerAdapter) - xpForLevel(LEADER_LEVEL)).toBe(
                expectedGain(LEADER_LEVEL, true, 2),
            );
        } finally {
            setShareMode(before);
        }
    });
});

// ─── the two-client (here: three) scenario ───

const HOST = 'aaa-host';
const PEER = 'bbb-peer';
const FAR = 'ccc-far';

/**
 * One party member: their own engine, their own reducer state, and the
 * scene's fan-out in miniature (dungeon.scene.creditSharedDefeat — credit
 * once, only when the host's frozen roster names us, and never for our own
 * kill because the local award already paid it).
 */
function makeClient(peerId: string, base: FloorSimState) {
    const { engine, playerAdapter } = makeEngine();
    let state = base;
    const credited = new Set<string>();

    /** dungeon.scene.creditSharedDefeat */
    const credit = async (enemyId: string): Promise<void> => {
        const roster = participantsFor(state, enemyId);
        if (!roster.includes(peerId)) return;
        if (credited.has(enemyId)) return;
        credited.add(enemyId);
        await engine.awardSharedExperience(QUARRY, roster.length);
    };

    return {
        peerId,
        xp: () => xpOf(playerAdapter),
        async apply(event: FloorEvent): Promise<void> {
            state = applyEvent(state, event);
            if (event.body.kind !== 'enemyDefeated') return;
            if (event.body.byPeerId === peerId) {
                // Our sim resolved this kill — the ordinary local path pays,
                // and the scene marks it credited so no echo pays it again
                credited.add(event.body.enemyId);
                await awardLocally(engine, playerAdapter, makeQuarry());
                return;
            }
            await credit(event.body.enemyId);
        },
        /** dungeon.scene.adoptSharedFloor */
        async adopt(snapshot: FloorSimState): Promise<void> {
            state = snapshot;
            for (const enemyId of snapshot.defeatedEnemies) await credit(enemyId);
        },
    };
}

describe('two clients, one enemy (owner scenario 2026-09-21)', () => {
    function seedFloor(): FloorSimState {
        let state = initialFloorState(2, HOST);
        state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
        state = upsertPeer(state, PEER, { x: 7, y: 7 }, 0);
        state = upsertPeer(state, FAR, { x: 60, y: 60 }, 9);
        return seedEnemies(state, [{ enemyId: 'enemy-9', pos: { x: 6, y: 6 }, dir: 'down', species: 'Rattata', level: 5, shiny: false }]);
    }

    /** Host-ordered play: everyone reports in, then `killer` swings. */
    async function playOut(killer: string) {
        const base = seedFloor();
        const host = new FloorHost(2);
        const clients = [makeClient(HOST, base), makeClient(PEER, base), makeClient(FAR, base)];
        let authoritative = base;

        const order = async (from: string, intent: Parameters<FloorHost['validate']>[2]) => {
            for (const event of host.validate(authoritative, from, intent)) {
                authoritative = applyEvent(authoritative, event);
                for (const client of clients) await client.apply(event);
            }
        };

        // Both fighters step; the third player is across the floor
        await order(HOST, { kind: 'move', to: { x: 5, y: 6 } });
        await order(PEER, { kind: 'move', to: { x: 7, y: 6 } });
        await order(FAR, { kind: 'move', to: { x: 59, y: 60 } });
        await order(killer, { kind: 'defeatEnemy', enemyId: 'enemy-9' });

        const [hostClient, peerClient, farClient] = clients;
        return {
            host: hostClient.xp() - xpForLevel(LEADER_LEVEL),
            peer: peerClient.xp() - xpForLevel(LEADER_LEVEL),
            far: farClient.xp() - xpForLevel(LEADER_LEVEL),
            participants: participantsFor(authoritative, 'enemy-9'),
        };
    }

    it('the host kills: both fighters gain, the bystander gains nothing', async () => {
        const gained = await playOut(HOST);
        expect(gained.participants.sort()).toEqual([HOST, PEER]);
        expect(gained.host).toBe(expectedGain(LEADER_LEVEL, true));
        expect(gained.peer).toBe(gained.host);
        expect(gained.far).toBe(0);
    });

    it('the peer kills: both fighters gain, the bystander gains nothing', async () => {
        const gained = await playOut(PEER);
        expect(gained.participants.sort()).toEqual([HOST, PEER]);
        expect(gained.peer).toBe(expectedGain(LEADER_LEVEL, true));
        expect(gained.host).toBe(gained.peer);
        expect(gained.far).toBe(0);
    });

    it('a client that missed the kill event pays itself off the next snapshot', async () => {
        // The peer→host channel has no acks (doc 10 §4): the ordered event
        // can simply never arrive. The roster rides the snapshot, so the
        // fight is still paid — and the SAME credit guard keeps it to once.
        const base = seedFloor();
        const host = new FloorHost(2);
        let authoritative = base;
        const deaf = makeClient(PEER, base);

        for (const intent of [
            { kind: 'move' as const, to: { x: 5, y: 6 } },
            { kind: 'move' as const, to: { x: 7, y: 6 } },
        ]) {
            for (const event of host.validate(authoritative, intent.to.x === 5 ? HOST : PEER, intent)) {
                authoritative = applyEvent(authoritative, event);
                await deaf.apply(event);
            }
        }
        const [kill] = host.validate(authoritative, HOST, {
            kind: 'defeatEnemy',
            enemyId: 'enemy-9',
        });
        authoritative = applyEvent(authoritative, kill); // the peer never hears it
        expect(deaf.xp()).toBe(xpForLevel(LEADER_LEVEL));

        // …and now the host's snapshot lands (scene.adoptSharedFloor)
        expect(participantsFor(authoritative, 'enemy-9')).toContain(PEER);
        await deaf.adopt(authoritative);
        expect(deaf.xp() - xpForLevel(LEADER_LEVEL)).toBe(expectedGain(LEADER_LEVEL, true));

        // The late event, or a second snapshot, must not pay it twice
        await deaf.apply(kill);
        await deaf.adopt(authoritative);
        expect(deaf.xp() - xpForLevel(LEADER_LEVEL)).toBe(expectedGain(LEADER_LEVEL, true));
    });
});


describe('authored tutorial EXP without combat inflation', () => {
    it('pays the two level-5 defeats through real level-up flow using the authored yield level', async () => {
        const { engine, playerAdapter, store } = makeEngine();
        playerAdapter.stats = createEntityStats('Pikachu', BALANCE.starterLevel);
        playerAdapter.stats.xp = xpForLevel(BALANCE.starterLevel);
        engine.setExperienceYieldLevel(BALANCE.tutorialExperienceLevel);
        let expected = playerAdapter.stats.xp;
        for (const def of TUTORIAL_FLOOR.enemies) {
            const defeated = { ...makeQuarry(), speciesName: def.species,
                stats: createEntityStats(def.species, def.level) };
            const beforeLevel = playerAdapter.stats.level;
            expected += xpYield(bstOf(def.species), BALANCE.tutorialExperienceLevel, beforeLevel);
            await awardLocally(engine, playerAdapter, defeated);
            expect(xpOf(playerAdapter)).toBe(expected);
            expect(defeated.stats.level).toBe(BALANCE.starterLevel);
        }
        expect(playerAdapter.stats.level).toBeGreaterThanOrEqual(BALANCE.starterLevel + 1);
        expect(store.addMessage).toHaveBeenCalledWith('dungeon.log.exp.level-up', expect.any(Object));
    });

    it('clears the authored reward override and honors the no-XP mode', async () => {
        const { engine, playerAdapter } = makeEngine();
        engine.setExperienceYieldLevel(BALANCE.tutorialExperienceLevel);
        engine.setExperienceYieldLevel(undefined);
        const before = xpOf(playerAdapter);
        await awardLocally(engine, playerAdapter, makeQuarry());
        expect(xpOf(playerAdapter)).toBe(before + expectedGain(LEADER_LEVEL, true));
        engine.setXpDisabled(true);
        engine.setExperienceYieldLevel(BALANCE.tutorialExperienceLevel);
        const stopped = xpOf(playerAdapter);
        await awardLocally(engine, playerAdapter, makeQuarry());
        expect(xpOf(playerAdapter)).toBe(stopped);
    });
});
