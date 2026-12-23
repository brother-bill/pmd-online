import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DungeonPlayer } from './dungeon-player';
import { FakeNet, dungeonPresence } from '../../../../../testing/floor-sync-net.harness';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The leader's swing lock (`isAttacking`) and the 2026-10-06 co-op softlock:
 * "menus worked, but no action outside the menu did".
 *
 * The lock is set when a swing starts and cleared by exactly one thing: the
 * swing animation's `animationcomplete`. Phaser fires that for an animation
 * that ENDS, and fires nothing for one another `play` replaces (Phaser
 * 4.2.1, `AnimationState.play` → `startAnimation`, no stop/complete event
 * for the old one). So any animation started over a swing — the hurt pose
 * and the idle at the end of a damage flash, most of all — left the lock set
 * for good: every step and every Space press is gated on it, while the
 * Angular menus are not.
 *
 * A BUFFERED move is the likeliest way in. It fires the instant its prompt
 * opens, which in co-op is the instant the last round finished resolving —
 * while that round's hits on the leader are still flashing (a host-resolved
 * recoil is not even awaited: `applyOwnStrikeSelf`).
 *
 * The sprite here models the one Phaser behaviour that matters: the current
 * animation is whatever was played LAST, and only that one can complete.
 */
describe('DungeonPlayer swing lock', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    function makePlayer() {
        const anims = { isPlaying: false, currentAnim: null as { key: string } | null };
        const play = (name: string) => {
            anims.isPlaying = true;
            anims.currentAnim = { key: `0025_${name}_down` };
        };
        const sprite = { anims, scene: {}, on: vi.fn(), off: vi.fn(), setAlpha: vi.fn(), setTint: vi.fn(), clearTint: vi.fn() };
        const shadow = { setAlpha: vi.fn() };
        const driver = {
            hasAnimation: vi.fn(() => true),
            playNamed: vi.fn((name: string) => play(name)),
            playAttack: vi.fn(() => play('Attack')),
            setIdle: vi.fn((_direction: string) => play('Idle')),
        };
        const scene = {
            time: { delayedCall: vi.fn((ms: number, cb: () => void) => setTimeout(cb, ms)) },
        };
        const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
            sprite,
            shadow,
            scene,
            animationDriver: driver,
            currentGridPosition: { x: 3, y: 3 },
            currentDirection: 'down',
            isMoving: false,
            isAttacking: false,
            currentActionName: null,
            turnLocked: false,
        }) as unknown as DungeonPlayer;
        const priv = player as unknown as Record<string, unknown> & {
            onAnimationComplete(animation: unknown): void;
        };
        const completed = vi.fn();
        player.onTurnActionComplete = completed;
        /** Phaser's `animationcomplete` — only for the animation still playing. */
        const finish = (name: string) => {
            if (anims.currentAnim?.key !== `0025_${name}_down`) return;
            anims.isPlaying = false;
            priv.onAnimationComplete({});
        };
        return { player, priv, driver, finish, completed, anims };
    }

    it('a damage flash no longer replaces a swing that started during it', async () => {
        const { player, priv, driver, finish, completed } = makePlayer();
        // The last round's hit lands: the hurt pose starts blinking…
        const flash = player.playDamageFlash();
        expect(driver.playNamed).toHaveBeenCalledWith('Hurt', 'down');
        // …and the buffered move fires the moment the prompt opens.
        player.useMove('Tackle');
        expect(priv['isAttacking']).toBe(true);

        await vi.runAllTimersAsync();
        await flash;
        // The flash's tail did NOT idle over the swing…
        expect(driver.setIdle).not.toHaveBeenCalled();
        // …so the swing ends, fires its completion and frees the leader.
        finish('Tackle');
        expect(completed).toHaveBeenCalledOnce();
        expect(priv['isAttacking']).toBe(false);
    });

    it('a hit landing mid-swing blinks, but plays no hurt pose over it', async () => {
        const { player, priv, driver, finish } = makePlayer();
        player.useMove('Tackle');
        const flash = player.playDamageFlash();
        await vi.runAllTimersAsync();
        await flash;
        expect(driver.playNamed).not.toHaveBeenCalledWith('Hurt', 'down');
        expect(driver.setIdle).not.toHaveBeenCalled();
        finish('Tackle');
        expect(priv['isAttacking']).toBe(false);
    });

    it('a flash with no swing still plays the hurt pose and returns to idle', async () => {
        const { player, driver } = makePlayer();
        const flash = player.playDamageFlash();
        await vi.runAllTimersAsync();
        await flash;
        expect(driver.playNamed).toHaveBeenCalledWith('Hurt', 'down');
        expect(driver.setIdle).toHaveBeenCalledWith('down');
    });

    it('a Speed raise landing mid-swing plays no speed-up pose over it (#7664)', async () => {
        const { player, priv, driver, finish, completed } = makePlayer();
        player.useMove('Tackle');
        const pose = player.playSpeedUpAnim();
        await vi.runAllTimersAsync();
        await pose;
        expect(driver.playNamed).not.toHaveBeenCalledWith('Double', 'down');
        expect(driver.setIdle).not.toHaveBeenCalled();
        finish('Tackle');
        expect(completed).toHaveBeenCalledOnce();
        expect(priv['isAttacking']).toBe(false);
    });

    it('the speed-up pose does not idle over a swing that started during it', async () => {
        const { player, priv, driver, finish, completed } = makePlayer();
        // A Quick Seed, then a move before the pose has run out.
        const pose = player.playSpeedUpAnim();
        expect(driver.playNamed).toHaveBeenCalledWith('Double', 'down');
        player.useMove('Tackle');
        await vi.runAllTimersAsync();
        await pose;
        expect(driver.setIdle).not.toHaveBeenCalled();
        finish('Tackle');
        expect(completed).toHaveBeenCalledOnce();
        expect(priv['isAttacking']).toBe(false);
    });

    it('a speed-up with no swing still plays its pose and returns to idle', async () => {
        const { player, driver } = makePlayer();
        const pose = player.playSpeedUpAnim();
        await vi.runAllTimersAsync();
        await pose;
        expect(driver.playNamed).toHaveBeenCalledWith('Double', 'down');
        expect(driver.setIdle).toHaveBeenCalledWith('down');
    });

    it('releaseStaleActionLock frees a swing whose animation something else replaced', () => {
        const { player, priv, driver, finish } = makePlayer();
        player.useMove('Tackle');
        // Anything that idles the sprite (a warp landing, `face`) replaces
        // the swing; Phaser will never complete it now.
        driver.setIdle('down');
        finish('Tackle');
        expect(priv['isAttacking']).toBe(true); // the softlock, before the fix

        expect(player.releaseStaleActionLock()).toBe(true);
        expect(priv['isAttacking']).toBe(false);
        expect(player.releaseStaleActionLock()).toBe(false);
    });

    it('…and leaves a swing that is still on screen to end by itself', () => {
        const { player, priv, finish } = makePlayer();
        player.useMove('Tackle');
        expect(player.releaseStaleActionLock()).toBe(false);
        expect(priv['isAttacking']).toBe(true);
        finish('Tackle');
        expect(priv['isAttacking']).toBe(false);
    });
});

describe('FloorSync turn clocks entering the swing-lock fake clock', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('cancels the native turn clock before switching timers and ignores a late callback', async () => {
        const schedule = vi.spyOn(globalThis, 'setTimeout');
        const cancel = vi.spyOn(globalThis, 'clearTimeout');
        const net = new FakeNet();
        const { session, sync } = net.client('aaa-host');
        try {
            session.presence = [dungeonPresence('bbb-guest', 1)];
            sync.startFloor(1);
            sync.seedExpectedPeers([
                { peerId: 'aaa-host', pos: { x: 2, y: 5 }, roomIndex: 0 },
                { peerId: 'bbb-guest', pos: { x: 2, y: 8 }, roomIndex: 0 },
            ]);
            sync.seedFloorEnemies([
                { enemyId: 'enemy-1', pos: { x: 4, y: 5 }, dir: 'left', species: 'Wingull', level: 7, shiny: false },
            ]);
            net.flush();

            // Retain the actual FloorSync callback while forwarding native
            // timers. This is the callback leaked by the throw fixture, not
            // a mock clock or a replacement for the floor reducer.
            const clockIndex = schedule.mock.calls.findIndex(([callback]) =>
                typeof callback === 'function' && callback.toString().includes('onTurnClockExpired'),
            );
            expect(clockIndex).toBeGreaterThanOrEqual(0);
            const [expired] = schedule.mock.calls[clockIndex];
            const handle = schedule.mock.results[clockIndex].value as ReturnType<typeof setTimeout>;
            expect(sync.turnClocks().size).toBeGreaterThan(0);

            sync.stopFloor();
            expect(cancel).toHaveBeenCalledWith(handle);
            expect(sync.turnClocks().size).toBe(0);
            schedule.mockRestore();
            cancel.mockRestore();

            vi.useFakeTimers();
            // A callback already delivered by the native clock must not
            // restart its recurring turn clock in the fake-clock realm.
            if (typeof expired !== 'function') throw new Error('Missing native turn-clock callback');
            expired();
            expect(vi.getTimerCount()).toBe(0);
            await vi.runAllTimersAsync();
        } finally {
            sync.stopFloor();
        }
    });
});
