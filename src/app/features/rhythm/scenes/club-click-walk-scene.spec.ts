import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import type { ClickWalk } from '../../../core/scenes/district-kit/click-walk';
import type { GroundPoint } from '../../../shared/lib/cutscene-stage/stage-ground';
import { CLUB_BAR, CLUB_WALK } from '../config/rhythm.config';
import { ClubScene } from './club.scene';

/**
 * Click to walk on the Stadium floor, the scene's half (owner 2026-11-26):
 * which presses walk, which gates refuse one (a song above all), and that a
 * press on a walk-up WALKS UP FIRST and only then does what `[E]` does.
 * Driven through the shipped `ClubScene` methods on a prototype stand-in, as
 * `club-lobby.spec.ts` drives `startRun`; the walker is a point moved by the
 * real `ClickWalk` over the room's real floor (`club-click-walk.spec.ts`
 * walks that floor on its own).
 */

const FRAME_MS = 1000 / 60;
const STEP_PX = BALANCE.walkerWalkPxPerSecond * CLUB_WALK.scale * (FRAME_MS / 1000);
const BAR_POINT = { x: CLUB_BAR.x + CLUB_BAR.width / 2, y: CLUB_BAR.y + CLUB_BAR.height + 18 };

interface Marker {
    x: number;
    y: number;
    destroyed: boolean;
    [method: string]: unknown;
}

function marker(): Marker {
    const m: Marker = {
        x: 0,
        y: 0,
        destroyed: false,
        setDepth: () => m,
        setPosition: (x: number, y: number) => Object.assign(m, { x, y }),
        destroy: () => { m.destroyed = true; },
        fillStyle: () => m,
        fillEllipse: () => m,
        lineStyle: () => m,
        strokeEllipse: () => m,
    };
    return m;
}

type Listener = (pointer: object, over?: unknown[]) => void;

function stage(opts: { song?: boolean; dialog?: boolean; mouseWalk?: boolean } = {}) {
    const sprite = { x: CLUB_WALK.spawnX, y: CLUB_WALK.spawnY };
    const markers: Marker[] = [];
    const listeners = new Map<string, Listener>();
    const canvas = { addEventListener: vi.fn() };
    const act = { bar: vi.fn(), leave: vi.fn() };
    const faced: string[] = [];
    const player = {
        sprite,
        inputLocked: false,
        isReady: () => true,
        isUiCaptured: () => false,
        face: (dir: string) => faced.push(dir),
    };
    const scene = Object.assign(Object.create(ClubScene.prototype) as object, {
        scene: { isActive: () => true },
        rhythm: { active: () => opts.song ?? false },
        ordering: false,
        hubMenu: { open: () => false },
        uiSettings: { mouseWalk: () => opts.mouseWalk ?? true },
        dialogs: { hasOpenDialogs: () => opts.dialog ?? false },
        player,
        scale: { width: 1920, height: 1080 },
        game: { canvas },
        reducedMotion: true,
        starSprite: null,
        barflySprite: null,
        targets: [
            { id: 'bar', ...BAR_POINT, labelX: 0, labelY: 0, key: 'k', act: act.bar },
            { id: 'leave', x: 210, y: 1000, labelX: 0, labelY: 0, key: 'k', act: act.leave },
        ],
        add: { graphics: () => { const m = marker(); markers.push(m); return m; } },
        tweens: { add: vi.fn(), killTweensOf: vi.fn() },
        cameras: { main: { getWorldPoint: (x: number, y: number) => ({ x, y }) } },
        input: {
            on: (event: string, fn: Listener) => listeners.set(event, fn),
            setDefaultCursor: vi.fn(),
        },
    }) as unknown as ClubScene;
    const self = scene as unknown as { clickWalk: ClickWalk; installClickWalk(): void };
    /** Walk the point the way `HubWorldPlayer.update` does, until the walk ends. */
    const walk = () => {
        for (let frame = 0, now = 0; frame < 2000 && self.clickWalk.active; frame++, now += FRAME_MS) {
            const steer = self.clickWalk.steer(sprite, STEP_PX, now);
            if (!steer) break;
            sprite.x += steer.x * STEP_PX;
            sprite.y += steer.y * STEP_PX;
        }
    };
    const press = (at: GroundPoint, extra: { button?: number; wasTouch?: boolean; over?: unknown[] } = {}) =>
        listeners.get('pointerdown')!(
            { x: at.x, y: at.y, button: extra.button ?? 0, wasTouch: extra.wasTouch ?? false, downElement: canvas },
            extra.over ?? [],
        );
    return { scene, self, sprite, markers, act, faced, walk, press, player };
}

describe('click to walk in the Stadium', () => {
    it('walks a click on bare floor to the spot, with the ring on the ground there', () => {
        const h = stage();
        const spot = { x: 1100, y: 820 };
        expect(h.scene.clickWalkTo(spot)).toBe(true);
        expect(h.markers).toHaveLength(1);
        // On the feet: the ring sits WALKER_BODY_DY below the spot, times the body's scale.
        expect(h.markers[0]).toMatchObject({ x: spot.x, y: spot.y + 8 * CLUB_WALK.scale });
        h.walk();
        expect(Math.hypot(h.sprite.x - spot.x, h.sprite.y - spot.y)).toBeLessThanOrEqual(BALANCE.clickWalk.arrivePx);
        expect(h.markers[0].destroyed).toBe(true);
        expect(h.act.bar).not.toHaveBeenCalled();
    });

    it('with walking by mouse off, a click takes the bar but neither the floor nor the doorway; a finger takes all', () => {
        const h = stage({ mouseWalk: false });
        h.self.installClickWalk();
        h.press({ x: 1100, y: 820 });
        expect(h.self.clickWalk.active).toBe(false);
        h.press({ x: 210, y: 1000 });
        expect(h.self.clickWalk.active).toBe(false);
        h.press({ x: CLUB_BAR.x + 100, y: CLUB_BAR.y - 60 });
        expect(h.self.clickWalk.targetKey).toBe('bar');
        h.press({ x: 210, y: 1000 }, { wasTouch: true });
        expect(h.self.clickWalk.targetKey).toBe('leave');
        h.press({ x: 1100, y: 820 }, { wasTouch: true });
        expect(h.self.clickWalk.active).toBe(true);
        expect(h.self.clickWalk.targetKey).toBeNull();
    });

    it('walks up to the bar before it pours, then faces it and asks', () => {
        const h = stage();
        expect(h.scene.clickWalkTo({ x: CLUB_BAR.x + 100, y: CLUB_BAR.y - 60 })).toBe(true);
        expect(h.self.clickWalk.targetKey).toBe('bar');
        // A walk-up gets no ring: the thing itself is the target.
        expect(h.markers).toHaveLength(0);
        expect(h.act.bar).not.toHaveBeenCalled();
        h.walk();
        expect(h.act.bar).toHaveBeenCalledTimes(1);
        expect(Math.hypot(h.sprite.x - BAR_POINT.x, h.sprite.y - BAR_POINT.y)).toBeLessThan(BALANCE.walkUpPromptRadiusPx * CLUB_WALK.scale);
        expect(h.faced.at(-1)).toMatch(/^(right|down-right)$/);
    });

    it('walks onto the doorway, and leaves from it', () => {
        const h = stage();
        h.scene.clickWalkTo({ x: 230, y: 1040 });
        expect(h.self.clickWalk.targetKey).toBe('leave');
        h.walk();
        expect(h.act.leave).toHaveBeenCalledTimes(1);
    });

    it('takes no press during a song, nor while a dialog owns input', () => {
        for (const opts of [{ song: true }, { dialog: true }]) {
            const h = stage(opts);
            expect(h.scene.clickWalkTo({ x: 1100, y: 820 }), JSON.stringify(opts)).toBe(false);
            expect(h.self.clickWalk.active).toBe(false);
            expect(h.markers).toHaveLength(0);
        }
    });

    it('reads no body under the pointer once the room is handing off (R73)', () => {
        // The next scene's entry may already have swept the barfly's sheet.
        const h = stage();
        const getBounds = vi.fn(() => { throw new TypeError("Cannot read properties of null (reading 'sourceSize')"); });
        Object.assign(h.scene, {
            barflySprite: { active: true, visible: true, getBounds },
            sys: { isTransitioning: () => true, settings: { isTransition: false } },
        });
        expect(h.scene.clickWalkTo({ x: 1100, y: 820 })).toBe(false);
        expect(getBounds).not.toHaveBeenCalled();
    });

    it('walks on a left click, a right click and a tap; never on the middle button, nor on the chip', () => {
        const h = stage();
        h.self.installClickWalk();
        h.press({ x: 1100, y: 820 }, { button: 1 });
        expect(h.self.clickWalk.active).toBe(false);
        h.press({ x: 1100, y: 820 }, { over: [{ name: 'club-controls-hit' }] });
        expect(h.self.clickWalk.active).toBe(false);
        for (const press of [{ button: 0 }, { button: 2 }, { wasTouch: true }]) {
            h.self.clickWalk.cancel();
            h.press({ x: 1100, y: 820 }, press);
            expect(h.self.clickWalk.active, JSON.stringify(press)).toBe(true);
        }
    });

    it('a key or the stick ends the walk: the walker cancels it, and the ring goes', () => {
        const h = stage();
        h.scene.clickWalkTo({ x: 1100, y: 820 });
        expect(h.markers[0].destroyed).toBe(false);
        h.self.clickWalk.cancel();
        expect(h.markers[0].destroyed).toBe(true);
    });
});
