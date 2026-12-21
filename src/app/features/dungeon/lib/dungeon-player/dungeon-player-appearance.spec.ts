import { DungeonPlayer } from './dungeon-player';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';

/** The mega-evolution path replaces the driver, not the roster member. */
describe('DungeonPlayer appearance on visual replacement', () => {
    it('equips the replacement before its sprites mount, retaining position and facing', () => {
        const old = { x: 120, y: 80, off: vi.fn(), destroy: vi.fn() };
        const shadow = { destroy: vi.fn() };
        const sprite = { on: vi.fn() };
        const driver = {
            setAccessories: vi.fn(),
            setShadowTone: vi.fn(),
            initSprites: vi.fn(() => ({ sprite, shadow: {} })),
            ensureAnimations: vi.fn(), setIdle: vi.fn(),
        };
        const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
            sprite: old, shadow,
            animationDriver: {
                getAccessories: () => ['ribbon-hat', 'gold-pendant'],
                getAccessoryFit: () => ({ hat: { x: 2, y: -1, rotation: 5, layer: 'auto' } }),
            },
            currentDirection: 'up-left',
            // `preRender` too: re-following the camera also installs the
            // screen-pixel scroll grid, which wraps it (camera-pixel-grid.ts).
            scene: { cameras: { main: { startFollow: vi.fn(), preRender: vi.fn() } } },
        }) as unknown as DungeonPlayer;
        player.swapVisual(driver as unknown as IDungeonAnimationDriver);
        // The look's nudges come with its pieces (parent #7316).
        expect(driver.setAccessories).toHaveBeenCalledExactlyOnceWith(
            ['ribbon-hat', 'gold-pendant'], { hat: { x: 2, y: -1, rotation: 5, layer: 'auto' } },
        );
        expect(driver.setAccessories.mock.invocationCallOrder[0]).toBeLessThan(driver.initSprites.mock.invocationCallOrder[0]);
        expect(driver.initSprites).toHaveBeenCalledExactlyOnceWith(120, 80);
        // The leader's new body stands on the team's yellow shadow too.
        expect(driver.setShadowTone).toHaveBeenCalledExactlyOnceWith('team');
        expect(driver.setShadowTone.mock.invocationCallOrder[0]).toBeLessThan(driver.initSprites.mock.invocationCallOrder[0]);
        expect(driver.setIdle).toHaveBeenCalledExactlyOnceWith('up-left');
        expect(old.destroy).toHaveBeenCalledOnce();
        expect(shadow.destroy).toHaveBeenCalledOnce();
    });
});
