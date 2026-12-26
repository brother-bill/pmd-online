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
import { experienceCatchUp, xpForLevel, xpYield } from '../../../../shared/lib/xp-engine/xp-engine';
import { FloorHost, type HostStrikeOutcome } from '../../../multiplayer/lib/floor-host';
import {
    applyEvent,
    initialFloorState,
    participantsFor,
    regularOnlyKill,
    seedEnemies,
    upsertPeer,
} from '../../../multiplayer/lib/floor-state';
import { parseFloorSnapshot } from '../../../multiplayer/lib/parse';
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

/** Worth more than 1 EXP to the leader, so half of it is less than all of it. */
const QUARRY = { speciesName: 'Bidoof', level: 5 };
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

/**
 * What one recipient at the floor of `receiverLevel` should get for QUARRY:
 * the whole award to every member (doc 01 "EXP", doc 03 §5), here the main
 * games' formula, which an engine with no share set pays.
 */
function expectedGain(receiverLevel: number, shares = 1): number {
    const total = xpYield(QUARRY.speciesName, QUARRY.level, xpForLevel(receiverLevel));
    return Math.max(1, Math.round(total / shares));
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
function awardLocally(engine: TurnEngine, defeated: unknown): Promise<void> {
    return (
        engine as unknown as {
            awardExperience(defeated: unknown): Promise<void>;
        }
    ).awardExperience(defeated);
}

describe('shared EXP award (a teammate landed the kill)', () => {
    it('pays our leader and our allies the whole award each', async () => {
        const { engine, playerAdapter, grid } = makeEngine();
        const ally = makeAlly(grid);

        await engine.awardSharedExperience(QUARRY, 2);

        expect(xpOf(playerAdapter)).toBe(
            xpForLevel(LEADER_LEVEL) + expectedGain(LEADER_LEVEL),
        );
        // The ally keeps the classic 50% — being on the other client's kill
        // doesn't change how a party splits its own share.
        expect(xpOf(ally)).toBe(xpForLevel(LEADER_LEVEL) + expectedGain(LEADER_LEVEL));
    });

    it('puts a total below its level right and pays on top of it (player report 2026-12-22)', async () => {
        const { engine, playerAdapter, grid } = makeEngine();
        const ally = makeAlly(grid);
        // What a save holds from a Joy Ribbon hit on a new recruit before the fix.
        ally.stats.xp = 7;

        await engine.awardSharedExperience(QUARRY, 1);

        expect(ally.stats.xp).toBe(xpForLevel(LEADER_LEVEL) + expectedGain(LEADER_LEVEL));
        expect(ally.stats.xp).toBe(playerAdapter.stats.xp);
    });

    it("pays the floor's share of EoS's award (setExperienceLadderScale), the main games' formula when none is set (owner 2026-12-09, 2026-12-26)", async () => {
        const opening = makeEngine();
        const openingAlly = makeAlly(opening.grid);
        opening.engine.setExperienceLadderScale(1);
        await opening.engine.awardSharedExperience(QUARRY, 1);
        const full = xpYield(QUARRY.speciesName, QUARRY.level, xpForLevel(LEADER_LEVEL), 1);
        expect(full).toBeGreaterThan(expectedGain(LEADER_LEVEL));
        expect(xpOf(opening.playerAdapter)).toBe(xpForLevel(LEADER_LEVEL) + full);
        expect(xpOf(openingAlly)).toBe(xpForLevel(LEADER_LEVEL) + full);

        const unset = makeEngine();
        unset.engine.setExperienceLadderScale(undefined);
        await unset.engine.awardSharedExperience(QUARRY, 1);
        expect(xpOf(unset.playerAdapter)).toBe(xpForLevel(LEADER_LEVEL) + expectedGain(LEADER_LEVEL));

        // A floor of another run on the same engine goes back to the formula.
        opening.engine.setExperienceLadderScale(undefined);
        const before = xpOf(opening.playerAdapter);
        await opening.engine.awardSharedExperience(QUARRY, 1);
        expect(xpOf(opening.playerAdapter)).toBe(before + xpYield(QUARRY.speciesName, QUARRY.level, before));

        expect(() => opening.engine.setExperienceLadderScale(0)).toThrow();
        expect(() => opening.engine.setExperienceLadderScale(Number.NaN)).toThrow();
    });

    it('pays each member at its own level: a low-level teammate earns far more beside a strong leader (owner 2026-12-26)', async () => {
        const { engine, grid, playerAdapter } = makeEngine();
        const ally = makeAlly(grid);
        const [leaderLevel, allyLevel] = [70, 25];
        playerAdapter.stats.level = leaderLevel;
        playerAdapter.stats.xp = xpForLevel(leaderLevel);
        ally.stats.level = allyLevel;
        ally.stats.xp = xpForLevel(allyLevel);
        await engine.awardSharedExperience({ speciesName: 'Machoke', level: 70 }, 1);

        expect(xpOf(ally) - xpForLevel(allyLevel)).toBe(133);
        expect(xpOf(playerAdapter) - xpForLevel(leaderLevel)).toBe(55);
    });

    it('pays what the foe is worth on its floor, on our kill and a teammate\'s alike (doc 106 §3.1)', async () => {
        const at = LEADER_LEVEL;
        const paid = (factor: number) => xpForLevel(at) + xpYield(QUARRY.speciesName, QUARRY.level, xpForLevel(at), BALANCE.pitExp.scale * factor);
        expect(paid(0.5)).toBeLessThan(paid(1));

        for (const [strength, total] of [[{ stats: 0.6, exp: 0.5 }, paid(0.5)], [undefined, paid(1)]] as const) {
            const ours = makeEngine();
            ours.engine.setExperienceLadderScale(BALANCE.pitExp.scale);
            const quarry = makeQuarry();
            await awardLocally(ours.engine, { ...quarry, stats: { ...quarry.stats, strength } });
            expect(xpOf(ours.playerAdapter)).toBe(total);

            const theirs = makeEngine();
            theirs.engine.setExperienceLadderScale(BALANCE.pitExp.scale);
            await theirs.engine.awardSharedExperience({ ...QUARRY, expFactor: strength?.exp }, 2);
            expect(xpOf(theirs.playerAdapter)).toBe(total);
        }
    });

    it("pays the Pit's catch-up to a member below the foe's level, by its own level (owner 2026-12-19)", async () => {
        // The leader is level 10; a level-20 quarry trails it by 10 levels.
        const strong = { speciesName: QUARRY.speciesName, level: LEADER_LEVEL + 10 };
        const rule = BALANCE.pitExp.catchUp;
        const pit = makeEngine();
        const pitAlly = makeAlly(pit.grid);
        // The ally trails further than the leader: level 6, 14 under the quarry.
        const allyLevel = 6;
        pitAlly.stats.level = allyLevel;
        pitAlly.stats.xp = xpForLevel(allyLevel);
        pit.engine.setExperienceLadderScale(BALANCE.pitExp.scale);
        pit.engine.setExperienceCatchUp(rule);
        await pit.engine.awardSharedExperience(strong, 1);

        const multiplier = experienceCatchUp(strong.level, LEADER_LEVEL, rule);
        expect(multiplier).toBe(2 ** (10 / rule.levelsPerDoubling));
        const caughtUp = xpYield(strong.speciesName, strong.level, xpForLevel(LEADER_LEVEL), BALANCE.pitExp.scale * multiplier);
        const plain = xpYield(strong.speciesName, strong.level, xpForLevel(LEADER_LEVEL), BALANCE.pitExp.scale);
        expect(caughtUp).toBeGreaterThan(plain * 2);
        expect(xpOf(pit.playerAdapter)).toBe(xpForLevel(LEADER_LEVEL) + caughtUp);
        // Each member by its own level: the ally is paid at its own.
        expect(experienceCatchUp(strong.level, allyLevel, rule)).toBeGreaterThan(multiplier);
        expect(xpOf(pitAlly)).toBe(xpForLevel(allyLevel) + xpYield(
            strong.speciesName,
            strong.level,
            xpForLevel(allyLevel),
            BALANCE.pitExp.scale * experienceCatchUp(strong.level, allyLevel, rule),
        ));

        // A quarry below the leader pays the share alone, catch-up or not.
        const weak = makeEngine();
        weak.engine.setExperienceLadderScale(BALANCE.pitExp.scale);
        weak.engine.setExperienceCatchUp(rule);
        await weak.engine.awardSharedExperience(QUARRY, 1);
        expect(xpOf(weak.playerAdapter)).toBe(
            xpForLevel(LEADER_LEVEL) + xpYield(QUARRY.speciesName, QUARRY.level, xpForLevel(LEADER_LEVEL), BALANCE.pitExp.scale),
        );

        // Unset (every other run) pays the award as it stands.
        const none = makeEngine();
        none.engine.setExperienceLadderScale(BALANCE.pitExp.scale);
        none.engine.setExperienceCatchUp(undefined);
        await none.engine.awardSharedExperience(strong, 1);
        expect(xpOf(none.playerAdapter)).toBe(xpForLevel(LEADER_LEVEL) + plain);

        expect(() => none.engine.setExperienceCatchUp({ levelsPerDoubling: 0, maxMultiplier: 4 })).toThrow();
        expect(() => none.engine.setExperienceCatchUp({ levelsPerDoubling: 2, maxMultiplier: 0.5 })).toThrow();
        expect(() => none.engine.setExperienceCatchUp({ levelsPerDoubling: Number.NaN, maxMultiplier: 4 })).toThrow();
    });

    it('pays a teammate\'s kill exactly what our own kill pays', async () => {
        const mine = makeEngine();
        const theirs = makeEngine();

        await awardLocally(mine.engine, makeQuarry());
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
                amount: expectedGain(LEADER_LEVEL),
                remaining: next - xpOf(playerAdapter),
                level: LEADER_LEVEL + 1,
            }),
        );
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.exp.gained-next',
            expect.objectContaining({
                amount: expectedGain(LEADER_LEVEL),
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
            expectedGain(LEADER_LEVEL),
        );

        const before = BALANCE.multiplayerXpShare;
        setShareMode('split');
        try {
            const split = makeEngine();
            await split.engine.awardSharedExperience(QUARRY, 2);
            expect(xpOf(split.playerAdapter) - xpForLevel(LEADER_LEVEL)).toBe(
                expectedGain(LEADER_LEVEL, 2),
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
                await awardLocally(engine, makeQuarry());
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
        return seedEnemies(state, [{ enemyId: 'enemy-9', pos: { x: 6, y: 6 }, dir: 'down', species: QUARRY.speciesName, level: QUARRY.level, shiny: false }]);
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
        expect(gained.host).toBe(expectedGain(LEADER_LEVEL));
        expect(gained.peer).toBe(gained.host);
        expect(gained.far).toBe(0);
    });

    it('the peer kills: both fighters gain, the bystander gains nothing', async () => {
        const gained = await playOut(PEER);
        expect(gained.participants.sort()).toEqual([HOST, PEER]);
        expect(gained.peer).toBe(expectedGain(LEADER_LEVEL));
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
        expect(deaf.xp() - xpForLevel(LEADER_LEVEL)).toBe(expectedGain(LEADER_LEVEL));

        // The late event, or a second snapshot, must not pay it twice
        await deaf.apply(kill);
        await deaf.adopt(authoritative);
        expect(deaf.xp() - xpForLevel(LEADER_LEVEL)).toBe(expectedGain(LEADER_LEVEL));
    });
});


describe('authored tutorial EXP without combat inflation', () => {
    it('pays the two level-5 defeats through real level-up flow using the authored yield level', async () => {
        const { engine, playerAdapter, store } = makeEngine();
        playerAdapter.stats = createEntityStats('Pikachu', BALANCE.starterLevel);
        playerAdapter.stats.xp = xpForLevel(BALANCE.starterLevel);
        engine.setExperienceYieldLevel(BALANCE.tutorialExperienceLevel);
        engine.setExperienceLadderScale(BALANCE.eosExpLadderScale);
        let expected = playerAdapter.stats.xp;
        for (const def of TUTORIAL_FLOOR.enemies) {
            const defeated = { ...makeQuarry(), speciesName: def.species,
                stats: createEntityStats(def.species, def.level) };
            expected += xpYield(def.species, BALANCE.tutorialExperienceLevel, expected, BALANCE.eosExpLadderScale);
            await awardLocally(engine, defeated);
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
        await awardLocally(engine, makeQuarry());
        expect(xpOf(playerAdapter)).toBe(before + expectedGain(LEADER_LEVEL));
        engine.setXpDisabled(true);
        engine.setExperienceYieldLevel(BALANCE.tutorialExperienceLevel);
        const stopped = xpOf(playerAdapter);
        await awardLocally(engine, makeQuarry());
        expect(xpOf(playerAdapter)).toBe(stopped);
    });
});

// ─── the host's regular-only verdict (owner 2026-12-07) ───

describe('half EXP for regular attacks alone follows the floor host', () => {
    const ENEMY = 'enemy-9';

    function seedFloor(): FloorSimState {
        let state = initialFloorState(2, HOST);
        state = upsertPeer(state, HOST, { x: 5, y: 6 }, 0);
        state = upsertPeer(state, PEER, { x: 7, y: 6 }, 0);
        state = seedEnemies(state, [{ enemyId: ENEMY, pos: { x: 6, y: 6 }, dir: 'down', species: QUARRY.speciesName, level: QUARRY.level, shiny: false }]);
        // Both were in the fight (`xp-participants.spec.ts` covers who is).
        return { ...state, enemyParticipants: { [ENEMY]: [HOST, PEER] } };
    }

    /** One host-resolved strike on the enemy, `regular` or a move. */
    function strike(damage: number, hpAfter: number, regular: boolean): HostStrikeOutcome {
        return {
            moveName: regular ? 'Tackle' : 'Ember',
            ...(regular ? { regular: true } : {}),
            direction: 'right',
            at: { x: 5, y: 6 },
            strikes: [{ vfx: [], hits: [{ targetEnemyId: ENEMY, damage, hpAfter, ...(hpAfter === 0 ? { fainted: true } : {}) }] }],
            log: [],
            defeats: hpAfter === 0 ? [ENEMY] : [],
        };
    }

    /** Each client's credit (dungeon.scene.creditSharedDefeat), off ITS state. */
    async function payEveryone(state: FloorSimState): Promise<number[]> {
        const gains: number[] = [];
        for (const peerId of [HOST, PEER]) {
            const { engine, playerAdapter } = makeEngine();
            const roster = participantsFor(state, ENEMY);
            if (roster.includes(peerId)) {
                await engine.awardSharedExperience(QUARRY, roster.length, regularOnlyKill(state.enemyRegularOnly, ENEMY));
            }
            gains.push(xpOf(playerAdapter) - xpForLevel(LEADER_LEVEL));
        }
        return gains;
    }

    function half(): number {
        const total = xpYield(QUARRY.speciesName, QUARRY.level, xpForLevel(LEADER_LEVEL));
        return Math.max(1, Math.round(total * BALANCE.regularOnlyExpScale));
    }

    function play(strikes: { from: string; outcome: HostStrikeOutcome }[], start = seedFloor(), host = new FloorHost(2)) {
        let state = start;
        let seq = 0;
        const defeats: FloorEvent[] = [];
        for (const { from, outcome } of strikes) {
            for (const event of host.resolvedStrike(state, from, ++seq, outcome)) {
                state = applyEvent(state, event);
                if (event.body.kind === 'enemyDefeated') defeats.push(event);
            }
        }
        return { state, defeats };
    }

    it('regular attacks alone, from both teammates: every team is paid half', async () => {
        const { state, defeats } = play([
            { from: PEER, outcome: strike(6, 10, true) },
            { from: HOST, outcome: strike(6, 4, true) },
            { from: PEER, outcome: strike(6, 0, true) },
        ]);
        expect(defeats).toHaveLength(1);
        expect(defeats[0].body).toMatchObject({ kind: 'enemyDefeated', regularOnly: true });
        expect(await payEveryone(state)).toEqual([half(), half()]);
        expect(half()).toBeLessThan(expectedGain(LEADER_LEVEL));
    });

    it('a teammate’s move, then a regular finisher: every team is paid in full', async () => {
        const { state, defeats } = play([
            { from: PEER, outcome: strike(6, 10, false) },
            { from: HOST, outcome: strike(10, 0, true) },
        ]);
        expect(defeats[0].body).toMatchObject({ regularOnly: false });
        expect(await payEveryone(state)).toEqual([expectedGain(LEADER_LEVEL), expectedGain(LEADER_LEVEL)]);
    });

    it('a thrown-item kill pays in full', async () => {
        let state = seedFloor();
        const host = new FloorHost(2);
        ({ state } = play([{ from: PEER, outcome: strike(6, 10, true) }], state, host));
        const events = host.throwItem(
            state,
            HOST,
            7,
            { kind: 'throwItem', direction: 'right', itemKey: 'gravelrock' },
            () => ({
                direction: 'right',
                at: { x: 5, y: 6 },
                flight: { from: { x: 5, y: 6 }, to: { x: 6, y: 6 }, pierce: false, impactMs: 100 },
                hits: [{ targetEnemyId: ENEMY, damage: 10, hpAfter: 0, fainted: true }],
                log: [],
                defeats: [ENEMY],
            }),
        );
        for (const event of events) state = applyEvent(state, event);
        expect(events.map(event => event.body)).toContainEqual(expect.objectContaining({ kind: 'enemyDefeated', regularOnly: false }));
        expect(await payEveryone(state)).toEqual([expectedGain(LEADER_LEVEL), expectedGain(LEADER_LEVEL)]);
    });

    it('regular hits, then a trap or a tick finishes it: the verdict is full', () => {
        const host = new FloorHost(2);
        let { state } = play([{ from: PEER, outcome: strike(6, 10, true) }], seedFloor(), host);
        // The host's own tick or trap: the HP drops, then its KO is reported.
        state = applyEvent(state, host.setEnemyHp(ENEMY, 0));
        const reported = host.validate(state, HOST, { kind: 'defeatEnemy', enemyId: ENEMY, byPlayer: false });
        for (const event of reported) state = applyEvent(state, event);
        expect(reported.map(event => event.body)).toContainEqual(
            expect.objectContaining({ kind: 'enemyDefeated', regularOnly: false }),
        );
        expect(regularOnlyKill(state.enemyRegularOnly, ENEMY)).toBe(false);
    });

    it('a trap’s damage between regular hits: the regular finisher pays in full', () => {
        const host = new FloorHost(2);
        let { state } = play([{ from: PEER, outcome: strike(6, 10, true) }], seedFloor(), host);
        state = applyEvent(state, host.setEnemyHp(ENEMY, 7));
        const { defeats } = play([{ from: HOST, outcome: strike(7, 0, true) }], state, host);
        expect(defeats[0].body).toMatchObject({ regularOnly: false });
    });

    it('the ledger survives a snapshot and a host change', () => {
        // Two regular hits under the first host; the second host adopts the
        // snapshot (through the wire's own parser) and lands the finisher.
        const first = play([
            { from: HOST, outcome: strike(6, 10, true) },
            { from: PEER, outcome: strike(6, 4, true) },
        ]);
        const adopted = parseFloorSnapshot(JSON.parse(JSON.stringify(first.state)))!;
        expect(adopted.enemyRegularOnly).toEqual({ [ENEMY]: 4 });
        const successor = new FloorHost(2, adopted.seq);
        const clean = play([{ from: PEER, outcome: strike(6, 0, true) }], adopted, successor);
        expect(clean.defeats[0].body).toMatchObject({ regularOnly: true });

        // …and a move the first host saw still counts after the change.
        const moved = play([{ from: HOST, outcome: strike(6, 10, false) }]);
        const adoptedMoved = parseFloorSnapshot(JSON.parse(JSON.stringify(moved.state)))!;
        const after = play([{ from: PEER, outcome: strike(10, 0, true) }], adoptedMoved, new FloorHost(2, adoptedMoved.seq));
        expect(after.defeats[0].body).toMatchObject({ regularOnly: false });
    });

    it('a defeat from an older host (no verdict) pays in full', async () => {
        const fought = seedFloor();
        const state = applyEvent(fought, {
            seq: fought.seq + 1,
            floor: 2,
            body: { kind: 'enemyDefeated', enemyId: ENEMY, byPeerId: PEER, participants: [HOST, PEER] },
        });
        expect(await payEveryone(state)).toEqual([expectedGain(LEADER_LEVEL), expectedGain(LEADER_LEVEL)]);
    });
});
