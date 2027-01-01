import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal, type Provider } from '@angular/core';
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
import { switchablePack } from '../../../../../testing/switchable-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { HudAnnouncerService } from './hud-announcer.service';

/**
 * The Link Moves page (doc 30 §1.6), reworked 2026-12-10 after Discord
 * feedback ("you can only link neighboring moves, so if u got a move u wanna
 * link on slot 1 and 4 youre cooked?").
 *
 * The page is one row per MOVE now. A move linked to the one under it
 * breaks that link (free); any other move opens a second page, "Link X
 * with…", where ANY other move can be picked, and a partner that is not a
 * neighbor is moved under the first one by the engine (`joinMoves`). Each
 * row says what choosing it does, in words, before anything moves.
 *
 * What a link COSTS is pinned here too (owner, 2026-09-22): a refused row
 * keeps `aria-disabled` and a reason in WORDS — never dimming alone (WCAG
 * 1.4.1) — and breaking a chain is never refused. The engine owns the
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

const FOUR = ['Ember', 'Scratch', 'Growl', 'Smokescreen'];

function render(moves: string[], links: boolean[], linkBoxes: number, extra: Provider[] = [], movesLabel = 'dungeon.hud.menu.moves') {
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
                strikeFloor: signal({ weather: null, conditions: [] }),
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
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            // Keys come back as themselves, so an assertion names the key the
            // UI asked for rather than a sentence en.json could reword.
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
            ...extra,
        ],
    });
    const announce = vi.spyOn(TestBed.inject(HudAnnouncerService), 'announce');
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    const settle = () => {
        fixture.detectChanges();
        TestBed.tick();
        fixture.detectChanges();
    };
    function click(label: string) {
        const button = [...host().querySelectorAll('button')].find(b =>
            b.textContent?.trim().startsWith(label),
        );
        expect(button, label).toBeDefined();
        button!.click();
        settle();
    }
    function key(name: string) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
        settle();
    }
    function press(action: string) {
        pad.next({ type: 'down', action });
        settle();
    }
    const rows = () => [...host().querySelectorAll<HTMLElement>('.lib-game-menu-item')];
    // Tab opens the ground menu; Moves, then the Link moves row.
    key('Escape');
    click(movesLabel);
    return {
        fixture,
        addMessage,
        announce,
        click,
        key,
        press,
        openLinkPage: () => click('story.moves.link.open'),
        rows,
        /** Each row's label, without its bracket or fact: a move row's name (doc 85 §3), or the plain label. */
        names: () => rows().map(row => {
            const moveName = row.querySelector('app-move-row .name');
            if (moveName) return moveName.textContent?.trim();
            const name = row.querySelector('.item-name')?.cloneNode(true) as HTMLElement | undefined;
            name?.querySelector('.link-mark')?.remove();
            return name?.textContent?.trim();
        }),
        marks: () => rows().map(row => row.querySelector('.link-mark')?.textContent?.trim() ?? ''),
        /** The row the cursor is on: the one the list marks active. */
        cursor: () => rows().findIndex(row => row.classList.contains('active')),
        title: () => host().querySelector('.menu-title')?.textContent?.trim() ?? '',
        info: () => host().querySelector('.menu-info')?.textContent?.trim() ?? '',
        settle,
    };
}

describe('the Link Moves page lists the MOVES, any two of which can link', () => {
    let emitted: { event: string; payload: unknown }[];

    beforeEach(() => {
        emitted = [];
        vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, payload: unknown) => {
            if (event === AppEvents.TOGGLE_MOVE_LINK || event === AppEvents.LINK_MOVES) {
                emitted.push({ event, payload });
            }
            return true;
        }) as never);
    });

    afterEach(() => vi.restoreAllMocks());

    it('is one row per move, with the chain bracket and what choosing each does', () => {
        const view = render(FOUR, [true, false, false], 1);
        view.openLinkPage();
        expect(view.title()).toBe('story.moves.link.title');
        expect(view.names()).toEqual(FOUR);
        expect(view.marks()).toEqual(['┌', '└', '', '']);
        const [ember, scratch, growl] = view.rows();
        // What choosing each does is the move row's state word.
        expect(ember.querySelector('app-move-row .state')?.textContent?.trim()).toBe('story.moves.link.linked');
        // The move in words (doc 85 §3), then what choosing it does; the
        // break sentence names both moves, so the chain is not said twice.
        expect(ember.getAttribute('aria-label')).toBe(
            'Ember, Fire, story.moveDetails.category.Special, dungeon.hud.moves.row.power_aria, ' +
                'dungeon.hud.move.pp_aria, story.moves.link.aria.break',
        );
        expect(scratch.querySelector('app-move-row .state')?.textContent?.trim()).toBe('story.moves.link.pick');
        // The bracket in words, after what the row does: Scratch is the chain's foot.
        expect(scratch.getAttribute('aria-label')).toMatch(
            /, story\.moves\.link\.aria\.pick, dungeon\.hud\.moves\.row\.linked_previous$/,
        );
        expect(growl.getAttribute('aria-label')).toMatch(/, story\.moves\.link\.aria\.pick$/);
        expect(view.info()).toContain('story.moves.link.info-break');
    });

    it('links slot 1 with slot 4: pick Ember, then Smokescreen, which moves to slot 2', () => {
        const view = render(FOUR, [false, false, false], 1);
        view.openLinkPage();
        view.click('Ember');
        expect(view.title()).toBe('story.moves.link.partner.title');
        // Every move is offered, and each says what picking it does.
        expect(view.names()).toEqual(FOUR);
        const facts = view.rows().map(row => row.querySelector('.item-count')?.textContent?.trim());
        expect(facts).toEqual([
            'story.moves.link.partner.picked',
            'story.moves.link.partner.next',
            'story.moves.link.partner.to-slot',
            'story.moves.link.partner.to-slot',
        ]);
        const smokescreen = view.rows()[3];
        expect(smokescreen.getAttribute('aria-label')).toBe('story.moves.link.partner.aria.move');
        expect(smokescreen.getAttribute('aria-disabled')).not.toBe('true');

        smokescreen.click();
        view.fixture.detectChanges();
        expect(emitted).toEqual([{ event: AppEvents.LINK_MOVES, payload: { first: 0, second: 3 } }]);
        // It says what it did, and is back on the Link Moves page.
        expect(view.announce).toHaveBeenCalledWith('story.moves.link.done-moved');
        expect(view.title()).toBe('story.moves.link.title');
    });

    it('says where a far partner goes before anything moves', () => {
        const view = render(FOUR, [false, false, false], 2);
        view.openLinkPage();
        view.click('Ember');
        view.key('ArrowDown');
        view.key('ArrowDown');
        expect(view.cursor()).toBe(3);
        expect(view.info()).toBe('story.moves.link.partner.info-move story.moves.link.cost');
    });

    it('breaks a chain for free, from the move linked into the next, with an empty bag', () => {
        const view = render(FOUR, [false, true, false], 0);
        view.openLinkPage();
        const scratch = view.rows()[1];
        expect(scratch.getAttribute('aria-disabled')).not.toBe('true');
        scratch.click();
        view.fixture.detectChanges();
        expect(emitted).toEqual([{ event: AppEvents.TOGGLE_MOVE_LINK, payload: { index: 1 } }]);
        expect(view.addMessage).not.toHaveBeenCalled();
    });

    it('refuses to start a link with an empty bag, in words and in the log', () => {
        const view = render(FOUR, [false, false, false], 0);
        view.openLinkPage();
        const [ember] = view.rows();
        // The reason is TEXT in the state column and in the aria-label (which
        // replaces the row's content for a screen reader), never the dimming.
        expect(ember.querySelector('app-move-row .state')?.textContent?.trim()).toBe('story.moves.link.needs-box');
        expect(ember.getAttribute('aria-label')).toMatch(/^Ember, .*, story\.moves\.link\.aria\.pick-needs-box$/);
        expect(ember.getAttribute('aria-disabled')).toBe('true');

        ember.click();
        view.fixture.detectChanges();
        expect(emitted).toEqual([]);
        expect(view.title()).toBe('story.moves.link.title');
        expect(view.addMessage).toHaveBeenCalledWith('story.moves.link.no-box', {
            item: { key: `item_names.id.${LINK_BOX_ITEM_ID}` },
        });
    });

    it('names the Link Box in the language on screen, through a switch with the page open', () => {
        const pack = switchablePack('es');
        const view = render(FOUR, [false, false, false], 0, pack.providers, pack.instant('dungeon.hud.menu.moves'));
        view.click(pack.instant('story.moves.link.open'));
        const state = () => view.rows()[0].querySelector('app-move-row .state')?.textContent?.trim();
        expect(state()).toBe('Necesita una Caja Enlace');
        expect(view.rows()[0].getAttribute('aria-label')).toContain('necesita una Caja Enlace');

        pack.language.set('en');
        view.settle();
        expect(state()).toBe('Needs a Link Box');
        expect(view.rows()[0].getAttribute('aria-label')).toContain('Link Box');
    });

    it('links all FOUR moves: the cap is the whole moveset', () => {
        expect(BALANCE.maxLinkedMoves).toBe(4);
        // Three already chained: Growl, the foot, can still take Smokescreen.
        const view = render(FOUR, [true, true, false], 1);
        view.openLinkPage();
        const growl = view.rows()[2];
        expect(growl.getAttribute('aria-disabled')).not.toBe('true');
        growl.click();
        view.fixture.detectChanges();
        expect(view.cursor()).toBe(3);
        view.rows()[3].click();
        view.fixture.detectChanges();
        expect(emitted).toEqual([{ event: AppEvents.LINK_MOVES, payload: { first: 2, second: 3 } }]);
        expect(view.announce).toHaveBeenCalledWith('story.moves.link.done');
    });

    it('refuses a move whose chain is already full, for the cap and not the bag', () => {
        // Five moves never happen in play; a full four-chain plus one is the
        // one way to reach the cap's refusal on this page.
        const view = render([...FOUR, 'Tackle'], [true, true, true, false], 5);
        view.openLinkPage();
        const tackle = view.rows()[4];
        expect(tackle.querySelector('app-move-row .state')?.textContent?.trim()).toBe('story.moves.link.full');
        // The full sentence says the chain; the bracket is not said again.
        expect(tackle.getAttribute('aria-label')).toMatch(/^Tackle, .*, story\.moves\.link\.aria\.full$/);
        expect(tackle.getAttribute('aria-disabled')).toBe('true');
        tackle.click();
        view.fixture.detectChanges();
        expect(emitted).toEqual([]);
        expect(view.addMessage).toHaveBeenCalledWith('story.moves.link.too-long', {
            max: BALANCE.maxLinkedMoves,
        });
    });

    it('refuses a partner already in the chain, and backs out on the picked move', () => {
        const view = render(FOUR, [true, false, false], 1);
        view.openLinkPage();
        // Scratch is the chain's foot (its row starts with the bracket).
        view.rows()[1].click();
        view.fixture.detectChanges();
        const [ember, scratch] = view.rows();
        expect(ember.textContent).toContain('story.moves.link.partner.in-chain');
        expect(ember.getAttribute('aria-disabled')).toBe('true');
        ember.click();
        view.fixture.detectChanges();
        expect(view.addMessage).toHaveBeenCalledWith('story.moves.link.same-chain', {
            first: 'Scratch',
            second: 'Ember',
        });
        // The picked move itself is the way back, as Back is.
        expect(scratch.textContent).toContain('story.moves.link.partner.picked');
        scratch.click();
        view.fixture.detectChanges();
        expect(view.title()).toBe('story.moves.link.title');
        expect(emitted).toEqual([]);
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
            const [ember] = free.rows();
            expect(ember.textContent).toContain('story.moves.link.pick');
            expect(ember.getAttribute('aria-disabled')).not.toBe('true');
        } finally {
            flags.linkBoxRequiredInDungeon = original;
        }
    });
});

/**
 * The page walked, not clicked: the keyboard's arrows and Enter, and the
 * pad's d-pad and A, with the cursor visible as the list's active row the
 * whole way (the global ring is drawn on it: it holds DOM focus).
 */
describe('the Link Moves page walks by keyboard and by pad', () => {
    let emitted: unknown[];

    beforeEach(() => {
        emitted = [];
        vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, payload: unknown) => {
            if (event === AppEvents.LINK_MOVES || event === AppEvents.TOGGLE_MOVE_LINK) emitted.push(payload);
            return true;
        }) as never);
    });

    afterEach(() => vi.restoreAllMocks());

    it('keyboard: Enter on Ember, down to Growl, Enter links them; Escape backs out', () => {
        const view = render(FOUR, [false, false, false], 3);
        view.openLinkPage();
        expect(view.cursor()).toBe(0);
        view.key('Enter');
        expect(view.title()).toBe('story.moves.link.partner.title');
        // The cursor starts on the move right under Ember: Enter twice is
        // "link with the next one".
        expect(view.cursor()).toBe(1);
        view.key('ArrowDown');
        expect(view.cursor()).toBe(2);
        view.key('Enter');
        expect(emitted).toEqual([{ first: 0, second: 2 }]);
        expect(view.title()).toBe('story.moves.link.title');
        // Back on the list, the cursor on where Growl now sits (slot 2).
        expect(view.cursor()).toBe(1);

        view.key('Enter');
        expect(view.title()).toBe('story.moves.link.partner.title');
        view.key('Escape');
        expect(view.title()).toBe('story.moves.link.title');
        expect(emitted).toHaveLength(1);
    });

    it('pad: A, d-pad, A links; B backs out of the partner page', () => {
        const view = render(FOUR, [false, false, false], 3);
        view.openLinkPage();
        view.press('dungeonGroundMenuDown');
        expect(view.cursor()).toBe(1);
        view.press('dungeonGroundMenuConfirm');
        expect(view.title()).toBe('story.moves.link.partner.title');
        expect(view.cursor()).toBe(2);
        view.press('dungeonGroundMenuDown');
        view.press('dungeonGroundMenuConfirm');
        expect(emitted).toEqual([{ first: 1, second: 3 }]);

        view.press('dungeonGroundMenuConfirm');
        expect(view.title()).toBe('story.moves.link.partner.title');
        view.press('dungeonGroundMenuBack');
        expect(view.title()).toBe('story.moves.link.title');
    });
});
