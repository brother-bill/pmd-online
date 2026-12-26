import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, recommendedLevel } from '../../../../shared/config/dungeon-registry';
import { DEFAULT_ALLY_TACTIC } from './ally-tactics';
import { EntityGrid } from './entity-grid';
import { createEntityStats, createRosterStats } from './entity-stats-factory';
import type { DungeonEntity, EntityStats, TurnEngineContext } from './entity-types';
import { ItemUseHandler } from './item-use-handler';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { RemotePeerEntity, applyPeerPresenceToMirror } from './remote-peer-entity';
import { StatusEngine } from './status-engine';
import { TurnEngine } from './turn-engine';
import type { DungeonTurnStore } from './dungeon-turn.store';
import { bankedLevel, firstClearEntrant, firstClearLevelCap } from '../progression/first-clear-cap';
import { xpForLevel, xpYield } from '../../../../shared/lib/xp-engine/xp-engine';
import { parseRunStart } from '../../../multiplayer/lib/parse';

/**
 * The first-clear cap in a live run (doc 02 §3.1): what the ENGINE does with
 * a capped body — the XP it earns, the seeds it eats — and what a party's
 * host sees of it. The rule module's own spec is
 * `progression/first-clear-cap.spec.ts`.
 */

const REAL_LEVEL = 30;
const CAP = 20;
const QUARRY = { speciesName: 'Machoke', level: 30 };
const DUNGEON_20 = DUNGEON_REGISTRY.find(def => recommendedLevel(def.index) === CAP)!;

/**
 * The party path needs a dungeon that caps at all: only one recommended for
 * `BALANCE.firstClearCapMinRecommendedLevel` (70) or higher does (owner,
 * 2026-10-06). The boundary one, so "exactly 70 caps" is exercised here too.
 */
const RUN_CAP = BALANCE.firstClearCapMinRecommendedLevel;
const PARTY_LEVEL = RUN_CAP + 10;
const CAPPING = DUNGEON_REGISTRY.find(def => recommendedLevel(def.index) === RUN_CAP)!;
const PARTY_MEMBER = { level: PARTY_LEVEL, xp: xpForLevel(PARTY_LEVEL) } satisfies Partial<PmdRosterEntry>;

function rosterEntry(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'roster-1',
        species: 'Pikachu',
        dexNo: 25,
        level: REAL_LEVEL,
        xp: xpForLevel(REAL_LEVEL),
        moves: ['Thunderbolt', 'Quick Attack', 'Iron Tail', 'Thunder Wave'],
        partySlot: 0,
        isBossRecruit: false,
        recruitedAt: '2026-09-28T00:00:00.000Z',
        ...overrides,
    };
}

/** A body the way the scene builds one: roster → entrant → stats. */
function bodyStats(cap: number | null, overrides: Partial<PmdRosterEntry> = {}): EntityStats {
    return createRosterStats(firstClearEntrant(rosterEntry(overrides), cap));
}

function makeEngine(stats: EntityStats) {
    const store = {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTacticFor: () => DEFAULT_ALLY_TACTIC,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
    };
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats,
        moves: ['Thunderbolt', 'Quick Attack', 'Iron Tail', 'Thunder Wave'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    (engine as unknown as { running: boolean }).running = true;
    return { engine, playerAdapter, store };
}

/** Enough kills of QUARRY to push `xp` past `targetXp`. */
async function earnUntil(engine: TurnEngine, stats: EntityStats, targetXp: number): Promise<void> {
    for (let i = 0; i < 500 && (stats.xp ?? 0) < targetXp; i++) {
        await engine.awardSharedExperience(QUARRY, 1);
    }
    expect(stats.xp ?? 0).toBeGreaterThanOrEqual(targetXp);
}

describe('a capped body earning XP', () => {
    it('banks every point on the real Pokémon', async () => {
        const stats = bodyStats(CAP);
        const { engine } = makeEngine(stats);
        const before = stats.xp!;

        await engine.awardSharedExperience(QUARRY, 1);

        expect(stats.xp!).toBeGreaterThan(before);
        expect(before).toBe(xpForLevel(REAL_LEVEL));
    });

    it('keeps fighting at the cap when the banked XP crosses a real level', async () => {
        const stats = bodyStats(CAP);
        const { engine, playerAdapter, store } = makeEngine(stats);
        const fightingStats = { atk: stats.atk, def: stats.def, maxHp: stats.maxHp };

        await earnUntil(engine, stats, xpForLevel(REAL_LEVEL + 1));

        // The body never grew…
        expect(stats.level).toBe(CAP);
        expect({ atk: stats.atk, def: stats.def, maxHp: stats.maxHp }).toEqual(fightingStats);
        expect(playerAdapter.moves).toEqual([
            'Thunderbolt',
            'Quick Attack',
            'Iron Tail',
            'Thunder Wave',
        ]);
        // …the real Pokémon did, and the log said so in words
        expect(bankedLevel(stats)).toBe(REAL_LEVEL + 1);
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.exp.level-up-banked',
            expect.objectContaining({ level: REAL_LEVEL + 1 }),
        );
        expect(store.addMessage).not.toHaveBeenCalledWith(
            'dungeon.log.exp.level-up',
            expect.anything(),
        );
    });

    it('earns for the Pokémon its XP is banked to: the same award as the real, uncapped body', async () => {
        // The award weighs the receiver's level (doc 01 "One formula from the
        // main games"), and that level is read off the REAL total, so the cap
        // neither inflates nor shrinks what the real Pokémon earns.
        const capped = makeEngine(bodyStats(CAP));
        const native = makeEngine(bodyStats(null));
        const cappedBefore = capped.playerAdapter.stats.xp!;
        const nativeBefore = native.playerAdapter.stats.xp!;

        await capped.engine.awardSharedExperience(QUARRY, 1);
        await native.engine.awardSharedExperience(QUARRY, 1);

        expect(capped.playerAdapter.stats.xp! - cappedBefore).toBe(
            native.playerAdapter.stats.xp! - nativeBefore,
        );
        const atTheCap = xpYield(QUARRY.speciesName, QUARRY.level, xpForLevel(CAP));
        expect(capped.playerAdapter.stats.xp! - cappedBefore).toBeLessThan(atTheCap);
    });

    it('an uncapped body still levels exactly as before', async () => {
        const stats = bodyStats(null, { level: CAP, xp: xpForLevel(CAP + 1) - 1 });
        const { engine, store } = makeEngine(stats);

        await engine.awardSharedExperience(QUARRY, 1);

        expect(stats.level).toBe(CAP + 1);
        expect(stats.levelCap).toBeUndefined();
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.exp.level-up',
            expect.objectContaining({ level: CAP + 1 }),
        );
    });
});

// ─── seeds that change a level ───

function makeItemHarness(itemKey: string) {
    const inventory = [{ itemKey, count: 1 }];
    const store = {
        inventory: () => inventory,
        downedTeammates: () => [],
        removeFromInventory: () => undefined,
        restoreBelly: () => 0,
        terrainData: () => null,
        markExplored: () => undefined,
    } as unknown as DungeonTurnStore;
    const handler = new ItemUseHandler(store, undefined, new StatusEngine(() => 0.5));
    const logged: LogLine[] = [];
    const context = {
        getEntityAt: () => undefined,
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: (key: string | LogLine, params?: LogParams) => {
            logged.push(toLogLine(key, params));
        },
        removeEntity: () => undefined,
        canEntityUseMove: () => true,
        getWeather: () => null,
        getEntitiesById: () => undefined,
        isRunning: () => false,
        getRoomIndex: () => 0,
        getDungeonLevel: () => 1,
        getAllEnemies: () => [],
        warpEntity: () => false,
    } as unknown as TurnEngineContext;
    return { handler, context, logged };
}

function bodyEntity(stats: EntityStats): DungeonEntity {
    return {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 5, y: 5 },
        direction: 'down',
        stats,
        moves: ['Thunderbolt'],
        isPlayer: true,
        isAlly: false,
        isBoss: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

describe('a capped body eating a level seed', () => {
    it('a Joy Seed raises the REAL level; the body stays at the cap', async () => {
        const body = bodyEntity(bodyStats(CAP));
        const atk = body.stats.atk;
        const { handler, context, logged } = makeItemHarness('joy_seed');

        await handler.useItem('joy_seed', body, context);

        expect(body.stats.level).toBe(CAP);
        expect(body.stats.atk).toBe(atk);
        expect(bankedLevel(body.stats)).toBe(REAL_LEVEL + 1);
        expect(logged.map(line => line.key)).toContain('dungeon.log.item.level-up-banked');
    });

    it('a Doom Seed lowers the REAL level; the body stays at the cap while it is still above it', async () => {
        const body = bodyEntity(bodyStats(CAP));
        const { handler, context, logged } = makeItemHarness('doom_seed');

        await handler.useItem('doom_seed', body, context);

        expect(body.stats.level).toBe(CAP);
        expect(body.stats.levelCap).toBe(CAP);
        expect(bankedLevel(body.stats)).toBe(REAL_LEVEL - 1);
        expect(logged.map(line => line.key)).toContain('dungeon.log.item.level-down-banked');
    });

    it('a Doom Seed that brings the real level down to the cap ends the cap', async () => {
        const body = bodyEntity(bodyStats(CAP, { level: CAP + 1, xp: xpForLevel(CAP + 1) }));
        const { handler, context } = makeItemHarness('doom_seed');

        await handler.useItem('doom_seed', body, context);

        expect(body.stats.level).toBe(CAP);
        expect(body.stats.levelCap).toBeUndefined();
        expect(body.stats.xp).toBe(xpForLevel(CAP));
        expect(bankedLevel(body.stats)).toBe(CAP);
    });
});

// ─── the party path ───

/** The combat half of the presence beat, as `DungeonScene.syncPartyPresence` sends it. */
function presenceOf(stats: EntityStats) {
    return {
        hp: stats.hp,
        maxHp: stats.maxHp,
        level: stats.level,
        atk: stats.atk,
        def: stats.def,
        spa: stats.spAtk,
        spd: stats.spDef,
    };
}

function combatView(stats: EntityStats) {
    const { hp, maxHp, level, atk, def, spAtk, spDef } = stats;
    return { hp, maxHp, level, atk, def, spAtk, spDef };
}

describe('a party whose host HAS cleared it: each client caps its own team from its own record', () => {
    it('the newcomer is capped and the veteran is not, in the same dungeon', () => {
        const newcomer = bodyStats(
            firstClearLevelCap(CAPPING, { kind: 'expedition', cleared: false }),
            PARTY_MEMBER,
        );
        const veteran = bodyStats(
            firstClearLevelCap(CAPPING, { kind: 'expedition', cleared: true }),
            PARTY_MEMBER,
        );

        expect(newcomer.level).toBe(RUN_CAP);
        expect(veteran.level).toBe(PARTY_LEVEL);
        expect(veteran.levelCap).toBeUndefined();
    });

    it('is the same answer with the host\'s word spelled out as "cleared"', () => {
        for (const def of [CAPPING, DUNGEON_20]) {
            for (const cleared of [false, true]) {
                expect(
                    firstClearLevelCap(def, { kind: 'expedition', cleared, hostFirstClear: false }),
                ).toBe(firstClearLevelCap(def, { kind: 'expedition', cleared }));
            }
        }
    });

    it('the host swings at the CAPPED body, even with a mirror built from the real level', () => {
        const capped = bodyStats(CAP);
        // Worst case: the host built its mirror from our identity beat,
        // which carries the saved (real) level, before the dungeon's beat.
        const mirror = new RemotePeerEntity('bbb-newcomer', 'Pikachu', REAL_LEVEL, { x: 3, y: 3 });
        expect(mirror.stats.level).toBe(REAL_LEVEL);

        applyPeerPresenceToMirror(mirror, presenceOf(capped));

        expect(combatView(mirror.stats)).toEqual(combatView(capped));
        expect(combatView(mirror.stats)).not.toEqual(
            combatView(createEntityStats('Pikachu', REAL_LEVEL)),
        );
    });

    it('a veteran helping out is mirrored at their real strength', () => {
        const veteran = bodyStats(null);
        const mirror = new RemotePeerEntity('ccc-veteran', 'Pikachu', REAL_LEVEL, { x: 4, y: 3 });

        applyPeerPresenceToMirror(mirror, presenceOf(veteran));

        expect(combatView(mirror.stats)).toEqual(combatView(veteran));
    });
});

/**
 * The host's first clear decides for everyone (owner, 2026-10-05): a veteran
 * cannot carry a newcomer host through at full level. The run start carries
 * `hostFirstClear`, and every client applies it at entry — the same rebuild
 * and the same real-XP banking a solo first clear gets.
 */
describe('a party whose host has NOT cleared it: everyone enters capped', () => {
    /** One member's body, the way its client builds it off the run start. */
    function memberBody(raw: unknown, ownRecord: { cleared: boolean }, overrides: Partial<PmdRosterEntry> = {}) {
        const start = parseRunStart(raw);
        expect(start).not.toBeNull();
        const def = DUNGEON_REGISTRY.find(d => d.id === start!.dungeonId)!;
        return bodyStats(
            firstClearLevelCap(def, {
                kind: 'expedition',
                cleared: ownRecord.cleared,
                hostFirstClear: start!.hostFirstClear === true,
            }),
            { ...PARTY_MEMBER, ...overrides },
        );
    }

    const HOST_FIRST = { dungeonId: CAPPING.id, runSeed: 7, hostFirstClear: true };
    const HOST_CLEARED = { dungeonId: CAPPING.id, runSeed: 7 };

    it('caps a member who HAS cleared it, at the same cap the host enters at', () => {
        const host = memberBody(HOST_FIRST, { cleared: false });
        const veteran = memberBody(HOST_FIRST, { cleared: true });

        expect(host.level).toBe(RUN_CAP);
        expect(veteran.level).toBe(RUN_CAP);
        expect(veteran.levelCap).toBe(RUN_CAP);
        // The rebuild is a native body's at the cap, not the real one scaled down.
        expect(combatView(veteran)).toEqual(
            combatView(bodyStats(null, { level: RUN_CAP, xp: xpForLevel(RUN_CAP) })),
        );
    });

    it('banks the veteran\'s real XP, so the save keeps the real level', async () => {
        const veteran = memberBody(HOST_FIRST, { cleared: true });
        expect(veteran.xp).toBeGreaterThanOrEqual(xpForLevel(PARTY_LEVEL));
        // What persistence writes back is the real level, never the cap.
        expect(bankedLevel(veteran)).toBe(PARTY_LEVEL);

        const { engine } = makeEngine(veteran);
        const before = veteran.xp ?? 0;
        await engine.awardSharedExperience({ speciesName: 'Rattata', level: RUN_CAP }, 1);
        expect(veteran.xp ?? 0).toBeGreaterThan(before);
        expect(veteran.level).toBe(RUN_CAP);
        expect(bankedLevel(veteran)).toBeGreaterThanOrEqual(PARTY_LEVEL);
    });

    it('leaves a member already under the cap exactly as saved', () => {
        const saved = rosterEntry({ level: 12, xp: xpForLevel(12) });
        const cap = firstClearLevelCap(CAPPING, {
            kind: 'expedition',
            cleared: true,
            hostFirstClear: true,
        });
        expect(firstClearEntrant(saved, cap)).toBe(saved);
        expect(memberBody(HOST_FIRST, { cleared: true }, { level: 12, xp: xpForLevel(12) }).levelCap)
            .toBeUndefined();
    });

    it('changes nothing when the host has cleared it: the veteran is uncapped again', () => {
        expect(memberBody(HOST_CLEARED, { cleared: true }).level).toBe(PARTY_LEVEL);
        expect(memberBody(HOST_CLEARED, { cleared: false }).level).toBe(RUN_CAP);
    });

    it('a host on an older build sends no field, which reads as each member\'s own record', () => {
        // Byte-for-byte what a pre-field host broadcasts.
        const older = parseRunStart(JSON.parse(JSON.stringify(HOST_CLEARED)));
        expect(older).toEqual(HOST_CLEARED);
        expect(older!.hostFirstClear).toBeUndefined();
        expect(memberBody(HOST_CLEARED, { cleared: true }).levelCap).toBeUndefined();
    });

    it('the pit and a raid never take it, whatever the host says', () => {
        for (const kind of ['pit', 'raid', 'dojo'] as const) {
            expect(
                firstClearLevelCap(CAPPING, { kind, cleared: true, hostFirstClear: true }),
                kind,
            ).toBeNull();
        }
    });

    /**
     * Below the threshold the exchange may still run and the run start may
     * still carry `hostFirstClear`, but nobody is capped (owner, 2026-10-06).
     */
    describe('in a dungeon recommended below Lv 70', () => {
        const LOW_FIRST = { dungeonId: DUNGEON_20.id, runSeed: 7, hostFirstClear: true };
        const LOW_CLEARED = { dungeonId: DUNGEON_20.id, runSeed: 7 };

        it('an uncleared member caps nobody: the host, the veteran and the newcomer enter at their own level', () => {
            for (const cleared of [false, true]) {
                const body = memberBody(LOW_FIRST, { cleared });
                expect(body.level, `cleared=${cleared}`).toBe(PARTY_LEVEL);
                expect(body.levelCap, `cleared=${cleared}`).toBeUndefined();
            }
        });

        it('a late joiner who has not cleared it enters uncapped', () => {
            const lateJoiner = memberBody(LOW_CLEARED, { cleared: false });
            expect(lateJoiner.level).toBe(PARTY_LEVEL);
            expect(lateJoiner.levelCap).toBeUndefined();
        });

        it('the host mirrors every member at full strength', () => {
            const newcomer = memberBody(LOW_FIRST, { cleared: false });
            const mirror = new RemotePeerEntity('ddd-newcomer', 'Pikachu', PARTY_LEVEL, { x: 3, y: 3 });

            applyPeerPresenceToMirror(mirror, presenceOf(newcomer));

            expect(combatView(mirror.stats)).toEqual(combatView(bodyStats(null, PARTY_MEMBER)));
        });
    });
});
