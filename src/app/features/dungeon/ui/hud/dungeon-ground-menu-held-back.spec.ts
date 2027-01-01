import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { holdPad } from '../../../../../testing/hold-confirm';

/**
 * One B is one step back in the ground menu, however long it is held, over
 * the real dialog layer and the real pad service (whose repeat of a held
 * button is the subject). The town menu's twin is in `hub-menu.component.spec`.
 */

@Component({ template: `<button type="button">ok</button>` })
class OverMenuComponent {}

function render() {
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: LibSoundFxService, useValue: { play: () => undefined } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    store.syncEntities([
        {
            id: 'player', speciesName: 'Charmander', pokemonId: '0004', isPlayer: true,
            isAlly: false, position: { x: 1, y: 1 }, moves: ['Scratch'], statuses: [],
            heldItem: null, stats: createEntityStats('Charmander', 10),
        } as never,
    ]);
    store.setPhase('player');
    store.addToInventory('oran_berry', 1);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const menu = fixture.componentInstance as unknown as { menuState(): string };
    // The bag, with the main page under it.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    return { state: () => menu.menuState() };
}

describe('ground menu: one B is one step back', () => {
    beforeEach(() => void vi.useFakeTimers());

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        vi.useRealTimers();
    });

    it('a held B that closes a dialog opened from the menu leaves the menu on its page', async () => {
        const view = render();
        const closed = vi.fn();
        TestBed.inject(DialogService).open(OverMenuComponent).closed.subscribe(closed);
        await holdPad(LibGamepadButton.B);
        expect(closed).toHaveBeenCalledOnce();
        expect(view.state()).toBe('items');
    });

    it('with no dialog up, a held B goes back one page, and the next one closes the menu', async () => {
        const view = render();
        await holdPad(LibGamepadButton.B);
        expect(view.state()).toBe('main');
        await holdPad(LibGamepadButton.B);
        expect(view.state()).toBe('closed');
    });
});
