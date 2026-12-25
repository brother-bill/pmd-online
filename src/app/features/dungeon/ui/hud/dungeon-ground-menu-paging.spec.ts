import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import type { LibAnalogState } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { EntityAction } from '../../lib/turn-system';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { DialogPageInputService } from '../../../../core/services/input/dialog-page-input.service';
import type { PageDirection } from '../../../../core/services/input/dialog-page-input.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { enNode } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { setVirtualPadEnabled, setVirtualStick } from '../../../../shared/lib/input/virtual-pad';

/**
 * Paging the dungeon bag, and Right never confirming (owner playtest
 * 2026-10-07):
 *
 * 1. The bag showed PgUp / PgDn but nothing turned its page — not those
 *    keys, not the arrows, not the d-pad or the sticks. The list only reads
 *    page keys while DOM focus is inside it, and this menu draws its own
 *    cursor and never puts focus there.
 * 2. d-pad Right selected the highlighted item and Right again used it:
 *    Right was a second Enter (and Left a second Backspace) on every page.
 *
 * Driven the way a player drives it: keydowns on the document, pad actions
 * through the LibGamepadService stream, the left stick through its analog
 * stream, and the triggers through `DialogPageInputService` — the one source
 * of pad page turns every paged list shares. The store and the action
 * service are the REAL ones, so "nothing was used" is the action stream
 * staying silent and "nothing was queued" is the buffered slot staying
 * empty.
 *
 * jsdom has no layout, so the bag's `pageSize="auto"` keeps its declared
 * fallback (`BALANCE.cursorListWindow`, 6): eight distinct items are two
 * pages, six and two.
 */

function lookup(key: string): string {
    const node = enNode(key);
    return typeof node === 'string' ? node : key;
}

/** Eight stacks, one row each: page 1 is the first six, page 2 the last two. */
const ITEMS = [
    'big_apple',
    'oran_berry',
    'sitrus_berry',
    'pecha_berry',
    'sleep_seed',
    'stun_seed',
    'heal_seed',
    'blast_seed',
];
const NAMES = [
    'Big Apple',
    'Oran Berry',
    'Sitrus Berry',
    'Pecha Berry',
    'Sleep Seed',
    'Stun Seed',
    'Heal Seed',
    'Blast Seed',
];

const STILL: LibAnalogState = {
    leftStick: { x: 0, y: 0 },
    rightStick: { x: 0, y: 0 },
    triggers: { left: 0, right: 0 },
};

function render(items: readonly string[] = ITEMS) {
    const pad = new Subject<{ type: string; action: string }>();
    const analog = new Subject<LibAnalogState>();
    const triggers = new Subject<PageDirection>();
    let dialogOpen = false;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => dialogOpen, handledPadPress: () => false, inputPane: () => null } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: DialogPageInputService, useValue: { turns: () => triggers } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        lookup(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
                            String(params?.[name] ?? `{{${name}}}`),
                        ),
                },
            },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad, analog }) },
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
    for (const id of items) expect(store.addToInventory(id, 1), id).toBe(true);

    // Every action the menu sends into the turn loop, and the buffered slot
    // a pick waits in when no prompt is open (#1574).
    const actions = TestBed.inject(DungeonActionService);
    const submitted: EntityAction[] = [];
    actions.actions$.subscribe(action => submitted.push(action));

    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    const settle = () => {
        fixture.detectChanges();
        TestBed.tick();
        fixture.detectChanges();
    };
    function key(name: string) {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
        document.dispatchEvent(event);
        settle();
        return event;
    }
    function press(action: string) {
        pad.next({ type: 'down', action });
        settle();
    }
    function stick(x: number, y: number) {
        analog.next({ ...STILL, leftStick: { x, y } });
        settle();
    }
    function pull(direction: PageDirection) {
        triggers.next(direction);
        settle();
    }
    /** The bag rows on screen, in order, by item name. */
    const rows = () =>
        [...host().querySelectorAll<HTMLElement>('.menu-scroll .item-entry')].map(row =>
            (row.getAttribute('aria-label') ?? '').split(',')[0],
        );
    /** The row the cursor is on, by name. */
    const cursor = () =>
        (host().querySelector('.menu-scroll .item-entry.selected')?.getAttribute('aria-label') ?? '')
            .split(',')[0];
    const title = () => host().querySelector('.menu-title')?.textContent?.trim() ?? '';
    const counter = () => host().querySelector('app-pmd-cursor-rail .counter')?.textContent?.trim();
    const cues = () =>
        [...host().querySelectorAll('app-pmd-cursor-rail .cue')].map(cue => cue.textContent?.trim());
    function openBag() {
        key('Escape');
        key('ArrowDown'); // Moves → Items
        key('Enter');
        expect(title()).toMatch(/^Items/);
    }
    return {
        fixture, store, actions, submitted, key, press, stick, pull, rows, cursor, title,
        counter, cues, openBag,
        open: () => store.groundMenuOpen(),
        coverWithDialog: () => {
            dialogOpen = true;
            // A real dialog takes focus as it opens (CDK autoFocus), so the
            // bag row that held it is no longer the page owner.
            (document.activeElement as HTMLElement | null)?.blur();
        },
    };
}

/** Walk the cursor down `n` rows with the keyboard. */
function down(view: ReturnType<typeof render>, n: number) {
    for (let i = 0; i < n; i++) view.key('ArrowDown');
}

describe('ground menu — the bag turns its pages', () => {
    it('is two pages in this harness (six rows, then two)', () => {
        expect(BALANCE.cursorListWindow).toBe(6);
        const view = render();
        view.openBag();
        expect(view.rows()).toEqual(NAMES.slice(0, 6));
        expect(view.counter()).toBe('Page 1 / 2');
    });

    it('ArrowRight / ArrowLeft turn the page and keep the cursor on its row', () => {
        const view = render();
        view.openBag();
        down(view, 1);
        expect(view.cursor()).toBe('Oran Berry');

        view.key('ArrowRight');
        expect(view.rows()).toEqual(NAMES.slice(6));
        expect(view.cursor()).toBe('Blast Seed'); // row 2 of page 2
        expect(view.counter()).toBe('Page 2 / 2');

        view.key('ArrowLeft');
        expect(view.rows()).toEqual(NAMES.slice(0, 6));
        expect(view.cursor()).toBe('Oran Berry'); // row 2 again
    });

    it('clamps to the last row when the short last page has no such row', () => {
        const view = render();
        view.openBag();
        down(view, 4);
        expect(view.cursor()).toBe('Sleep Seed'); // row 5
        view.key('ArrowRight');
        expect(view.cursor()).toBe('Blast Seed'); // page 2 has two rows
    });

    it('stops at the ends: no wrap, and nothing else happens either', () => {
        const view = render();
        view.openBag();
        view.key('ArrowLeft');
        expect(view.counter()).toBe('Page 1 / 2');
        expect(view.cursor()).toBe('Big Apple');
        view.key('ArrowRight');
        view.key('ArrowRight');
        expect(view.counter()).toBe('Page 2 / 2');
        expect(view.title()).toMatch(/^Items/);
        expect(view.submitted).toEqual([]);
    });

    it('PageDown / PageUp turn the page the same way', () => {
        const view = render();
        view.openBag();
        down(view, 1);
        const event = view.key('PageDown');
        expect(event.defaultPrevented).toBe(true);
        expect(view.cursor()).toBe('Blast Seed');
        view.key('PageUp');
        expect(view.cursor()).toBe('Oran Berry');
    });

    it('the mouse wheel turns the page, one per gesture, and uses nothing (Discord QoL request 2026-12-18)', () => {
        let now = 1000;
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
        try {
            const view = render();
            view.openBag();
            down(view, 1);
            const list = (view.fixture.nativeElement as HTMLElement).querySelector('.menu-scroll')!;
            const wheel = (deltaY: number) => {
                const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
                list.dispatchEvent(event);
                view.fixture.detectChanges();
                TestBed.tick();
                view.fixture.detectChanges();
                return event;
            };
            expect(wheel(40).defaultPrevented).toBe(true);
            expect(view.counter()).toBe('Page 2 / 2');
            expect(view.cursor()).toBe('Blast Seed'); // the bag keeps the cursor's row
            now += 16;
            wheel(-40); // the same gesture
            expect(view.counter()).toBe('Page 2 / 2');
            now += BALANCE.listWheelGapMs;
            wheel(-40);
            expect(view.counter()).toBe('Page 1 / 2');
            expect(view.cursor()).toBe('Oran Berry');
            expect(view.title()).toMatch(/^Items/);
            expect(view.submitted).toEqual([]);
        } finally {
            clock.mockRestore();
        }
    });

    it('d-pad Left / Right turn the page', () => {
        const view = render();
        view.openBag();
        view.press('dungeonGroundMenuRight');
        expect(view.counter()).toBe('Page 2 / 2');
        expect(view.cursor()).toBe('Heal Seed');
        view.press('dungeonGroundMenuLeft');
        expect(view.counter()).toBe('Page 1 / 2');
        expect(view.cursor()).toBe('Big Apple');
    });

    it('the triggers (LT / RT) turn the page', () => {
        const view = render();
        view.openBag();
        down(view, 1);
        view.pull(1);
        expect(view.cursor()).toBe('Blast Seed');
        view.pull(-1);
        expect(view.cursor()).toBe('Oran Berry');
    });

    it('the left stick steps once per deflection: sideways pages, up/down walks', () => {
        const view = render();
        view.openBag();
        view.stick(0, 0.9);
        expect(view.cursor()).toBe('Oran Berry');
        // Held: the stream reports drift, not a new push.
        view.stick(0.05, 0.95);
        expect(view.cursor()).toBe('Oran Berry');
        view.stick(0, 0);
        view.stick(0.9, 0.1);
        expect(view.counter()).toBe('Page 2 / 2');
        expect(view.cursor()).toBe('Blast Seed');
        view.stick(0, 0);
        view.stick(-0.9, 0);
        expect(view.cursor()).toBe('Oran Berry');
        // Under the threshold is no step at all.
        view.stick(0, 0);
        view.stick(BALANCE.groundMenuStickThreshold - 0.1, 0);
        expect(view.counter()).toBe('Page 1 / 2');
    });

    it('the on-screen stick steps through the d-pad only, never a second time by its analog (#5850)', () => {
        // The touch deck writes the virtual pad, then the analog stream,
        // then taps the d-pad once: one flick, one row.
        const view = render();
        view.openBag();
        setVirtualPadEnabled(true);
        try {
            setVirtualStick(0, 0.9);
            view.stick(0, 0.9);
            expect(view.cursor()).toBe('Big Apple');
            view.press('dungeonGroundMenuDown');
            expect(view.cursor()).toBe('Oran Berry');
            setVirtualStick(0, 0);
            view.stick(0, 0);
        } finally {
            setVirtualPadEnabled(false);
        }
        // A real pad's stick still steps.
        view.stick(0, 0.9);
        expect(view.cursor()).toBe('Sitrus Berry');
    });

    it('a stick already held when the menu opens is not a first step', () => {
        const view = render();
        view.stick(0, 1); // walking down the corridor
        view.openBag(); // Tab, ArrowDown, Enter: the cursor is on Big Apple
        view.stick(0, 1);
        expect(view.cursor()).toBe('Big Apple');
    });

    it('announces the page politely when it changes, and only then', () => {
        const view = render();
        const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue();
        view.openBag();
        view.key('ArrowDown');
        expect(announce).not.toHaveBeenCalled();
        view.key('ArrowRight');
        expect(announce).toHaveBeenCalledTimes(1);
        expect(announce).toHaveBeenCalledWith('Page 2 of 2', 'polite');
    });

    it('a page turn never submits, never queues, and never closes the menu (#1574)', () => {
        const view = render();
        view.openBag();
        view.key('ArrowRight');
        view.key('PageUp');
        view.press('dungeonGroundMenuRight');
        view.pull(-1);
        view.stick(1, 0);
        expect(view.submitted).toEqual([]);
        expect(view.actions.buffered()).toBeNull();
        expect(view.open()).toBe(true);
        expect(view.title()).toMatch(/^Items/);
    });

    it('with the menu shut, none of the page inputs does anything', () => {
        const view = render();
        for (const name of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp']) {
            const event = view.key(name);
            // The walker's arrows are Phaser's: the menu leaves them alone.
            expect(event.defaultPrevented, name).toBe(false);
        }
        view.press('dungeonGroundMenuRight');
        view.pull(1);
        view.stick(1, 0);
        expect(view.open()).toBe(false);
        expect(view.submitted).toEqual([]);
    });

    it('stands down under a dialog', () => {
        const view = render();
        view.openBag();
        view.coverWithDialog();
        view.press('dungeonGroundMenuRight');
        view.pull(1);
        view.stick(1, 0);
        expect(view.counter()).toBe('Page 1 / 2');
    });
});

describe('ground menu — the page hints are the keys that page', () => {
    it('shows PgUp / PgDn after a key press, and those keys page', () => {
        const view = render();
        TestBed.inject(InputDeviceService).use('keyboard');
        view.openBag();
        expect(view.cues()).toEqual(['PgUp', 'PgDn']);
        view.key('PageDown');
        expect(view.counter()).toBe('Page 2 / 2');
    });

    it('shows LT / RT once the pad is in hand, and the triggers page', () => {
        const view = render();
        view.openBag();
        TestBed.inject(InputDeviceService).use('gamepad');
        view.fixture.detectChanges();
        expect(view.cues()).toEqual(['LT', 'RT']);
        view.pull(1);
        expect(view.counter()).toBe('Page 2 / 2');
    });

    it('follows a remap: the cue and the key that pages are one binding', () => {
        const view = render();
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.DIALOG_PAGE_NEXT, {
            keys: ['n'],
        });
        TestBed.inject(InputDeviceService).use('keyboard');
        view.openBag();
        expect(view.cues()).toEqual(['PgUp', 'N']);
        view.key('PageDown');
        expect(view.counter()).toBe('Page 1 / 2');
        view.key('n');
        expect(view.counter()).toBe('Page 2 / 2');
    });

    it('shows no cue on a bag that fits one page', () => {
        const view = render(ITEMS.slice(0, 3));
        view.openBag();
        expect(view.cues()).toEqual([]);
    });
});

describe('ground menu — Right never confirms, Left never backs out', () => {
    it('Right on a one-page bag selects nothing and uses nothing', () => {
        const view = render(ITEMS.slice(0, 3));
        view.openBag();
        view.key('ArrowRight');
        view.press('dungeonGroundMenuRight');
        view.stick(1, 0);
        view.key('ArrowRight');
        // Still the bag, no Use / Give / Throw submenu, no turn spent.
        expect(view.title()).toMatch(/^Items/);
        expect(view.cursor()).toBe('Big Apple');
        expect(view.submitted).toEqual([]);
        // Left does not back out of it either.
        view.key('ArrowLeft');
        view.press('dungeonGroundMenuLeft');
        expect(view.title()).toMatch(/^Items/);
    });

    it('Right in the item action list does not use the item', () => {
        const view = render(ITEMS.slice(0, 3));
        view.openBag();
        view.key('Enter');
        expect(view.title()).toBe('Big Apple');
        view.key('ArrowRight');
        view.press('dungeonGroundMenuRight');
        view.stick(1, 0);
        expect(view.submitted).toEqual([]);
        expect(view.title()).toBe('Big Apple');
        // The confirm that IS bound still works.
        view.press('dungeonGroundMenuConfirm');
        expect(view.submitted).toEqual([{ type: 'useItem', itemKey: 'big_apple' }]);
    });

    it('Right in Throw does not throw', () => {
        const view = render(ITEMS.slice(0, 3));
        view.key('Escape');
        // The Throw page has no main-page row since 2026-11-03 (throw-only
        // ammunition opens it); open it the way that path does.
        (view.fixture.componentInstance as unknown as { openThrow(): void }).openThrow();
        view.fixture.detectChanges();
        expect(view.title()).toMatch(/^Throw/);
        view.key('ArrowRight');
        view.press('dungeonGroundMenuRight');
        expect(view.submitted).toEqual([]);
    });

    it('Right on the main page does not open a row, and on Moves does not attack', () => {
        const view = render();
        view.key('Escape');
        down(view, 2); // Team
        view.key('ArrowRight');
        view.press('dungeonGroundMenuRight');
        expect(view.submitted).toEqual([]);
        expect(view.title()).toMatch(/^Actions\b/);

        view.key('Escape');
        view.key('Escape'); // cursor on Moves
        view.key('ArrowRight');
        expect(view.title()).toMatch(/^Actions\b/);
        view.key('Enter');
        view.key('ArrowRight'); // cursor on Scratch
        view.press('dungeonGroundMenuRight');
        expect(view.submitted).toEqual([]);
        expect(view.title()).toBe('Moves');
    });

    it('Escape, Backspace and pad B each back out ONE level', () => {
        const view = render(ITEMS.slice(0, 3));
        view.openBag();
        view.key('Enter');
        expect(view.title()).toBe('Big Apple');
        view.key('Escape');
        expect(view.title()).toMatch(/^Items/);
        view.key('Enter');
        view.key('Backspace');
        expect(view.title()).toMatch(/^Items/);
        view.key('Enter');
        view.press('dungeonGroundMenuBack');
        expect(view.title()).toMatch(/^Items/);
        view.key('Escape');
        expect(view.title()).toMatch(/^Actions\b/);
        view.key('Escape');
        expect(view.open()).toBe(false);
        expect(view.submitted).toEqual([]);
    });
});
