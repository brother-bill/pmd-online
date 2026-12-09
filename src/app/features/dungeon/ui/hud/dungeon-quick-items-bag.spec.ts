import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { enInstant } from '../../../../../testing/en-pack';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { InventoryItem } from '../../lib/turn-system';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';

/**
 * The bottom bar's Bag button names the key that presses it (doc 69 §6.2:
 * every on-screen key hint names the bound key; #6105): "Bag (I)" as its
 * tooltip and in its accessible name, from the binding, so a remap moves
 * it. Empty, it stays "The bag is empty": the key opens nothing then.
 */

function render(bag: InventoryItem[]) {
    const inventory = signal(bag);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonQuickItemsComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: { inventory } },
            {
                provide: TranslationService,
                useValue: { instant: (key: string, params?: Record<string, unknown>) => enInstant(key, params) },
            },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: () => undefined,
                    unregisterAction: () => undefined,
                    buttonEvents: () => new Subject(),
                },
            },
            { provide: LibSoundFxService, useValue: { play: () => undefined } },
        ],
    });
    const fixture = TestBed.createComponent(DungeonQuickItemsComponent);
    fixture.detectChanges();
    const bagButton = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.bag')!;
    return { fixture, inventory, bagButton, bindings: TestBed.inject(InputBindingsService) };
}

describe('the Bag button names its key (#6105)', () => {
    it('says "Bag (I)" in its tooltip and its accessible name, its visible word first', () => {
        const view = render([{ itemKey: 'oran_berry', count: 3 } as InventoryItem]);
        expect(view.bagButton().title).toBe('Bag (I)');
        expect(view.bagButton().getAttribute('aria-label')).toBe('Bag (I), 3 items');
    });

    it('follows a remap, and drops the key when none is bound', () => {
        const view = render([{ itemKey: 'oran_berry', count: 3 } as InventoryItem]);
        view.bindings.setBinding(INPUT_ACTIONS.DUNGEON_BAG, { keys: ['k'] });
        view.fixture.detectChanges();
        expect(view.bagButton().title).toBe('Bag (K)');
        expect(view.bagButton().getAttribute('aria-label')).toBe('Bag (K), 3 items');
        view.bindings.setBinding(INPUT_ACTIONS.DUNGEON_BAG, { keys: [] });
        view.fixture.detectChanges();
        expect(view.bagButton().title).toBe('Bag');
        expect(view.bagButton().getAttribute('aria-label')).toBe('Bag, 3 items');
    });

    it('empty, it is disabled and says so, with no key to press', () => {
        const view = render([]);
        expect(view.bagButton().disabled).toBe(true);
        expect(view.bagButton().title).toBe('The bag is empty');
        expect(view.bagButton().getAttribute('aria-label')).toBe('Bag, empty');
    });
});
