import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';
import { createEntityStats } from '../../../lib/dungeon/turn-system/entity-stats-factory';
import { enNode } from '../../../../../testing/en-pack';

/**
 * The bottom bar's doors into the ground menu (doc 69 §3 [I] [J], ticket
 * H4): a quick slot uses its stack through the menu's OWN Use path, and Bag
 * / Menu open the menu where they say. Over the REAL run store, so stacks,
 * sticky rules and the refusal line are the store's own.
 */

function lookup(key: string): string {
    const node = enNode(key);
    return typeof node === 'string' ? node : key;
}

function render(fill: (store: InstanceType<typeof DungeonTurnStore>) => void, dialogUp = false) {
    const submitAction = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => dialogUp } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        lookup(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
                            String(params?.[name] ?? `{{${name}}}`),
                        ),
                },
            },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: vi.fn(),
                    unregisterAction: vi.fn(),
                    buttonEvents: () => new Subject(),
                    analog: () => new Subject(),
                },
            },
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
    fill(store);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const menu = fixture.componentInstance;
    const state = () => (menu as unknown as { menuState: () => string }).menuState();
    const act = (fn: () => void) => {
        fn();
        fixture.detectChanges();
    };
    return { fixture, store, menu, state, act, submitAction };
}

describe('a quick slot uses its stack through the menu’s own Use path', () => {
    it('an Oran Berry on a solo leader is used at once, as the bag would', () => {
        const view = render(store => {
            store.addToInventory('iron_thorn', 5);
            store.addToInventory('oran_berry', 2);
        });
        view.act(() => view.menu.quickUse(1));
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'oran_berry' });
    });

    it('throw-only ammunition opens the Throw page instead, and throws nothing yet', () => {
        const view = render(store => {
            store.addToInventory('iron_thorn', 5);
        });
        view.act(() => view.menu.quickUse(0));
        expect(view.state()).toBe('throw');
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('a stuck stack is refused with the bag’s own reason, and the menu stays shut', () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 1);
            store.makeRandomItemSticky();
        });
        const before = view.store.messages().length;
        view.act(() => view.menu.quickUse(0));
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.state()).toBe('closed');
        expect(view.store.messages().length).toBe(before + 1);
    });

    it('works from an open menu page too, and ignores a slot with nothing behind it', () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 1);
        });
        view.act(() => view.menu.openFromHud('main'));
        view.act(() => view.menu.quickUse(7));
        expect(view.submitAction).not.toHaveBeenCalled();
        view.act(() => view.menu.quickUse(0));
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'oran_berry' });
    });

    it('does nothing while a dialog owns input', () => {
        const view = render(store => store.addToInventory('oran_berry', 1), true);
        view.act(() => view.menu.quickUse(0));
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.state()).toBe('closed');
    });
});

describe('Bag and Menu open the ground menu where they say', () => {
    it('Bag opens on the bag page; a second press closes it', () => {
        const view = render(store => store.addToInventory('oran_berry', 1));
        view.act(() => view.menu.openFromHud('items'));
        expect(view.state()).toBe('items');
        view.act(() => view.menu.openFromHud('items'));
        expect(view.state()).toBe('closed');
    });

    it('Menu opens on the main page', () => {
        const view = render(() => undefined);
        view.act(() => view.menu.openFromHud('main'));
        expect(view.state()).toBe('main');
    });

    it('neither opens over a dialog', () => {
        const view = render(() => undefined, true);
        view.act(() => view.menu.openFromHud('main'));
        expect(view.state()).toBe('closed');
    });
});
