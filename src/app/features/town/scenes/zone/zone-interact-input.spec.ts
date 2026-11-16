import { describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

import { ZoneScene } from './zone.scene';

/**
 * A zone visit (a Friend Area, a plain zone) hears the interact press. The
 * walk-up prompt is the base class's and showed over the sign and the camp
 * residents, but E / Space / pad X are opt-in (`installStationInput`) and
 * the zone never installed them, so only the test API's
 * `openDistrictStation` could talk to a resident (owner 2026-11-04, the
 * same bug as the region maps').
 */
function zone() {
    const keyboard = new Phaser.Events.EventEmitter();
    const events = new Phaser.Events.EventEmitter();
    const interact = vi.fn();
    const scene = Object.assign(Object.create(ZoneScene.prototype) as object, {
        input: { keyboard },
        events,
        cameras: { main: { setBackgroundColor: vi.fn() } },
        visitId: 1,
        createStations: async () => {},
        // The visit ends during staging: install must already have happened.
        scene: { isActive: () => false },
        interactWithNearestStation: interact,
    }) as unknown as { onDistrictCreate(): Promise<void> };
    return { scene, keyboard, interact };
}

describe('zone maps: the interact press reaches the walk-up', () => {
    it('hears E and Space, and not a held key repeating', async () => {
        const { scene, keyboard, interact } = zone();
        await scene.onDistrictCreate();
        keyboard.emit('keydown-E', { repeat: false });
        keyboard.emit('keydown-SPACE', { repeat: false });
        keyboard.emit('keydown-E', { repeat: true });
        expect(interact).toHaveBeenCalledTimes(2);
    });
});
