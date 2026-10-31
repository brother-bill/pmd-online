import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../config/balance.config';
import { AppEvents, EventBus } from '../../../events';
import { resetGameplayRng, setGameplayRng } from '../rng';
import { AreaHitPlayback } from './area-hit-playback';
import { resultImpactDelayMs, type CombatResult } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, EntityStatus, GridPosition } from './entity-types';
import type { LogLine } from './log-line';
import type { PPTracker } from './pp-tracker';
import { STATUS_META } from './status-engine';
import { TurnEngine } from './turn-engine';

/**
 * An area move's hits, played one target at a time (doc 07 §3.5, #3268):
 * a 3-target Powder Snow from the leader, on a fake clock. Target i's flash,
 * number, status icon, status beam, log lines and HUD HP all show at the hit
 * frame + `aoeHitStaggerMs(i)` (Powder Snow is a `special`: no flight), the
 * swing ends after the last of them, and a single target is unchanged.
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

function body(id: string, species: string, position: GridPosition, isPlayer: boolean, seen: Seen[]): DungeonEntity {
    const started = Date.now();
    return {
        id, isPlayer, isAlly: false, speciesName: species, pokemonId: '0019',
        position: { ...position },
        direction: 'right',
        stats: { ...createEntityStats(species, 20), hp: 500, maxHp: 500 },
        moves: ['Powder Snow'],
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
        destroy: vi.fn(),
    };
}

/** The leader at (5,5) facing right; one foe per tile, nearest first. */
function harness(foeTiles: GridPosition[]) {
    const seen: Seen[] = [];
    const started = Date.now();
    const at = () => Date.now() - started;
    const player = body('player', 'Snorunt', { x: 5, y: 5 }, true, seen);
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
    const tiles = { getTileAt: () => ({ type: 1, roomIndex: 0 }) };
    const engine = new TurnEngine(store as never, grid, tiles as never, player as never, {} as never);
    engine.setEnemies(foes);
    const internal = engine as unknown as {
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
        return true;
    }) as never);

    const strike = () => internal.executeAttackStrike({ type: 'attack', moveName: 'Powder Snow', direction: 'right' }, true);
    return { engine, internal, player, foes, seen, numbers, log, hud, strike, at };
}

/** When each foe's lines reached the log: every line that names it. */
function logTimes(log: { at: number; line: LogLine }[], species: string): number[] {
    return [...new Set(log.filter(({ line }) => Object.values(line.params ?? {}).includes(species)).map(e => e.at))];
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
        const owner = (line: LogLine) => h.foes.findIndex(f => Object.values(line.params ?? {}).includes(f.speciesName));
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
        expect(play.shown('b')).toEqual({ hp: 7, statuses: [] });
        play.abortStrike();
        expect(out.lines).toEqual(['second']);
        expect(out.syncs).toBe(1);
        expect(play.shown('b')).toBeUndefined();
        expect(play.endStrike([])).toBeUndefined();
    });
});
