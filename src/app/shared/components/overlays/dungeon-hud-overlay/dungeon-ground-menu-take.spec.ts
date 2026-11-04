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
import { createEntityStats } from '../../../lib/dungeon/turn-system/entity-stats-factory';
import type { DungeonEntitySnapshot } from '../../../lib/dungeon/turn-system/entity-types';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { enNode } from '../../../../../testing/en-pack';

/**
 * Party → member → Take (ticket #3111, the menu half): the held item goes
 * back into the bag, for the leader as well as an ally.
 *
 * Over the REAL `DungeonTurnStore`, as `dungeon-ground-menu-party.spec.ts`
 * is, because the refusals are store facts (what is held, what is stuck,
 * whether `hasRoomFor` says the bag takes one more) and a refusal lands in
 * the store's own log. The engine's half (the item moving, the turn spent,
 * the engine's own refusal) is `turn-system/take-held-item.spec.ts`.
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
            { provide: DungeonActionService, useValue: { submitAction } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            // Solo: the Party page lists no online teammates.
            { provide: PartySessionService, useValue: { isActive: () => false, peers: () => [] } },
            { provide: TranslationService, useValue: translations },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: vi.fn(),
                    unregisterAction: vi.fn(),
                    buttonEvents: () => pad,
                    analog: () => new Subject(),
                },
            },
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

/** The keyboard way in: Tab → Party → `member`. */
function openMember(view: ReturnType<typeof render>, member: string) {
    view.key('Tab');
    view.click('Party');
    view.click(member);
}

describe('ground menu — Party lists the leader first', () => {
    it('the leader is row 0, keyed "(you)", with the held item where an ally shows its order', () => {
        const view = render({ leader: { heldItem: 'power_band' } });
        view.key('Tab');
        view.click('Party');

        expect(view.rowLabels()).toEqual(['Squirtle (you)', 'Charmander']);
        const leaderRow = view.row('Squirtle (you)')!;
        expect(leaderRow.querySelector('.item-count')!.textContent!.trim()).toBe('Power Band');
        expect(leaderRow.getAttribute('aria-label')).toBe('Squirtle (you), Power Band');
        // An ally keeps its standing order in that column.
        expect(view.row('Charmander')!.querySelector('.item-count')!.textContent).toContain(
            "Let's go together",
        );
    });

    it('an empty-handed leader shows a dash, and a reader hears it in words', () => {
        const view = render();
        view.key('Tab');
        view.click('Party');

        const leaderRow = view.row('Squirtle (you)')!;
        expect(leaderRow.querySelector('.item-count')!.textContent!.trim()).toBe('—');
        expect(leaderRow.getAttribute('aria-label')).toBe('Squirtle (you), holding nothing');
    });
});

describe('ground menu — Party → member → Take', () => {
    it('leader → Take submits takeItem for the player, and closes the menu', () => {
        const view = render({ leader: { heldItem: 'power_band' } });
        openMember(view, 'Squirtle (you)');

        // The leader's submenu is Status and Take: no orders, no lead to hand over.
        expect(view.rowLabels()).toEqual(['Status', 'Take the Power Band']);
        view.key('ArrowDown');
        expect(view.info()).toContain('Back into the bag.');

        view.click('Take the Power Band');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'takeItem', targetId: 'player' });
        expect(view.row('Take the Power Band')).toBeUndefined();
    });

    it("ally → Take submits takeItem with the ally's id", () => {
        const view = render({ ally: { heldItem: 'power_band' } });
        openMember(view, 'Charmander');

        expect(view.rowLabels()).toEqual([
            'Status',
            'Tactics',
            'Switch to Charmander',
            'Take the Power Band',
        ]);
        view.click('Take the Power Band');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'takeItem', targetId: PARTNER });
    });

    it('a full bag greys the row (aria-disabled); choosing it logs why and submits nothing', () => {
        const view = render({
            ally: { heldItem: 'power_band' },
            fill: store => {
                store.setBagCap(1);
                expect(store.addToInventory('oran_berry', 1)).toBe(true);
            },
        });
        openMember(view, 'Charmander');

        const take = view.row('Take the Power Band')!;
        expect(take.getAttribute('aria-disabled')).toBe('true');
        expect(take.hasAttribute('disabled')).toBe(false);
        expect(take.getAttribute('aria-label')).toContain('The bag is full (1/1)');

        // The cursor on the row says why, pointing at Give to swap.
        take.dispatchEvent(new MouseEvent('mouseenter'));
        view.fixture.detectChanges();
        expect(view.info()).toContain('Give Charmander an item from the bag');

        const before = view.store.messages().length;
        take.click();
        view.fixture.detectChanges();
        expect(view.submitAction).not.toHaveBeenCalled();
        const said = view.store.messages().slice(before);
        expect(said.map(m => m.key)).toEqual(['dungeon.log.item.take-bag-full']);
        // Still open on the same submenu: a refusal costs nothing.
        expect(view.row('Take the Power Band')).toBeDefined();
    });

    it('a stuck item is refused the same way, in the words Give uses', () => {
        const view = render({ leader: { heldItem: 'power_band', heldItemSticky: true } });
        openMember(view, 'Squirtle (you)');

        const take = view.row('Take the Power Band')!;
        expect(take.getAttribute('aria-disabled')).toBe('true');
        view.key('ArrowDown');
        expect(view.info()).toContain('stuck to Squirtle');

        const before = view.store.messages().length;
        view.key('Enter');
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.store.messages().slice(before).map(m => m.key)).toEqual([
            'story.bag.sticky.heldBlocked',
        ]);
    });

    it('nothing held is refused the same way', () => {
        const view = render();
        openMember(view, 'Charmander');

        const take = view.row('Take a held item')!;
        expect(take.getAttribute('aria-disabled')).toBe('true');
        expect(view.rowLabels()[3]).toBe('Take a held item');

        const before = view.store.messages().length;
        take.click();
        view.fixture.detectChanges();
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.store.messages().slice(before).map(m => m.key)).toEqual([
            'dungeon.log.item.take-nothing',
        ]);
    });

    it('Enter reaches an ally\'s Take at its new index (three steps down)', () => {
        const view = render({ ally: { heldItem: 'power_band' } });
        openMember(view, 'Charmander');

        view.key('ArrowDown');
        view.key('ArrowDown');
        view.key('ArrowDown');
        expect(view.selected()).toBe('Take the Power Band');
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'takeItem', targetId: PARTNER });
    });

    it('pad confirm reaches the leader row and its Take, with no pointer at all', () => {
        const view = render({ leader: { heldItem: 'power_band' } });
        view.key('Tab');
        // Main menu: Party is row 2 (Moves, Items, Party).
        for (let i = 0; i < 2; i++) view.press('dungeonGroundMenuDown');
        expect(view.selected()).toContain('Party');
        view.press('dungeonGroundMenuConfirm');
        // Party: the leader is row 0, under the cursor already.
        expect(view.selected()).toContain('Squirtle (you)');
        view.press('dungeonGroundMenuConfirm');
        // The leader's submenu: Status, then Take.
        expect(view.selected()).toBe('Status');
        view.press('dungeonGroundMenuDown');
        expect(view.selected()).toBe('Take the Power Band');
        view.press('dungeonGroundMenuConfirm');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'takeItem', targetId: 'player' });
    });

    it('pad back leaves the submenu for the Party list, cursor on the member', () => {
        const view = render({ ally: { heldItem: 'power_band' } });
        view.key('Tab');
        view.click('Party');
        // The ally is row 1 now, under the leader.
        view.press('dungeonGroundMenuDown');
        view.press('dungeonGroundMenuConfirm');
        expect(view.rowLabels()).toContain('Take the Power Band');
        view.press('dungeonGroundMenuBack');
        expect(view.selected()).toContain('Charmander');
    });
});
