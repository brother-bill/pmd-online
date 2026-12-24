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

/**
 * The Items page lists what the team is holding, after the bag's stacks,
 * and Take is on that item's own page (owner 2026-12-24). Over the REAL
 * `DungeonTurnStore`, as `dungeon-ground-menu-take.spec.ts` is; the engine's
 * half of Take is `turn-system/take-held-item.spec.ts`.
 */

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
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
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

const boxNotice = (view: ReturnType<typeof render>) =>
    (view.fixture.nativeElement as HTMLElement).querySelector('app-item-box .notice')?.textContent?.trim();

const withBerries = (store: InstanceType<typeof DungeonTurnStore>) => {
    expect(store.addToInventory('oran_berry', 3)).toBe(true);
};

describe('ground menu — the bag lists what the team is holding', () => {
    it('after the stacks, leader first, each with its holder in words', () => {
        const view = render({
            leader: { heldItem: 'power_band' },
            ally: { heldItem: 'pecha_scarf', nickname: 'Ember' },
            fill: withBerries,
        });
        openItems(view);
        expect(bagLabels(view)).toEqual(['Oran Berry, 3', 'Power Band, Held by Squirtle', 'Pecha Scarf, Held by Ember']);
        expect((view.fixture.nativeElement as HTMLElement).querySelectorAll('app-bag-holder')).toHaveLength(2);
    });

    it('picking one opens its Take, which spends the engine action the member page does', () => {
        const view = render({ ally: { heldItem: 'power_band' }, fill: withBerries });
        openItems(view);
        view.key('ArrowDown');
        view.key('Enter');
        expect(view.rowLabels()).toEqual(['Take the Power Band']);
        expect(boxNotice(view)).toBe('Back into the bag.');
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'takeItem', targetId: PARTNER });
    });

    it('Back from it lands on the row it came from', () => {
        const view = render({ ally: { heldItem: 'power_band' }, fill: withBerries });
        openItems(view);
        view.press('dungeonGroundMenuDown');
        view.press('dungeonGroundMenuConfirm');
        view.press('dungeonGroundMenuBack');
        const selected = (view.fixture.nativeElement as HTMLElement).querySelector('.menu-scroll .item-entry.selected');
        expect(selected?.getAttribute('aria-label')).toBe('Power Band, Held by Charmander');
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
        view.key('ArrowDown');
        view.key('Enter');
        expect(boxNotice(view)).toContain('The bag is full (1/1)');
        expect(view.row('Take the Power Band')!.getAttribute('aria-disabled')).toBe('true');
        view.key('Enter');
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('a stuck one is marked and answers its press in the log', () => {
        const view = render({ leader: { heldItem: 'power_band', heldItemSticky: true }, fill: withBerries });
        openItems(view);
        expect(bagLabels(view)[1]).toBe('Power Band, Held by Squirtle, Stuck');
        const before = view.store.messages().length;
        view.key('ArrowDown');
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

    it('choosing for a quick slot lists the bag alone', () => {
        const view = render({ ally: { heldItem: 'power_band' }, fill: withBerries });
        view.fixture.componentInstance.chooseForQuickSlot(0);
        view.fixture.detectChanges();
        expect(bagLabels(view)).toEqual(['Oran Berry, 3']);
    });
});
