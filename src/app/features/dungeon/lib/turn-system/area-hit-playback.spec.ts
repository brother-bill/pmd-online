import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../../shared/config/balance.config';
import { AppEvents, EventBus } from '../../../../shared/events';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { AreaHitPlayback } from './area-hit-playback';
import { resultImpactDelayMs, type CombatResult } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, EntityStatus, ShownStatStages } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import type { PPTracker } from './pp-tracker';
import { STATUS_META } from './status-engine';
import { hitLogGroups } from './replicated-hits';
import { TurnEngine, type PlayerStrike } from './turn-engine';
import { printedParams } from '../../../../../testing/log-text';
import { specFloorTileAt } from '../../../../../testing/spec-rooms';

/**
 * An area move's hits, played one target at a time (doc 07 §3.5, #3268):
 * a 3-target Powder Snow from the leader, on a fake clock. Target i's flash,
 * number, status icon, status beam, log lines and HUD HP all show at the hit
 * frame + `aoeHitStaggerMs(i)` (Powder Snow is a `special`: no flight), the
 * swing ends after the last of them, and a single target is unchanged. A
 * 3-target Growl does the same with each foe's stat arrows, and a scene's
 * line for a faint follows the hit that caused it.
 */

const HIT_FRAME_MS = 20;
const ANIM_MS = 60;
const FLASH_MS = 10;
const STAGGER = BALANCE.aoeHitStaggerMs;
/**
 * Freeze lands quietly (no `StatusMeta.beam`), so for the length of this
 * spec it borrows one, and the beam's timing can be read off `PLAY_BEAM`.
 */
const FREEZE_BEAM = 'spec-freeze-beam';

interface Seen {
    at: number;
    what: string;
}

function body(
    id: string,
    species: string,
    position: GridPosition,
    isPlayer: boolean,
    seen: Seen[],
    move = 'Powder Snow',
): DungeonEntity {
    const started = Date.now();
    return {
        id, isPlayer, isAlly: false, speciesName: species, pokemonId: '0019',
        position: { ...position },
        direction: 'right',
        stats: { ...createEntityStats(species, 20), hp: 500, maxHp: 500 },
        moves: [move],
        statuses: [],
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: vi.fn(() => new Promise<void>(resolve => setTimeout(resolve, ANIM_MS))),
        getAttackHitDelayMs: () => HIT_FRAME_MS,
        playDamageFlash: vi.fn(() => {
            seen.push({ at: Date.now() - started, what: `flash:${id}` });
            return new Promise<void>(resolve => setTimeout(resolve, FLASH_MS));
        }),
        updateStatusIndicator: vi.fn((statuses: EntityStatus[]) => {
            seen.push({ at: Date.now() - started, what: `icon:${id}:${statuses.map(s => s.type).join('+')}` });
        }),
        showStatStageChange: vi.fn((changes: Record<string, number>) => {
            seen.push({ at: Date.now() - started, what: `arrows:${id}:${Object.keys(changes).join('+')}` });
        }),
        // What the badge row's persistent arrows read: a held Attack stage, or `live`.
        showStatStages: vi.fn((reading: ShownStatStages | null) => {
            seen.push({ at: Date.now() - started, what: `stages:${id}:${reading?.statStages.atk ?? 'live'}` });
        }),
        destroy: vi.fn(),
    };
}

/**
 * The leader at (5,5) facing right; one foe per tile, nearest first.
 * `onDefeated` stands in for the scene's own `ENTITY_DEFEATED` handler.
 */
function harness(
    foeTiles: GridPosition[],
    { move = 'Powder Snow', onDefeated }: { move?: string; onDefeated?: (engine: TurnEngine, id: string) => void } = {},
) {
    const seen: Seen[] = [];
    const started = Date.now();
    const at = () => Date.now() - started;
    const player = body('player', 'Snorunt', { x: 5, y: 5 }, true, seen, move);
    const species = ['Rattata', 'Pidgey', 'Spearow'];
    const foes = foeTiles.map((tile, i) => body(`foe${i}`, species[i]!, tile, false, seen));
    const grid = new EntityGrid();
    grid.add(player);
    for (const foe of foes) grid.add(foe);
    const log: { at: number; line: LogLine }[] = [];
    const hud: { at: number; hp: Record<string, number> }[] = [];
    const store = {
        inventory: () => [], currentWeather: () => null, turnNumber: () => 1,
        phase: () => 'player', addDamageTrace: vi.fn(),
        addMessage: vi.fn((key: string | LogLine, params?: LogLine['params']) => {
            log.push({ at: at(), line: typeof key === 'string' ? { key, params } : key });
        }),
        syncEntities: vi.fn((snapshots: { id: string; stats: { hp: number } }[]) => {
            hud.push({ at: at(), hp: Object.fromEntries(snapshots.map(s => [s.id, s.stats.hp])) });
        }),
    };
    const tiles = { getTileAt: specFloorTileAt };
    const engine = new TurnEngine(store as never, grid, tiles as never, player as never, {} as never);
    engine.setEnemies(foes);
    engine.localPeerId = () => 'self';
    const internal = engine as unknown as {
        attackMirror: { action: EntityAction; sent: boolean } | null;
        snapshotEntities(): { id: string; stats: { hp: number } }[];
        ppTracker: PPTracker;
        executeAttackStrike(action: EntityAction, deductPp: boolean): Promise<void>;
        defeatEntity(target: DungeonEntity): Promise<void>;
    };
    internal.ppTracker.initEntity(player.id, player.moves);

    const numbers: Seen[] = [];
    vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, data: Record<string, unknown>) => {
        if (event === AppEvents.ENTITY_DAMAGED) {
            // Where the scene puts the number: `showDamageNumber`'s delay.
            numbers.push({ at: at() + ((data['visualDelayMs'] as number | undefined) ?? 0), what: `number:${String(data['entityId'])}` });
        }
        if (event === AppEvents.PLAY_BEAM && data['key'] === FREEZE_BEAM) {
            const tile = data['to'] as GridPosition;
            const hit = foes.find(f => f.position.x === tile.x && f.position.y === tile.y);
            seen.push({ at: at(), what: `beam:${hit?.id ?? '?'}` });
        }
        if (event === AppEvents.ENTITY_DEFEATED) onDefeated?.(engine, data['entityId'] as string);
        return true;
    }) as never);

    const strike = () => internal.executeAttackStrike({ type: 'attack', moveName: move, direction: 'right' }, true);
    return { engine, internal, player, foes, seen, numbers, log, hud, strike, at };
}

/** When each foe's lines reached the log: every line that names it. */
function logTimes(log: { at: number; line: LogLine }[], species: string): number[] {
    return [...new Set(log.filter(({ line }) => printedParams(line).includes(species)).map(e => e.at))];
}

describe('area moves: playback one target at a time', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        // Low enough that every target is hit and frozen.
        setGameplayRng(() => 0.01);
        STATUS_META.freeze.beam = FREEZE_BEAM;
    });
    afterEach(() => {
        delete STATUS_META.freeze.beam;
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('a 3-target Powder Snow shows each target its stagger after the one before, and the swing waits for the last', async () => {
        const h = harness([{ x: 6, y: 5 }, { x: 5, y: 3 }, { x: 8, y: 8 }]);
        let ended: number | undefined;
        const pending = h.strike().then(() => void (ended = h.at()));
        await vi.runAllTimersAsync();
        await pending;

        const landsAt = [0, 1, 2].map(i => HIT_FRAME_MS + i * STAGGER);
        for (const [i, foe] of h.foes.entries()) {
            expect(foe.stats.hp, foe.id).toBeLessThan(500);
            expect(foe.statuses?.map(s => s.type), foe.id).toContain('freeze');
            const times = (what: string) => h.seen.filter(s => s.what === what).map(s => s.at);
            expect(times(`flash:${foe.id}`), `flash ${foe.id}`).toEqual([landsAt[i]]);
            expect(h.numbers.filter(n => n.what === `number:${foe.id}`).map(n => n.at), `number ${foe.id}`)
                .toEqual([landsAt[i]]);
            expect(times(`beam:${foe.id}`), `beam ${foe.id}`).toEqual([landsAt[i]]);
            expect(times(`icon:${foe.id}:freeze`), `icon ${foe.id}`).toEqual([landsAt[i]]);
            expect(logTimes(h.log, foe.speciesName), `log ${foe.id}`).toEqual([landsAt[i]]);
        }

        // The log reads in hit order, each target's lines together.
        const owner = (line: LogLine) => h.foes.findIndex(f => printedParams(line).includes(f.speciesName));
        const owners = h.log.map(e => owner(e.line)).filter(i => i >= 0);
        expect(owners).toEqual([...owners].sort());
        expect(new Set(owners)).toEqual(new Set([0, 1, 2]));

        // The HUD holds each foe's HP until its own hit lands.
        const hpAt = (t: number, id: string) => {
            const synced = h.hud.filter(s => s.at <= t);
            return synced[synced.length - 1]?.hp[id];
        };
        expect(hpAt(landsAt[1]! - 1, 'foe1')).toBe(500);
        expect(hpAt(landsAt[1]!, 'foe1')).toBe(h.foes[1]!.stats.hp);
        expect(hpAt(landsAt[2]! - 1, 'foe2')).toBe(500);
        expect(hpAt(landsAt[2]!, 'foe2')).toBe(h.foes[2]!.stats.hp);

        // The last flash, not the swing (60ms), ends the strike: n targets
        // cost (n - 1) × the stagger more.
        expect(ended).toBe(landsAt[2]! + FLASH_MS);
    });

    it('a target the move knocks out faints after its own hit, once every hit has landed', async () => {
        const h = harness([{ x: 6, y: 5 }, { x: 5, y: 3 }, { x: 8, y: 8 }]);
        h.foes[1]!.stats.hp = 1;
        const faints: Seen[] = [];
        vi.spyOn(h.internal, 'defeatEntity').mockImplementation(async target => {
            faints.push({ at: h.at(), what: target.id });
        });
        const pending = h.strike();
        await vi.runAllTimersAsync();
        await pending;
        expect(faints).toEqual([{ at: HIT_FRAME_MS + 2 * STAGGER + FLASH_MS, what: 'foe1' }]);
        expect(logTimes(h.log, 'Pidgey')).toEqual([HIT_FRAME_MS + STAGGER]);
    });

    it.each(['flash', 'faint'] as const)('a %s whose animation never ends costs its bound, not the round', async stuck => {
        const h = harness([{ x: 6, y: 5 }, { x: 5, y: 3 }, { x: 8, y: 8 }]);
        h.engine.isXpDisabled = () => true;
        const foe = h.foes[1]!;
        foe.stats.hp = 1;
        const never = () => new Promise<void>(() => undefined);
        if (stuck === 'flash') foe.playDamageFlash = never;
        else foe.playFaint = never;
        const pending = h.strike();
        await vi.runAllTimersAsync();
        await pending;
        expect(foe.destroy).toHaveBeenCalled();
        expect(h.engine.getPacingReport().stallsByLabel).toEqual({ [stuck === 'flash' ? 'damage-flash' : 'faint']: 1 });
    });

    it("a scene's own line for a faint (an outlaw's, an escort's) prints with the hit that caused it", async () => {
        const h = harness([{ x: 6, y: 5 }, { x: 5, y: 3 }, { x: 8, y: 8 }], {
            onDefeated: (engine, id) => engine.addLocalMessage('dungeon.log.mission.outlaw-defeated', { id }),
        });
        h.foes[1]!.stats.hp = 1;
        vi.spyOn(h.internal, 'defeatEntity').mockResolvedValue();
        const pending = h.strike();
        await vi.runAllTimersAsync();
        await pending;
        const outlaw = h.log.filter(e => e.line.key === 'dungeon.log.mission.outlaw-defeated');
        expect(outlaw.map(e => [e.at, e.line.params?.['id']])).toEqual([[HIT_FRAME_MS + STAGGER, 'foe1']]);
        // Right after the faint it follows, never above that hit's own lines.
        const keys = h.log.map(e => e.line.key);
        expect(keys[keys.indexOf('dungeon.log.mission.outlaw-defeated') - 1]).toBe('dungeon.log.combat.fainted');
    });

    it('a 3-target Growl pops each foe\'s stat arrows, and moves its persistent ones, as its own hit lands', async () => {
        const h = harness([{ x: 6, y: 5 }, { x: 5, y: 3 }, { x: 8, y: 8 }], { move: 'Growl' });
        const neutral = h.foes[0]!.stats.statStages.atk;
        const pending = h.strike();
        await vi.runAllTimersAsync();
        await pending;

        const landsAt = [0, 1, 2].map(i => HIT_FRAME_MS + i * STAGGER);
        for (const [i, foe] of h.foes.entries()) {
            expect(foe.stats.statStages.atk, foe.id).toBeLessThan(neutral);
            expect(h.seen.filter(s => s.what === `arrows:${foe.id}:atk`).map(s => s.at), `arrows ${foe.id}`)
                .toEqual([landsAt[i]]);
            expect(logTimes(h.log, foe.speciesName), `log ${foe.id}`).toEqual([landsAt[i]]);
        }

        // The badge row reads `showStatStages`' reading when one is held, the
        // live stats otherwise: a later foe keeps its neutral Attack until
        // its own hit lands, and every row reads live again after the last.
        const readsAt = (foe: DungeonEntity, t: number): number => {
            const held = h.seen.filter(s => s.at <= t && s.what.startsWith(`stages:${foe.id}:`)).pop();
            const value = held?.what.split(':')[2];
            return value === undefined || value === 'live' ? foe.stats.statStages.atk : Number(value);
        };
        expect(h.foes[0]!.showStatStages).not.toHaveBeenCalled();
        for (const i of [1, 2]) {
            const foe = h.foes[i]!;
            expect(readsAt(foe, landsAt[i]! - 1), `before ${foe.id}`).toBe(neutral);
            expect(readsAt(foe, landsAt[i]!), `at ${foe.id}`).toBe(foe.stats.statStages.atk);
            expect(vi.mocked(foe.showStatStages!).mock.lastCall, `released ${foe.id}`).toEqual([null]);
        }
    });

    it('a single target is unchanged: everything at the hit frame, and the swing ends the strike', async () => {
        const h = harness([{ x: 6, y: 5 }]);
        let ended: number | undefined;
        const pending = h.strike().then(() => void (ended = h.at()));
        await vi.runAllTimersAsync();
        await pending;
        const [foe] = h.foes;
        expect(h.seen.filter(s => s.what.startsWith('flash:')).map(s => s.at)).toEqual([HIT_FRAME_MS]);
        expect(h.numbers.map(n => n.at)).toEqual([HIT_FRAME_MS]);
        expect(h.seen.filter(s => s.what === 'icon:foe0:freeze').map(s => s.at)).toEqual([HIT_FRAME_MS]);
        expect(logTimes(h.log, foe!.speciesName)).toEqual([HIT_FRAME_MS]);
        expect(ended).toBe(ANIM_MS);
    });
});

/**
 * The same area move on the wire (doc 55 §4.2, #3268): the strike this
 * engine resolved says where each target's lines end, and the hits the host
 * resolved land here one at a time, the state at once.
 */
describe('area moves in a party: each hit with its own lines', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0.01);
    });
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    const names = (lines: readonly LogLine[]) =>
        new Set(lines.flatMap(line => printedParams(line).filter(v => typeof v === 'string')));

    it("a mirrored strike's hits carry logTo, and each group is that target's lines", async () => {
        const h = harness([{ x: 6, y: 5 }, { x: 5, y: 3 }, { x: 8, y: 8 }]);
        const strikes: PlayerStrike[] = [];
        h.engine.onPlayerStrikeHit = strike => void strikes.push(strike);
        h.internal.attackMirror = { action: { type: 'attack', moveName: 'Powder Snow' }, sent: false };
        const pending = h.strike();
        await vi.runAllTimersAsync();
        await pending;

        expect(strikes).toHaveLength(1);
        const [{ hits, log }] = strikes as [PlayerStrike];
        expect(hits.map(hit => hit.targetEnemyId)).toEqual(['foe0', 'foe1', 'foe2']);
        const ends = hits.map(hit => hit.logTo);
        expect(ends.every(end => typeof end === 'number')).toBe(true);
        expect(ends).toEqual([...ends].sort((a, b) => a! - b!));
        const groups = hitLogGroups(hits, log)!;
        for (const [i, foe] of h.foes.entries()) {
            expect(groups.perHit[i]!.length, foe.id).toBeGreaterThan(0);
            expect([...names(groups.perHit[i]!)].filter(name => name !== 'Snorunt' && name !== 'Powder Snow'), foe.id)
                .toEqual([foe.speciesName]);
        }
        expect(groups.perHit.flat().concat(groups.tail)).toEqual(log);
    });

    it("an enemy's replicated area move lands each hit at its stagger, on our body too", async () => {
        const h = harness([{ x: 6, y: 5 }, { x: 5, y: 3 }, { x: 8, y: 8 }]);
        const attacker = h.foes[0]!;
        const pending = h.engine.applyReplicatedEnemyAttack(attacker.id, 'left', 'Powder Snow', [
            { targetEnemyId: 'foe1', damage: 3 },
            { targetPeerId: 'self', damage: 7 },
            { targetEnemyId: 'foe2', damage: 5 },
        ]);
        await vi.advanceTimersByTimeAsync(HIT_FRAME_MS);
        // Our body took it at the hit frame; its number, flash, lines and the
        // HUD's HP wait.
        expect(h.player.stats.hp).toBe(493);
        const hud = () => h.internal.snapshotEntities().find(snap => snap.id === 'player')?.stats.hp;
        expect(hud()).toBe(500);
        await vi.advanceTimersByTimeAsync(STAGGER);
        expect(hud()).toBe(493);
        await vi.runAllTimersAsync();
        await pending;
        const times = (what: string) => h.seen.filter(s => s.what === what).map(s => s.at);
        expect(times('flash:foe1')).toEqual([HIT_FRAME_MS]);
        expect(times('flash:player')).toEqual([HIT_FRAME_MS + STAGGER]);
        expect(times('flash:foe2')).toEqual([HIT_FRAME_MS + 2 * STAGGER]);
        expect(h.numbers).toEqual([{ at: HIT_FRAME_MS + STAGGER, what: 'number:player' }]);
        expect(logTimes(h.log, 'Snorunt')).toEqual([HIT_FRAME_MS + STAGGER]);
        expect(logTimes(h.log, 'Spearow')).toEqual([HIT_FRAME_MS + 2 * STAGGER]);
    });

    it("a host-resolved hit on our body lands now, and shows at the swing's hit frame here plus its stagger", async () => {
        const h = harness([{ x: 6, y: 5 }]);
        const LEAD_MS = 100;
        const pending = h.engine.applyPeerAttackOnSelf('peer-x', { targetPeerId: 'self', damage: 7 }, 'Tackle', {
            index: 1,
            leadMs: LEAD_MS,
        });
        expect(h.player.stats.hp).toBe(493);
        expect(h.log).toEqual([]);
        await vi.runAllTimersAsync();
        await pending;
        expect(h.seen.filter(s => s.what === 'flash:player').map(s => s.at)).toEqual([LEAD_MS + STAGGER]);
        expect(h.numbers).toEqual([{ at: LEAD_MS + STAGGER, what: 'number:player' }]);
    });

    it("a host-resolved hit on our body prints none of its lines: they are the strike's log, printed once with the hit", async () => {
        const h = harness([{ x: 6, y: 5 }]);
        const LEAD_MS = 100;
        const hit = { targetPeerId: 'self', damage: 7, crit: true, eff: 2, status: ['poison'], boosts: { atk: -1 } };
        const atkBefore = h.player.stats.statStages.atk;
        const pending = h.engine.applyPeerAttackOnSelf('peer-x', hit, 'Tackle', { index: 1, leadMs: LEAD_MS });
        await vi.runAllTimersAsync();
        await pending;
        // All of it landed on our body…
        expect(h.player.stats.hp).toBe(493);
        expect(h.player.statuses?.map(s => s.type)).toContain('poison');
        expect(h.player.stats.statStages.atk).toBe(atkBefore - 1);
        expect(h.numbers).toEqual([{ at: LEAD_MS + STAGGER, what: 'number:player' }]);
        // …and the log is the strike's alone (`renderResolvedStrike`, per `logTo`).
        expect(h.log.map(e => e.line.key)).toEqual([]);
    });

    it("a Reviver Seed a host-resolved hit spends is ours to announce: the host's log cannot know it", async () => {
        const h = harness([{ x: 6, y: 5 }]);
        const internal = h.engine as unknown as { store: { inventory: () => unknown[]; removeFromInventory: () => void } };
        internal.store.inventory = () => [{ itemKey: 'reviver_seed', count: 1 }];
        internal.store.removeFromInventory = vi.fn();
        // The seed's Belly refill (EoS) reads these too.
        Object.assign(internal.store, { maxBelly: () => 100, restoreBelly: vi.fn() });
        const pending = h.engine.applyPeerAttackOnSelf('peer-x', { targetPeerId: 'self', damage: 600 }, 'Tackle', {
            index: 0,
            leadMs: 100,
        });
        await vi.runAllTimersAsync();
        await pending;
        expect(h.player.stats.hp).toBe(500);
        expect(h.log.map(e => e.line.key)).toEqual(['dungeon.log.item.revived']);
    });

    it("a replicated hit's stat drop on our body pops its arrows with that hit", async () => {
        const h = harness([{ x: 6, y: 5 }, { x: 5, y: 3 }]);
        const pending = h.engine.applyReplicatedEnemyAttack(h.foes[0]!.id, 'left', 'Growl', [
            { targetEnemyId: 'foe1', damage: 0 },
            { targetPeerId: 'self', damage: 0, boosts: { atk: -2 } },
        ]);
        await vi.runAllTimersAsync();
        await pending;
        expect(h.seen.filter(s => s.what === 'arrows:player:atk').map(s => s.at)).toEqual([HIT_FRAME_MS + STAGGER]);
        // Its badge row kept the neutral stage until then, and reads live after.
        const stages = h.seen.filter(s => s.what.startsWith('stages:player:'));
        expect(stages.map(s => s.at)).toEqual([HIT_FRAME_MS, HIT_FRAME_MS + STAGGER]);
        expect(stages[1]!.what).toBe('stages:player:live');
    });

    it("an observer's copy takes a host hit's effect now, and shows its icon and arrows when the hit lands", async () => {
        const h = harness([{ x: 6, y: 5 }]);
        const [foe] = h.foes as [DungeonEntity];
        const neutral = foe.stats.statStages.atk;
        const LANDS_MS = 150;
        h.engine.applyReplicatedEnemyEffect(foe.id, ['sleep'], { atk: -2 }, { quiet: true, showInMs: LANDS_MS });
        expect(foe.stats.statStages.atk).toBeLessThan(neutral);
        expect(foe.statuses?.map(st => st.type)).toContain('sleep');
        await vi.runAllTimersAsync();
        const times = (what: string) => h.seen.filter(s => s.what === what).map(s => s.at);
        expect(times('arrows:foe0:atk')).toEqual([LANDS_MS]);
        expect(times('icon:foe0:sleep')).toEqual([LANDS_MS]);
        expect(h.seen.filter(s => s.what.startsWith('stages:foe0:')).map(s => [s.at, s.what])).toEqual([
            [0, `stages:foe0:${neutral}`],
            [LANDS_MS, 'stages:foe0:live'],
        ]);
    });

    it('without timing (a teammate’s own report) it shows at once, as it always has', async () => {
        const h = harness([{ x: 6, y: 5 }]);
        const pending = h.engine.applyPeerAttackOnSelf('peer-x', { targetPeerId: 'self', damage: 7 }, 'Tackle');
        expect(logTimes(h.log, 'Snorunt')).toEqual([0]);
        await vi.runAllTimersAsync();
        await pending;
        expect(h.numbers).toEqual([{ at: 0, what: 'number:player' }]);
    });
});

describe('AreaHitPlayback', () => {
    function playback() {
        const timers: { at: number; run: () => void }[] = [];
        const out = { lines: [] as string[], syncs: 0 };
        const play = new AreaHitPlayback(
            { after: (at, run) => void timers.push({ at, run }) },
            { log: line => void out.lines.push(line.key), sync: () => void out.syncs++ },
        );
        return { play, timers, out };
    }

    const foe = (id: string, hp: number) => ({ id, stats: { hp }, statuses: [] }) as unknown as DungeonEntity;
    const result = (hitIndex: number, targetX: number): CombatResult => ({
        hit: true, damage: 1, messages: [], targetDefeated: false, hitIndex,
        animationType: 'projectile', attackerPosition: { x: 0, y: 0 }, targetPosition: { x: targetX, y: 0 },
    });

    it('lands a later hit at its flight + stagger, and never before the hit ahead of it', () => {
        const { play, timers } = playback();
        play.beginStrike();
        play.beginHit(0, []);
        play.beginHit(1, []);
        play.beginHit(2, []);
        // Hit 1 flies far, hit 2 is close: hit 2 still lands after hit 1.
        const results = [result(0, 1), result(1, 9), result(2, 1)];
        void play.endStrike(results);
        const flights = results.map(resultImpactDelayMs);
        expect(flights[1]).toBeGreaterThan(flights[2]! + STAGGER);
        const one = flights[1]! + STAGGER;
        expect(timers.map(t => t.at)).toEqual([one, Math.max(one, flights[2]! + 2 * STAGGER)]);
    });

    it('holds a hit 0 applied ahead of its hit frame, and lands it after its lead + flight', () => {
        const { play, timers, out } = playback();
        play.beginStrike();
        play.beginHit(0, [foe('me', 30)], 250);
        expect(play.staggerMs()).toBe(250);
        expect(play.holdLine({ key: 'hit on me' })).toBe(true);
        expect(play.shown('me')).toMatchObject({ hp: 30, statuses: [] });
        const results = [result(0, 3)];
        void play.endStrike(results);
        expect(timers.map(t => t.at)).toEqual([250 + resultImpactDelayMs(results[0]!)]);
        timers[0]!.run();
        expect(out.lines).toEqual(['hit on me']);
        expect(play.shown('me')).toBeUndefined();
    });

    it('the next swing of one replicated strike can begin without landing the last one early', () => {
        const { play, timers, out } = playback();
        play.beginStrike();
        play.beginHit(0, [], 100);
        play.holdLine({ key: 'swing 1' });
        void play.endStrike([result(0, 1)]);
        play.beginStrike(false);
        expect(out.lines).toEqual([]);
        play.beginHit(0, [], 400);
        play.holdLine({ key: 'swing 2' });
        void play.endStrike([result(0, 1)]);
        timers[0]!.run();
        expect(out.lines).toEqual(['swing 1']);
        timers[1]!.run();
        expect(out.lines).toEqual(['swing 1', 'swing 2']);
        // A strike that begins the usual way still lands whatever waits.
        play.beginStrike();
        play.beginHit(1, []);
        play.holdLine({ key: 'later' });
        void play.endStrike([result(1, 1)]);
        play.beginStrike();
        expect(out.lines).toEqual(['swing 1', 'swing 2', 'later']);
    });

    it('holds nothing for hit 0 or outside a strike, and lands what a thrown strike held at once', () => {
        const { play, out } = playback();
        expect(play.holdLine({ key: 'outside' })).toBe(false);
        play.beginStrike();
        play.beginHit(0, [foe('a', 5)]);
        expect(play.holdLine({ key: 'first' })).toBe(false);
        expect(play.staggerMs()).toBe(0);
        play.beginHit(1, [foe('a', 5), foe('b', 7)]);
        expect(play.staggerMs()).toBe(STAGGER);
        expect(play.holdLine({ key: 'second' })).toBe(true);
        expect(play.shown('b')).toMatchObject({ hp: 7, statuses: [] });
        play.abortStrike();
        expect(out.lines).toEqual(['second']);
        expect(out.syncs).toBe(1);
        expect(play.shown('b')).toBeUndefined();
        expect(play.endStrike([])).toBeUndefined();
    });
});
