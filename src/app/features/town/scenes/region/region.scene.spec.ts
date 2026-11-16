import { describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

import { LibGamepadButton } from '@singularity/ngx-ui';
import { fakeGamepad } from '../../../../../testing/fake-gamepad';
import {
    HalfturnScene,
    HarrowfieldScene,
    LastlightScene,
    ObservatoryScene,
    SaltlightScene,
    SkyreachStepsScene,
} from './region.scene';

/** The pad as the scene polls it (jsdom has no Gamepad API): X held while `pad.padX` is. */
const pad = { padX: false };
Object.defineProperty(navigator, 'getGamepads', {
    configurable: true,
    value: () => [fakeGamepad(pad.padX ? { [LibGamepadButton.X]: 1 } : {})],
});

/**
 * The region maps hear the interact press (owner 2026-11-04: "none of the
 * pokemon are talking when I try to interact with them, or the brass
 * telescope"). The prompt is the base class's and showed; the E / Space /
 * pad X listener is opt-in (`installStationInput`) and no region installed
 * it, so every press went nowhere. Driven on the real `onDistrictCreate`
 * of every region, through the real listener, to the walk-up resolver.
 */
const REGIONS = [
    ['Saltlight', SaltlightScene],
    ['Skyreach Steps', SkyreachStepsScene],
    ['Halfturn', HalfturnScene],
    ['the Observatory', ObservatoryScene],
    ['Harrowfield', HarrowfieldScene],
    ['Lastlight', LastlightScene],
] as const;

function region(ctor: (typeof REGIONS)[number][1]) {
    const keyboard = new Phaser.Events.EventEmitter();
    const events = new Phaser.Events.EventEmitter();
    const interact = vi.fn();
    const scene = Object.assign(Object.create(ctor.prototype) as object, {
        input: { keyboard },
        events,
        // The lit-lamp regions read a beat and bail once the visit is over.
        storyState: { hasBeat: async () => false },
        scene: { isActive: () => false },
        dialogService: { hasOpenDialogs: () => false },
        hubMenu: { open: () => false },
        worldMap: { isOpen: () => false },
        interactWithNearestStation: interact,
        // The end of a visit is BaseScene's own shutdown, which takes off the
        // frame listeners (`onFrame`); the rest of the teardown is not the
        // subject here.
        busSubscriptions: [],
        logger: { info: () => {} },
        onShutdown: () => {},
        cleanupScene: () => {},
    }) as unknown as { onDistrictCreate(): Promise<void>; handleShutdown(): void };
    return { scene, keyboard, events, interact };
}

describe('region maps: the interact press reaches the walk-up', () => {
    it.each(REGIONS)('%s hears E and Space', async (_name, ctor) => {
        const { scene, keyboard, interact } = region(ctor);
        await scene.onDistrictCreate();
        keyboard.emit('keydown-E', { repeat: false });
        keyboard.emit('keydown-SPACE', { repeat: false });
        expect(interact).toHaveBeenCalledTimes(2);
        // A held key's auto-repeat is not a second press.
        keyboard.emit('keydown-E', { repeat: true });
        expect(interact).toHaveBeenCalledTimes(2);
    });

    it.each(REGIONS)('%s hears the pad X on its edge, not a press held in from the gate', async (_name, ctor) => {
        const { scene, events, interact } = region(ctor);
        pad.padX = true;
        await scene.onDistrictCreate();
        events.emit('update');
        expect(interact).not.toHaveBeenCalled();
        pad.padX = false;
        events.emit('update');
        pad.padX = true;
        events.emit('update');
        expect(interact).toHaveBeenCalledTimes(1);
        pad.padX = false;
    });

    it('stops listening when the visit ends', async () => {
        const { scene, events, interact } = region(ObservatoryScene);
        await scene.onDistrictCreate();
        scene.handleShutdown();
        pad.padX = false;
        events.emit('update');
        pad.padX = true;
        events.emit('update');
        pad.padX = false;
        expect(interact).not.toHaveBeenCalled();
    });
});
