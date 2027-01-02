import { TestBed } from '@angular/core/testing';
import { DungeonTurnStore } from '../../lib/turn-system';
import { HudArrangeService } from './hud-arrange.service';

describe('HudArrangeService (doc 116 §7)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('opens only on a floor with no scene up, and a scene takes it away', () => {
        const store = TestBed.inject(DungeonTurnStore);
        const mode = TestBed.inject(HudArrangeService);
        expect([mode.open(), mode.on()]).toEqual([false, false]);
        store.startDungeon('Tiny Woods');
        expect(mode.on(), 'an ask off a floor is not kept').toBe(false);
        expect([mode.open(), mode.on()]).toEqual([true, true]);
        store.setCutsceneActive(true);
        expect([mode.on(), mode.open()]).toEqual([false, false]);
        store.setCutsceneActive(false);
        expect(mode.on()).toBe(false);
        mode.open();
        mode.close();
        expect(mode.on()).toBe(false);
    });
});
