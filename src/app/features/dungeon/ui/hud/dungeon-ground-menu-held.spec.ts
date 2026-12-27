import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import type { DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { enNode } from '../../../../../testing/en-pack';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { bagLimitFor } from '../../../../shared/config/bag-limits.config';

/**
 * The Items page lists what the team is holding, before the bag's stacks,
 * and Take is on that item's own page (owner 2026-12-24). Over the REAL
 * `DungeonTurnStore`, as `dungeon-ground-menu-take.spec.ts` is; the engine's
 * half of Take is `turn-system/take-held-item.spec.ts`.
 */

/** How many Oran Berries one bag slot holds. */
const ORAN_STACK = bagLimitFor('oran_berry')!;

const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        const value = enNode(key);
        if (typeof value !== 'string') return key;
        return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

const PARTNER = 'roster-partner';

function snapshot(
    id: string,
    species: string,
    pos: { x: number; y: number },
    extra: Partial<DungeonEntitySnapshot> = {},
): DungeonEntitySnapshot {
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: pos,
        direction: 'down',
        stats: createEntityStats(species, 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        ...extra,
    };
}

interface Arrange {
    leader?: Partial<DungeonEntitySnapshot>;
    ally?: Partial<DungeonEntitySnapshot>;
    fill?: (store: InstanceType<typeof DungeonTurnStore>) => void;
}

function render(arrange: Arrange = {}) {
    const pad = new Subject<{ type: string; action: string }>();
    const submitAction = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            // Solo: the Team page lists no online teammates.
            { provide: PARTY_ROSTER, useValue: { isActive: () => false, peers: () => [] } },
            { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
            { provide: TranslationService, useValue: translations },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.syncEntities([
        snapshot('player', 'Squirtle', { x: 5, y: 5 }, { isPlayer: true, ...arrange.leader }),
        snapshot(PARTNER, 'Charmander', { x: 6, y: 5 }, { isAlly: true, ...arrange.ally }),
    ]);
    store.setPhase('player');
    arrange.fill?.(store);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    const buttons = () => [...host().querySelectorAll<HTMLButtonElement>('button')];
    const key = (k: string) => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        fixture.detectChanges();
    };
    const press = (action: string) => {
        pad.next({ type: 'down', action });
        fixture.detectChanges();
    };
    const row = (label: string) =>
        buttons().find(b => b.textContent?.trim().startsWith(label));
    const click = (label: string) => {
        const button = row(label);
        expect(button, label).toBeDefined();
        button!.click();
        fixture.detectChanges();
    };
    const info = () => host().querySelector('.menu-info')?.textContent?.trim() ?? '';
    const selected = () => host().querySelector('.menu-item.selected, .lib-game-menu-item.active')?.textContent?.trim();
    const rowLabels = () =>
        [...host().querySelectorAll<HTMLElement>('.menu-item, .lib-game-menu-item')].map(b =>
            (b.querySelector('.item-name') ?? b).textContent?.trim(),
        );
    return { store, fixture, submitAction, key, press, row, click, info, selected, rowLabels };
}

/** The Items page's rows, by accessible name. */
function bagLabels(view: ReturnType<typeof render>): (string | null)[] {
    return [...(view.fixture.nativeElement as HTMLElement).querySelectorAll('.menu-scroll .item-entry')].map(row =>
        row.getAttribute('aria-label'),
    );
}

function openItems(view: ReturnType<typeof render>): void {
    view.key('Escape');
    view.click('Items');
}

/** The row the cursor is on, by accessible name. */
const cursorRow = (view: ReturnType<typeof render>) =>
    (view.fixture.nativeElement as HTMLElement).querySelector('.menu-scroll .item-entry.selected')?.getAttribute('aria-label');

const boxNotice = (view: ReturnType<typeof render>) =>
    (view.fixture.nativeElement as HTMLElement).querySelector('app-item-box .notice')?.textContent?.trim();

const withBerries = (store: InstanceType<typeof DungeonTurnStore>) => {
    expect(store.addToInventory('oran_berry', 3)).toBe(true);
};

describe('ground menu — the bag lists what the team is holding', () => {
    it('before the stacks, leader first, each with its holder in words, the cursor on the first own item', () => {
        const view = render({
            leader: { heldItem: 'power_band' },
            ally: { heldItem: 'pecha_scarf', nickname: 'Ember' },
            fill: withBerries,
        });
        openItems(view);
        expect(bagLabels(view)).toEqual(['Power Band, Held by Squirtle', 'Pecha Scarf, Held by Ember', `Oran Berry, 3, ${ORAN_STACK} a stack`]);
        expect(cursorRow(view)).toBe(`Oran Berry, 3, ${ORAN_STACK} a stack`);
        expect((view.fixture.nativeElement as HTMLElement).querySelectorAll('app-bag-holder')).toHaveLength(2);
    });

    it('picking one opens its Take, which spends the engine action the member page does', () => {
        const view = render({ ally: { heldItem: 'power_band' }, fill: withBerries });
        openItems(view);
        view.key('ArrowUp');
        view.key('Enter');
        expect(view.rowLabels()).toEqual(['Take the Power Band']);
        expect(boxNotice(view)).toBe('Back into the bag.');
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'takeItem', targetId: PARTNER });
    });

    it('Back from it lands on the row it came from', () => {
        const view = render({ ally: { heldItem: 'power_band' }, fill: withBerries });
        openItems(view);
        view.press('dungeonGroundMenuUp');
        view.press('dungeonGroundMenuConfirm');
        view.press('dungeonGroundMenuBack');
        expect(cursorRow(view)).toBe('Power Band, Held by Charmander');
    });

    it('a full bag says so on the page and refuses the press', () => {
        const view = render({
            ally: { heldItem: 'power_band' },
            fill: store => {
                store.setBagCap(1);
                withBerries(store);
            },
        });
        openItems(view);
        view.key('ArrowUp');
        view.key('Enter');
        expect(boxNotice(view)).toContain('The bag is full (1/1)');
        expect(view.row('Take the Power Band')!.getAttribute('aria-disabled')).toBe('true');
        view.key('Enter');
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('a stuck one is marked and answers its press in the log', () => {
        const view = render({ leader: { heldItem: 'power_band', heldItemSticky: true }, fill: withBerries });
        openItems(view);
        expect(bagLabels(view)[0]).toBe('Power Band, Held by Squirtle, Stuck');
        const before = view.store.messages().length;
        view.key('ArrowUp');
        view.key('Enter');
        expect(view.store.messages().slice(before).map(m => m.key)).toEqual(['story.bag.sticky.heldBlocked']);
        expect(bagLabels(view)).toHaveLength(2);
    });

    it('an empty bag still opens on what is held, and is shut when nothing is', () => {
        const held = render({ ally: { heldItem: 'power_band' } });
        openItems(held);
        expect(bagLabels(held)).toEqual(['Power Band, Held by Charmander']);

        const none = render();
        none.key('Escape');
        expect(none.row('Items')!.getAttribute('aria-disabled') ?? String(none.row('Items')!.disabled)).toBe('true');
    });

    it('a berry is as quick as with nothing held: open, confirm, Use, and Back lands on it', () => {
        const view = render({ leader: { heldItem: 'power_band' }, ally: { heldItem: 'pecha_scarf' }, fill: withBerries });
        openItems(view);
        view.key('Enter');
        expect(view.rowLabels()[0]).toBe('Use');
        view.key('Backspace');
        expect(cursorRow(view)).toBe(`Oran Berry, 3, ${ORAN_STACK} a stack`);
    });

    it('a mouse at rest where the page opens leaves the cursor on the first own item; a moved one takes it', () => {
        const view = render({ leader: { heldItem: 'power_band' }, fill: withBerries });
        openItems(view);
        const held = (view.fixture.nativeElement as HTMLElement).querySelector('.menu-scroll .item-entry')!;
        const enter = (clientY: number) => {
            held.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', clientX: 50, clientY }));
            view.fixture.detectChanges();
        };
        // Not heard from on this floor (the player came in by keyboard)…
        enter(80);
        expect(cursorRow(view)).toBe(`Oran Berry, 3, ${ORAN_STACK} a stack`);
        // …and heard from, but still since.
        document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 80 }));
        enter(80);
        expect(cursorRow(view)).toBe(`Oran Berry, 3, ${ORAN_STACK} a stack`);
        enter(70);
        expect(cursorRow(view)).toBe('Power Band, Held by Squirtle');
    });

    it('acts on the stack under the cursor, not the one a held row pushed it past', () => {
        const view = render({
            leader: { heldItem: 'power_band' },
            // Two stacks of one item: only its bag index tells them apart.
            fill: store => store.resumeRunState(1, 100, [
                { itemKey: 'oran_berry', count: 99 },
                { itemKey: 'iron_thorn', count: 5 },
                { itemKey: 'oran_berry', count: 2 },
            ]),
        });
        openItems(view);
        view.key('ArrowDown');
        view.key('ArrowDown');
        expect(cursorRow(view)).toBe(`Oran Berry, 2, ${ORAN_STACK} a stack`);
        view.key('Enter');
        view.click('Place');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'placeItem', itemKey: 'oran_berry', bagIndex: 2 });
    });

    it('Sort orders the stacks under the held items, and the cursor stays on its own', () => {
        const view = render({
            leader: { heldItem: 'power_band' },
            fill: store => store.resumeRunState(1, 100, [
                { itemKey: 'iron_thorn', count: 5 },
                { itemKey: 'oran_berry', count: 2 },
            ]),
        });
        openItems(view);
        expect(cursorRow(view)).toBe('Iron Thorn, 5, 99 a stack');
        view.fixture.componentInstance.sortBag();
        view.fixture.detectChanges();
        expect(bagLabels(view)).toEqual(['Power Band, Held by Squirtle', `Oran Berry, 2, ${ORAN_STACK} a stack`, 'Iron Thorn, 5, 99 a stack']);
        expect(cursorRow(view)).toBe('Iron Thorn, 5, 99 a stack');
    });

    it('Throw lists the bag alone, the cursor on its first row, after an Items page that never drew', () => {
        const view = render({ leader: { heldItem: 'power_band' }, fill: store => { withBerries(store); store.addToInventory('iron_thorn', 5); } });
        const menu = view.fixture.componentInstance as unknown as { openFromHud(page: 'main' | 'items'): void; closeMenu(): void; openThrow(): void };
        menu.openFromHud('items');
        menu.closeMenu();
        menu.openFromHud('main');
        menu.openThrow();
        view.fixture.detectChanges();
        expect(bagLabels(view)).toEqual([`Oran Berry, 3, ${ORAN_STACK} a stack`, 'Iron Thorn, 5, 99 a stack']);
        expect(cursorRow(view)).toBe(`Oran Berry, 3, ${ORAN_STACK} a stack`);
    });

    it('choosing for a quick slot lists the bag alone', () => {
        const view = render({ ally: { heldItem: 'power_band' }, fill: withBerries });
        view.fixture.componentInstance.chooseForQuickSlot(0);
        view.fixture.detectChanges();
        expect(bagLabels(view)).toEqual([`Oran Berry, 3, ${ORAN_STACK} a stack`]);
    });
});
