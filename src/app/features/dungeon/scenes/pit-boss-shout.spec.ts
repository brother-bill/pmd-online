import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { setReducedMotionOverride } from '../../../shared/lib/motion/reduced-motion';
import { entityRef } from '../../../shared/lib/log-line/log-line';
import { PIT_BOSS_SHOUT_KEY } from '../lib/boss/pit-boss-shout';
import { BossFloor, type BossFloorHost } from './boss-floor';
import { DungeonScene } from './dungeon.scene';

/** The Pit bosses' shout through the scene and the boss floor (doc 103 §2.4). */
const miniSwitch: { enabled: boolean } = BALANCE.pitMiniBoss;
const shipped = miniSwitch.enabled;
beforeEach(() => {
    miniSwitch.enabled = true;
});
afterEach(() => {
    miniSwitch.enabled = shipped;
    setReducedMotionOverride(undefined);
    vi.restoreAllMocks();
});

describe('the shout itself', () => {
    const shout = (opts: { pit?: boolean; sprite?: object | null } = {}) => {
        const addMessage = vi.fn();
        const show = vi.fn();
        const time = { now: 1000 };
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            run: { isPit: () => opts.pit ?? true },
            dungeonTurnStore: { addMessage },
            chatBubbles: { show },
            time,
            cameras: { main: { width: 1920 } },
            trans: { instant: (key: string) => key },
        });
        const { sprite = {} } = opts;
        (scene as unknown as { shoutPitBoss(species: string, key: string, sprite: () => unknown): void })
            .shoutPitBoss('Drifloon', 'boss-pit-mini-60', () => sprite);
        return { addMessage, show, time };
    };

    it('is in the log and in a shaking bubble over the boss that goes by itself', () => {
        const { addMessage, show, time } = shout();
        expect(addMessage).toHaveBeenCalledExactlyOnceWith('dungeon.log.boss.shout', {
            name: entityRef('foe', 'Drifloon'),
            line: expect.objectContaining({ key: PIT_BOSS_SHOUT_KEY }),
        });
        expect(show).toHaveBeenCalledExactlyOnceWith('boss-pit-mini-60', PIT_BOSS_SHOUT_KEY, {
            lifetimeMs: BALANCE.pitBossShout.holdMs,
            maxWidthPx: 1920,
            offset: expect.any(Function),
        });
        const { offset } = show.mock.calls[0][2] as { offset: () => { x: number; y: number } };
        expect(offset().x).not.toBe(0);
        time.now += BALANCE.pitBossShout.shakeMs;
        expect(offset()).toEqual({ x: 0, y: 0 });
    });

    it('does not shake under reduced motion', () => {
        setReducedMotionOverride(true);
        expect(shout().show.mock.calls[0][2]).toEqual({ lifetimeMs: BALANCE.pitBossShout.holdMs, maxWidthPx: 1920 });
    });

    it('is still in the log for a boss whose body will not draw', () => {
        const { addMessage, show } = shout({ sprite: null });
        expect(addMessage).toHaveBeenCalledOnce();
        expect(show).not.toHaveBeenCalled();
    });

    it('is nobody\'s outside the Pit, or with the mini bosses switched off', () => {
        expect(shout({ pit: false }).addMessage).not.toHaveBeenCalled();
        miniSwitch.enabled = false;
        const { addMessage, show } = shout();
        expect([addMessage, show].map(mock => mock.mock.calls.length)).toEqual([0, 0]);
    });
});

describe('a trial\'s guardian', () => {
    function trial(isPit = true) {
        const shoutPitBoss = vi.fn();
        const run = {
            isPit: () => isPit, pitAdvanceTo: vi.fn(), dungeon: () => ({ id: 'silver-trench', boss: { species: 'Lugia', count: 1 } }), enterBossFloor: vi.fn(),
        };
        const floor = new BossFloor({
            run, shoutPitBoss, fadeToBlack: vi.fn(), beginFloorEntry: vi.fn(), musicService: { preload: vi.fn() },
            floorSync: { hostCarryEscorts: vi.fn() }, captureCarryOver: vi.fn(), cleanupTurnSystem: vi.fn(), carryTreasuresOut: vi.fn(),
            clearBazaarStalls: vi.fn(), dungeonTurnStore: { floorNumber: () => 49, advanceFloor: vi.fn(), resetForNewFloor: vi.fn() },
            resolveMpSpawn: (x: number, y: number) => ({ x, y }), spawnLeader: vi.fn(), followLeader: vi.fn(), initTurnSystem: vi.fn(),
        } as unknown as BossFloorHost);
        floor.raiseArena = async () => ({ playerSpawn: { x: 1, y: 1 } }) as never;
        const revealed = () => (floor as unknown as { guardianShouts(species: string, lone: null): void }).guardianShouts('Lugia', null);
        return { floor, revealed, shoutPitBoss };
    }

    it('shouts once at a party that came by the stairs', async () => {
        const t = trial();
        await t.floor.enterBossFloor();
        t.revealed();
        t.revealed();
        expect(t.shoutPitBoss).toHaveBeenCalledExactlyOnceWith('Lugia', null);
    });

    it('says nothing to somebody who rejoins the arena, or to a dungeon\'s own guardian\'s party', async () => {
        const back = trial();
        await back.floor.raiseArena(50);
        back.revealed();
        expect(back.shoutPitBoss).not.toHaveBeenCalled();
        const dungeon = trial(false);
        await dungeon.floor.enterBossFloor();
        dungeon.revealed();
        expect(dungeon.shoutPitBoss).not.toHaveBeenCalled();
    });
});
