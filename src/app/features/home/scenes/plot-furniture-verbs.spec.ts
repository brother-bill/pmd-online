import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { STORAGE_DIALOG } from '../../../core/dialogs/storage.dialog';
import { animatedObject } from '../../../shared/config/animated-objects.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import { setReducedMotionOverride } from '../../../shared/lib/motion/reduced-motion';
import { usedStripMs } from '../../dungeon/lib/sheets/animated-prop';
import { TeamLogDialogComponent } from '../../story/ui/dialog/team-log-dialog/team-log-dialog.component';
import { bellSwayAngle, bellSwayMs } from '../lib/bell-sway';
import { HOME_INTERACT, VISITOR_REFUSAL_KEY } from '../lib/home-interact';
import type { HomeInteraction, InteractTarget } from '../lib/home-interact';
import type { WalkEffectFrame } from '../services/walk-frame';
import { placedPropName } from './placed-props';
import { PlotScene } from './plot.scene';
import type { WalkEffectLog } from './walk-effects';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The furniture follow-ups' verbs through the plot's one dispatcher
 * (2026-11-18): the Chimecho Bell Stand rings and rocks, the Kangaskhan
 * Rock opens the chest's storage, and a piece with its own read lines says
 * them instead of opening the Team Log. The scene is the real prototype
 * over a stand-in `this`.
 */

afterEach(() => setReducedMotionOverride(undefined));

function piece(furnitureId: string): PlacedItem {
    return { furnitureId, instanceId: `${furnitureId}-1`, layer: 'object', x: 2, y: 2, rot: 0 };
}

function verb(item: PlacedItem): HomeInteraction {
    const def = getFurnitureDef(item.furnitureId)!;
    const target: InteractTarget = { item, def, verb: HOME_INTERACT[def.interact!], adjacent: false, cell: { x: 2, y: 2 } };
    return { kind: 'verb', target };
}

function fixture() {
    const sprite = { active: true, angle: 0, x: 120, y: 152, data: new Map<string, unknown>(),
        setAngle(value: number) { this.angle = value; return this; },
        getData(key: string) { return this.data.get(key); },
        setData(key: string, value: unknown) { this.data.set(key, value); return this; } };
    type Step = (tween: { getValue(): number }) => void;
    const counters: { config: { to: number; onUpdate: Step; onComplete: Step; onStop: Step }; stop: ReturnType<typeof vi.fn> }[] = [];
    // The scene clock's timers, run by hand: `elapse(ms)` fires every one due.
    let clock = 0;
    const timers: { at: number; run: () => void }[] = [];
    const elapse = (ms: number) => {
        clock += ms;
        for (const timer of timers.filter(t => t.at <= clock)) {
            timers.splice(timers.indexOf(timer), 1);
            timer.run();
        }
    };
    const scene = Object.assign(Object.create(PlotScene.prototype), {
        time: { delayedCall: vi.fn((ms: number, run: () => void) => { timers.push({ at: clock + ms, run }); }) },
        battleSfx: { play: vi.fn(async () => undefined) },
        dialogService: { openDialog: vi.fn(() => ({ closed: { subscribe: vi.fn() } })), open: vi.fn(() => ({ closed: { subscribe: vi.fn() } })) },
        busyUntilClosed: vi.fn(),
        sayLines: vi.fn(async () => undefined),
        children: { getByName: vi.fn((name: string) => (name === placedPropName(piece('chimecho_bell_stand')) ? sprite : null)) },
        tweens: {
            addCounter: vi.fn((config: (typeof counters)[number]['config']) => {
                const tween = { config, stop: vi.fn(() => config.onStop({ getValue: () => 0 })) };
                counters.push(tween);
                return tween;
            }),
        },
    });
    const dispatch = (interaction: HomeInteraction): boolean =>
        Reflect.get(PlotScene.prototype, 'dispatch').call(scene, interaction, { x: 0, y: 0 }) as boolean;
    const effects = (): readonly WalkEffectFrame[] => (Reflect.get(scene, 'walkEffects') as WalkEffectLog).active();
    return { scene, sprite, counters, dispatch, elapse, effects };
}

describe('the furniture follow-ups\' verbs', () => {
    it('rings the bell stand: the guild bell, and a rock that settles back to rest', () => {
        setReducedMotionOverride(false);
        const f = fixture();
        expect(f.dispatch(verb(piece('chimecho_bell_stand')))).toBe(true);
        expect(f.scene.battleSfx.play).toHaveBeenCalledWith('EVT_Assembly_Bell', { volume: BALANCE.homeBellRing.volume });
        expect(f.counters).toHaveLength(1);
        const { config } = f.counters[0];
        expect(config.to).toBe(BALANCE.homeBellRing.ms);
        config.onUpdate({ getValue: () => 120 });
        expect(f.sprite.angle).toBeCloseTo(bellSwayAngle(120));
        expect(f.sprite.angle).not.toBe(0);
        config.onComplete({ getValue: () => BALANCE.homeBellRing.ms });
        expect(f.sprite.angle).toBe(0);
    });

    it('starts the rock again on a second ring, stopping the first', () => {
        setReducedMotionOverride(false);
        const f = fixture();
        f.dispatch(verb(piece('chimecho_bell_stand')));
        f.dispatch(verb(piece('chimecho_bell_stand')));
        expect(f.counters).toHaveLength(2);
        expect(f.counters[0].stop).toHaveBeenCalled();
        expect(f.scene.battleSfx.play).toHaveBeenCalledTimes(2);
    });

    it('keeps the sound and drops the rock under Reduce Motion', () => {
        setReducedMotionOverride(true);
        const f = fixture();
        expect(f.dispatch(verb(piece('chimecho_bell_stand')))).toBe(true);
        expect(f.scene.battleSfx.play).toHaveBeenCalledTimes(1);
        expect(f.counters).toHaveLength(0);
        expect(f.sprite.angle).toBe(0);
    });

    it('opens the chest\'s home storage at the Kangaskhan Rock', () => {
        const f = fixture();
        expect(f.dispatch(verb(piece('kangaskhan_rock')))).toBe(true);
        const chest = fixture();
        chest.dispatch(verb(piece('chest')));
        expect(f.scene.dialogService.openDialog).toHaveBeenCalledWith(STORAGE_DIALOG, expect.objectContaining({ data: { scope: 'home' } }));
        expect(f.scene.dialogService.openDialog.mock.calls[0]).toEqual(chest.scene.dialogService.openDialog.mock.calls[0]);
    });

    it('refuses a visitor at the rock out loud', () => {
        const f = fixture();
        const item = piece('kangaskhan_rock');
        const def = getFurnitureDef(item.furnitureId)!;
        Object.assign(f.scene, { canWaterAsVisitor: () => false });
        f.dispatch({ kind: 'refused', lineKey: VISITOR_REFUSAL_KEY,
            target: { item, def, verb: HOME_INTERACT.storage, adjacent: false, cell: { x: 2, y: 2 } } });
        expect(f.scene.sayLines).toHaveBeenCalledWith([VISITOR_REFUSAL_KEY]);
        expect(f.scene.dialogService.openDialog).not.toHaveBeenCalled();
    });

    it('says a piece\'s own read lines, and leaves the bookshelf on the Team Log', () => {
        for (const id of ['expedition_map_wall', 'pelipper_post_box']) {
            const f = fixture();
            f.dispatch(verb(piece(id)));
            expect(f.scene.sayLines, id).toHaveBeenCalledWith([...getFurnitureDef(id)!.readLines!]);
            expect(f.scene.dialogService.open, id).not.toHaveBeenCalled();
        }
        const shelf = fixture();
        shelf.dispatch(verb(piece('bookshelf')));
        expect(shelf.scene.sayLines).not.toHaveBeenCalled();
        expect(shelf.scene.dialogService.open).toHaveBeenCalledTimes(1);
    });
});

describe('the one-shot effects and the dig target, as the 3D frames list them', () => {
    it('lists a ring at the bell\'s feet for the rock\'s span, and nothing after', () => {
        setReducedMotionOverride(false);
        const f = fixture();
        f.dispatch(verb(piece('chimecho_bell_stand')));
        expect(f.effects()).toEqual([expect.objectContaining({
            kind: 'ring', instanceId: 'chimecho_bell_stand-1', x: 120, y: 152, startedMs: expect.any(Number),
        })]);
        f.elapse(bellSwayMs() - 1);
        expect(f.effects()).toHaveLength(1);
        f.elapse(1);
        expect(f.effects()).toEqual([]);
    });

    it('lists the ring under Reduce Motion too: each view drops the rock itself', () => {
        setReducedMotionOverride(true);
        const f = fixture();
        f.dispatch(verb(piece('chimecho_bell_stand')));
        expect(f.counters).toHaveLength(0);
        expect(f.effects().map(effect => effect.kind)).toEqual(['ring']);
    });

    it('keeps one ring per bell: a second ring is a new id, the first ends at once', () => {
        setReducedMotionOverride(false);
        const f = fixture();
        f.dispatch(verb(piece('chimecho_bell_stand')));
        const [first] = f.effects();
        f.elapse(100);
        f.dispatch(verb(piece('chimecho_bell_stand')));
        const listed = f.effects();
        expect(listed).toHaveLength(1);
        expect(listed[0].id).toBeGreaterThan(first.id);
        // The first ring's own timer ends nothing of the second's.
        f.elapse(bellSwayMs() - 100);
        expect(f.effects()).toEqual(listed);
        f.elapse(100);
        expect(f.effects()).toEqual([]);
    });

    it('lists a watering on its flower at the splash for the whole drops-and-splash span', async () => {
        const f = fixture();
        Object.assign(f.scene, {
            scene: { isActive: () => true },
            particles: { resolveParticleKey: () => null, playOnceAt: vi.fn() },
            wait: vi.fn(async () => undefined),
        });
        await Reflect.get(PlotScene.prototype, 'playWateringVfx').call(f.scene, 'rose-1', 40, 64);
        expect(f.effects()).toEqual([expect.objectContaining({ kind: 'water', instanceId: 'rose-1', x: 40, y: 64 })]);
        f.elapse(3 * 130 + 260);
        expect(f.effects()).toEqual([]);
    });

    it('opens a diary with its Team Log and shuts it as the log closes, in 2D and in the frames', async () => {
        setReducedMotionOverride(false);
        const f = fixture();
        const item: PlacedItem = { ...piece('diary_purple'), layer: 'surface' };
        const book = { x: 88, y: 70, play: vi.fn(), playReverse: vi.fn(), setFrame: vi.fn(), anims: { stop: vi.fn() } };
        const closed = new Subject<void>();
        const sheet = getFurnitureDef('diary_purple')!.baseTexture;
        Object.assign(f.scene, {
            scene: { isActive: () => true },
            textures: { exists: () => true },
            sheetLoader: {
                get: () => ({ rows: 1, frames_per_row: 4 }),
                textureKey: (_category: string, key: string) => `sheet:objects:${key}`,
                resolveAnim: () => 'diary-anim',
            },
            children: { getByName: vi.fn((name: string) => (name === placedPropName(item) ? book : null)) },
        });
        f.scene.dialogService.open.mockReturnValue({ closed });
        expect(f.dispatch(verb(item))).toBe(true);
        expect(f.scene.dialogService.open).toHaveBeenCalledWith(TeamLogDialogComponent, expect.anything());
        expect(f.scene.sayLines).not.toHaveBeenCalled();
        expect(book.play).toHaveBeenCalledWith('diary-anim');
        expect(f.effects()).toEqual([expect.objectContaining({ kind: 'opening', instanceId: item.instanceId, x: 88, y: 70 })]);
        // Open for as long as the log is up, whatever the clock says.
        f.elapse(10_000);
        expect(f.effects().map(effect => effect.kind)).toEqual(['opening']);
        closed.next();
        await Promise.resolve();
        expect(book.playReverse).toHaveBeenCalledWith('diary-anim');
        expect(f.effects()).toEqual([expect.objectContaining({ kind: 'closing', instanceId: item.instanceId })]);
        const span = usedStripMs(4, animatedObject(sheet)!.fps);
        expect(span).toBe(500);
        f.elapse(span - 1);
        expect(f.effects().map(effect => effect.kind)).toEqual(['closing']);
        f.elapse(1);
        expect(f.effects()).toEqual([]);
    });

    it('shows the open and shut diary at once under Reduce Motion, and still lists both for the 3D view', async () => {
        setReducedMotionOverride(true);
        const f = fixture();
        const item: PlacedItem = { ...piece('diary_green'), layer: 'surface' };
        const book = { x: 88, y: 70, play: vi.fn(), playReverse: vi.fn(), setFrame: vi.fn(), anims: { stop: vi.fn() } };
        const closed = new Subject<void>();
        const sheet = getFurnitureDef('diary_green')!.baseTexture;
        Object.assign(f.scene, {
            scene: { isActive: () => true },
            textures: { exists: () => true },
            sheetLoader: { get: () => ({ rows: 1, frames_per_row: 4 }), textureKey: () => 'atlas', resolveAnim: () => 'diary-anim' },
            children: { getByName: vi.fn(() => book) },
        });
        f.scene.dialogService.open.mockReturnValue({ closed });
        f.dispatch(verb(item));
        expect(book.play).not.toHaveBeenCalled();
        expect(book.setFrame).toHaveBeenLastCalledWith(`${sheet}_000_003.png`);
        expect(f.effects().map(effect => effect.kind)).toEqual(['opening']);
        closed.next();
        await Promise.resolve();
        expect(book.playReverse).not.toHaveBeenCalled();
        expect(book.setFrame).toHaveBeenLastCalledWith(`${sheet}_000_000.png`);
        expect(f.effects().map(effect => effect.kind)).toEqual(['closing']);
    });

    it('closes nothing once a restaging has cleared the log and redrawn the room shut', async () => {
        const f = fixture();
        const item: PlacedItem = { ...piece('diary_green'), layer: 'surface' };
        const book = { x: 0, y: 0, play: vi.fn(), playReverse: vi.fn(), setFrame: vi.fn(), anims: { stop: vi.fn() } };
        const closed = new Subject<void>();
        Object.assign(f.scene, {
            scene: { isActive: () => true },
            textures: { exists: () => true },
            sheetLoader: { get: () => ({ rows: 1, frames_per_row: 4 }), textureKey: () => 'atlas', resolveAnim: () => 'diary-anim' },
            children: { getByName: vi.fn(() => book) },
        });
        f.scene.dialogService.open.mockReturnValue({ closed });
        f.dispatch(verb(item));
        Reflect.set(f.scene, 'walkEffectLog', undefined);
        closed.next();
        await Promise.resolve();
        expect(book.playReverse).not.toHaveBeenCalled();
        expect(f.effects()).toEqual([]);
    });

    it('reports the dig target only while its 2D outline shows', () => {
        const scene = Object.create(PlotScene.prototype) as object;
        const digFrame = () => Reflect.get(PlotScene.prototype, 'digFrame').call(scene) as unknown;
        expect(digFrame()).toBeNull();
        const marker = { scene: {}, visible: true, x: 48, y: 80, width: 32, height: 16 };
        Reflect.set(scene, 'digMarker', marker);
        expect(digFrame()).toEqual({ x: 48, y: 80, w: 32, h: 16 });
        marker.visible = false;
        expect(digFrame()).toBeNull();
        Object.assign(marker, { visible: true, scene: undefined });
        expect(digFrame()).toBeNull();
    });
});
