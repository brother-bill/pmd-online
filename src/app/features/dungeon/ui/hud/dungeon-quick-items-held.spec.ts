import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, LibToolTipDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { logText } from '../../../../../testing/log-text';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../shared/config/ui-scale.config';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { InventoryItem } from '../../lib/turn-system';
import type { DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonHudOverlayComponent } from './dungeon-hud-overlay.component';
import { DungeonItemWheelComponent } from './dungeon-item-wheel.component';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';

/**
 * The bag lists what the team is holding first (owner 2026-12-24), and the
 * quick slots do not move for it: Shift + 1-8, the item wheel and a pressed
 * cell each reach the same stack of the bag with nobody, one Pokémon or a
 * whole team of four holding something, and never a held item. The real
 * strip, wheel, ground menu and slot store in the real overlay, as
 * `dungeon-quick-items-focus.spec.ts` has them.
 */

/** Two stacks of berries, so only a bag index tells them apart, and a band beside the held ones. */
const BAG: InventoryItem[] = [
    { itemKey: 'iron_thorn', count: 5 },
    { itemKey: 'oran_berry', count: 99 },
    { itemKey: 'power_band', count: 1 },
    { itemKey: 'reviver_seed', count: 1 },
    { itemKey: 'oran_berry', count: 2 },
    { itemKey: 'blast_seed', count: 3 },
    { itemKey: 'apple_red', count: 1 },
];
/** Eight slots; the fifth is empty and nothing is left of the eighth, though it is held. */
const SLOTS = ['oran_berry', 'power_band', 'iron_thorn', 'reviver_seed', null, 'blast_seed', 'apple_red', 'pecha_scarf'];
const TITLES = ['Oran Berry', 'Power Band', 'Iron Thorn', 'Reviver Seed', null, 'Blast Seed', 'Apple'];
const HELD = ['power_band', 'pecha_scarf', 'power_band', 'pecha_scarf'];
const SPECIES = ['Charmander', 'Squirtle', 'Pikachu', 'Eevee'];
const PROFILE = {
    id: 'main', teamName: 'Rescue Team', money: 0, rankPoints: 0, storyFlags: {}, updatedAt: '2026-12-01T00:00:00.000Z',
};

/** A team of four, the first `held` of them holding something. */
const team = (held: number): DungeonEntitySnapshot[] =>
    SPECIES.map((speciesName, i) => ({
        id: i === 0 ? 'player' : `ally-${i}`, speciesName, pokemonId: '0000', position: { x: i + 1, y: 1 }, direction: 'down',
        stats: createEntityStats(speciesName, 10), moves: ['Tackle'], isPlayer: i === 0, isAlly: i > 0,
        heldItem: i < held ? HELD[i] : null,
    }));

afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('pmd:ui-settings');
    document.body.innerHTML = '';
});

async function setup(held: number, { instant = false } = {}) {
    const pad = new Subject<{ type: string; action: string }>();
    const submitAction = vi.fn();
    TestBed.overrideComponent(DungeonHudOverlayComponent, {
        set: { imports: [LibToolTipDirective, DungeonQuickItemsComponent, DungeonGroundMenuComponent], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    TestBed.configureTestingModule({
        providers: [
            new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: false }).provider(),
            {
                provide: TranslationService,
                useValue: { instant: (key: string, params?: Record<string, string | number>) => logText(key, params) },
            },
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DatabaseService, useValue: fakeDatabaseService({ profile: [PROFILE] }).service },
            { provide: PARTY_ROSTER, useValue: { isActive: () => false, peers: () => [] } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
            { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
        ],
    });
    if (instant) TestBed.inject(UiSettingsService).setQuickSlotsInstant(true);
    const store = TestBed.inject(DungeonTurnStore);
    const quick = TestBed.inject(QuickSlotsService);
    for (const [slot, itemKey] of SLOTS.entries()) if (itemKey) await quick.assign(slot, itemKey);
    const hud = TestBed.createComponent(DungeonHudOverlayComponent);
    const wheel = TestBed.createComponent(DungeonItemWheelComponent);
    document.body.append(hud.nativeElement, wheel.nativeElement);
    store.startDungeon();
    store.resumeRunState(1, 100, BAG.map(stack => ({ ...stack })));
    store.syncEntities(team(held));
    store.setPhase('player');
    const settle = async () => {
        for (const fixture of [hud, wheel, hud, wheel]) {
            fixture.detectChanges();
            await fixture.whenStable();
        }
    };
    await settle();
    const host = hud.nativeElement as HTMLElement;
    const labels = (root: HTMLElement, selector: string) =>
        [...root.querySelectorAll(selector)].map(cell => cell.getAttribute('aria-label'));
    return {
        submitAction,
        title: () => host.querySelector('app-dungeon-ground-menu .menu-title')?.textContent?.trim(),
        bagRows: () => labels(host, 'app-dungeon-ground-menu .menu-scroll .item-entry'),
        cursorRow: () => labels(host, 'app-dungeon-ground-menu .menu-scroll .item-entry.selected')[0],
        cells: () => labels(host, '[data-quick-slot]'),
        spokes: () => labels(wheel.nativeElement as HTMLElement, '.wheel button'),
        clickCell: async (n: number) => {
            host.querySelector<HTMLElement>(`[data-quick-slot="${n}"]`)!.click();
            await settle();
        },
        key: async (key: string, init: KeyboardEventInit = {}) => {
            (document.activeElement ?? document.body).dispatchEvent(
                new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true, ...init }),
            );
            await settle();
        },
        pick: async (label: string) => {
            const row = [...host.querySelectorAll<HTMLElement>('.lib-game-menu-item')].find(r => r.textContent?.trim() === label);
            expect(row, label).toBeDefined();
            row!.click();
            await settle();
        },
        pad: async (action: string, type: 'down' | 'up' = 'down') => {
            pad.next({ type, action });
            await settle();
        },
    };
}

type View = Awaited<ReturnType<typeof setup>>;
const shift = (view: View, n: number) => view.key(String(n), { code: `Digit${n}`, shiftKey: true });

describe.each([0, 1, 4])('quick slots with %i held items', held => {
    it('the cells and the wheel show what they show with nothing held', async () => {
        const look = async (count: number) => {
            const view = await setup(count);
            const cells = view.cells();
            await view.pad('itemWheelHold');
            const spokes = view.spokes();
            TestBed.resetTestingModule();
            document.body.innerHTML = '';
            return { cells, spokes };
        };
        const bare = await look(0);
        expect(bare.cells).toHaveLength(8);
        expect(bare.spokes).toHaveLength(8);
        expect(bare.cells[0]).toContain('Oran Berry, 101');
        // Held by a teammate is not "in the bag": the scarf's slot has none left.
        expect(bare.cells[7]).toContain('Pecha Scarf');
        expect(await look(held)).toEqual(bare);
    });

    it('Shift + 1-8, the wheel and a pressed cell each open their own stack', async () => {
        const view = await setup(held);
        for (const [slot, title] of TITLES.entries()) {
            if (!title) continue;
            const n = slot + 1;
            await shift(view, n);
            expect(view.title(), `Shift + ${n}`).toBe(title);
            await view.key('Escape');
            expect(view.title()).toBeUndefined();

            await view.clickCell(n);
            expect(view.title(), `cell ${n}`).toBe(title);
            await view.key('Escape');

            await view.pad('itemWheelHold');
            await view.pad(`itemWheelSlot${n}`);
            await view.pad('itemWheelHold', 'up');
            expect(view.title(), `spoke ${n}`).toBe(title);
            await view.key('Escape');
        }
        await shift(view, 8);
        expect(view.title(), 'none left in the bag, whoever holds one').toBeUndefined();
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('its action spends the bag stack, by the bag\'s own index', async () => {
        const view = await setup(held);
        await shift(view, 1);
        await view.pick('Place');
        const [action] = view.submitAction.mock.calls[0] as [{ type: string; itemKey: string; bagIndex: number }];
        expect(action).toMatchObject({ type: 'placeItem', itemKey: 'oran_berry' });
        expect(BAG[action.bagIndex].itemKey).toBe('oran_berry');
    });

    it('with "Quick slots use instantly" on, one press asks whom for that berry, and Throw opens on the thorns', async () => {
        const view = await setup(held, { instant: true });
        await shift(view, 1);
        expect(view.title()).toContain('Oran Berry');
        await view.key('Escape');
        await view.key('Escape');
        await view.key('Escape');
        await view.key('Escape');
        await shift(view, 3);
        expect(view.cursorRow()).toBe('Iron Thorn, 5, in quick slot 3, 99 a stack');
        expect(view.bagRows().join()).not.toContain('Held by');
    });

    it('the bag opens on the first of the player\'s own items, under the held ones', async () => {
        const view = await setup(held);
        await view.key('i');
        expect(view.bagRows().filter(label => label?.includes('Held by'))).toHaveLength(held);
        expect(view.bagRows().slice(0, held).every(label => label?.includes('Held by'))).toBe(true);
        expect(view.cursorRow()).toBe('Iron Thorn, 5, in quick slot 3, 99 a stack');
    });
});
