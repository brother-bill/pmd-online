import { afterEach, describe, expect, it, vi } from 'vitest';

import { STORAGE_DIALOG } from '../../../core/dialogs/storage.dialog';
import { BALANCE } from '../../../shared/config/balance.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import { setReducedMotionOverride } from '../../../shared/lib/motion/reduced-motion';
import { bellSwayAngle } from '../lib/bell-sway';
import { HOME_INTERACT, VISITOR_REFUSAL_KEY } from '../lib/home-interact';
import type { HomeInteraction, InteractTarget } from '../lib/home-interact';
import { placedPropName } from './placed-props';
import { PlotScene } from './plot.scene';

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
    const sprite = { active: true, angle: 0, data: new Map<string, unknown>(),
        setAngle(value: number) { this.angle = value; return this; },
        getData(key: string) { return this.data.get(key); },
        setData(key: string, value: unknown) { this.data.set(key, value); return this; } };
    type Step = (tween: { getValue(): number }) => void;
    const counters: { config: { to: number; onUpdate: Step; onComplete: Step; onStop: Step }; stop: ReturnType<typeof vi.fn> }[] = [];
    const scene = Object.assign(Object.create(PlotScene.prototype), {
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
    return { scene, sprite, counters, dispatch };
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
