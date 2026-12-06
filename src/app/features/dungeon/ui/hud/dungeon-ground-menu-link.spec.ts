import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { LINK_BOX_ITEM_ID } from '../../../../shared/config/item-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { AppEvents, EventBus } from '../../../../shared/events';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * The Link Moves page, and what a link COSTS (owner, 2026-09-22): "shouldn't
 * it need a Link Box or some one-time-use item to link moves together? Right
 * now it seems like it's just an option to do in the dungeon if available."
 *
 * The page is gated per GAP rather than at the door, and this file is where
 * that decision is pinned: with an empty bag the page still opens (breaking a
 * chain is free and must stay reachable), a gap that would CHAIN is refused
 * with `aria-disabled` and a reason in WORDS — never dimming alone (WCAG
 * 1.4.1) — and a gap that would BREAK one is untouched. The engine owns the
 * spend; nothing here takes an item out of the bag.
 */

/** A leader with `moves` and the link flags the store snapshot carries. */
function leader(moves: string[], links: boolean[]) {
    return {
        id: 'player',
        speciesName: 'Charmander',
        isPlayer: true,
        moves,
        moveSlots: moves.map((name, i) => ({
            name,
            currentPp: 10,
            maxPp: 20,
            linkedToNext: links[i] === true,
        })),
        statuses: [],
        stats: {
            hp: 20, maxHp: 40, level: 12, atk: 10, def: 10, spAtk: 10, spDef: 10,
            speed: 10, travelSpeed: 1, iq: 0,
        },
    } as never;
}

function render(moves: string[], links: boolean[], linkBoxes: number) {
    const pad = new Subject<{ type: string; action: string }>();
    const addMessage = vi.fn();
    const bag = linkBoxes > 0 ? [{ itemKey: LINK_BOX_ITEM_ID, count: linkBoxes }] : [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: {
                // The main page's purse: Poké picked up on this run
                runMoney: () => 0,
                inventory: signal(bag),
                // The store's own rule, not a second one: a sticky pile pays
                // for nothing, so the menu counts what `looseCount` counts.
                looseCount: (itemKey: string) =>
                    bag.reduce((n, i) => (i.itemKey === itemKey ? n + i.count : n), 0),
                playerEntity: signal(leader(moves, links)),
                allyEntities: signal([]),
                downedTeammates: signal([]),
                floorNumber: signal(3),
                addMessage,
                isPlayerTurn: () => true, moveWheelOpen: () => false, hudFocusActive: () => false,
                setGroundMenuOpen: vi.fn(), onShopCarpet: signal(false),
                shopHostile: signal(false),
            } },
            { provide: DungeonActionService, useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            // Keys come back as themselves, so an assertion names the key the
            // UI asked for rather than a sentence en.json could reword.
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    function click(label: string) {
        const button = [...host().querySelectorAll('button')].find(b =>
            b.textContent?.trim().startsWith(label),
        );
        expect(button, label).toBeDefined();
        button!.click();
        fixture.detectChanges();
    }
    // Tab opens the ground menu; Moves, then the Link moves row.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    click('dungeon.hud.menu.moves');
    return {
        fixture,
        addMessage,
        click,
        openLinkPage: () => click('story.moves.link.open'),
        /** One row per gap, in order. */
        gapRows: () => [...host().querySelectorAll<HTMLElement>('.lib-game-menu-item')],
        info: () => host().querySelector('.menu-info')?.textContent?.trim() ?? '',
        hasRow: (label: string) =>
            [...host().querySelectorAll('button')].some(b =>
                b.textContent?.trim().startsWith(label),
            ),
    };
}

describe('the Link Moves page needs a Link Box to CHAIN', () => {
    let emitted: { index: number }[];

    beforeEach(() => {
        emitted = [];
        vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, payload: unknown) => {
            if (event === AppEvents.TOGGLE_MOVE_LINK) emitted.push(payload as { index: number });
            return true;
        }) as never);
    });

    afterEach(() => vi.restoreAllMocks());

    it('chains a gap when the bag holds a box, and asks the engine to spend it', () => {
        const view = render(['Ember', 'Scratch'], [false], 1);
        view.openLinkPage();
        const [gap] = view.gapRows();
        expect(gap.textContent).toContain('story.moves.link.unlinked');
        expect(gap.getAttribute('aria-disabled')).not.toBe('true');

        gap.click();
        view.fixture.detectChanges();
        expect(emitted).toEqual([{ index: 0 }]);
    });

    it('refuses the gap with an empty bag, in words and in the log', () => {
        const view = render(['Ember', 'Scratch'], [false], 0);
        view.openLinkPage();
        const [gap] = view.gapRows();
        // The reason is TEXT in the state column and in the aria-label (which
        // replaces the row's content for a screen reader), never the dimming.
        expect(gap.textContent).toContain('story.moves.link.needs-box');
        expect(gap.getAttribute('aria-label')).toBe('story.moves.link.aria.needs-box');
        expect(gap.getAttribute('aria-disabled')).toBe('true');

        gap.click();
        view.fixture.detectChanges();
        expect(emitted).toEqual([]);
        expect(view.addMessage).toHaveBeenCalledWith('story.moves.link.no-box', {
            item: 'Link Box',
        });
    });

    it('still opens the page with an empty bag, and breaks a chain for free', () => {
        const view = render(['Ember', 'Scratch'], [true], 0);
        expect(view.hasRow('story.moves.link.open')).toBe(true);
        view.openLinkPage();
        const [gap] = view.gapRows();
        expect(gap.textContent).toContain('story.moves.link.linked');
        expect(gap.getAttribute('aria-disabled')).not.toBe('true');

        gap.click();
        view.fixture.detectChanges();
        expect(emitted).toEqual([{ index: 0 }]);
        expect(view.addMessage).not.toHaveBeenCalled();
    });

    it('refuses a gap over the chain cap for its own reason, box or no box', () => {
        // Three already chained: the fourth link is the cap's refusal, and it
        // must not be reported as a missing item.
        const view = render(['Ember', 'Scratch', 'Growl', 'Smokescreen'], [true, true, false], 5);
        view.openLinkPage();
        const last = view.gapRows()[2];
        expect(last.getAttribute('aria-disabled')).toBe('true');
        last.click();
        view.fixture.detectChanges();
        expect(emitted).toEqual([]);
        expect(view.addMessage).toHaveBeenCalledWith('story.moves.link.too-long', {
            max: BALANCE.maxLinkedMoves,
        });
    });

    it('prices the page in its info line, and drops the price when the flag is off', () => {
        const withBox = render(['Ember', 'Scratch'], [false], 2);
        withBox.openLinkPage();
        expect(withBox.info()).toContain('story.moves.link.cost');

        const flags = BALANCE as unknown as { linkBoxRequiredInDungeon: boolean };
        const original = flags.linkBoxRequiredInDungeon;
        flags.linkBoxRequiredInDungeon = false;
        try {
            const free = render(['Ember', 'Scratch'], [false], 0);
            free.openLinkPage();
            expect(free.info()).not.toContain('story.moves.link.cost');
            const [gap] = free.gapRows();
            expect(gap.textContent).toContain('story.moves.link.unlinked');
            expect(gap.getAttribute('aria-disabled')).not.toBe('true');
        } finally {
            flags.linkBoxRequiredInDungeon = original;
        }
    });
});
