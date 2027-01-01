import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { DungeonMoveCardsComponent, MOVE_CARD_PIPS, MOVE_CARD_RANGE_KEYS, ppPips } from './dungeon-move-cards.component';
import { castMoveSlot, moveCastRefusal } from './move-cast';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { MoveSlotSnapshot } from '../../lib/turn-system';
import type { FloorConditionType } from '../../lib/turn-system/floor-condition-type';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { contrastRatio, TYPE_COLOURS, typeTint } from '../../../../shared/config/type-colours.config';
import { DHUD_PANEL_BG, PMD_GOLD, PMD_INFO } from '../../../../shared/config/ui-colours.config';
import { MOVE_RANK_POINTS_CAP } from '../../../../shared/lib/pokemon-data';

/**
 * The bottom bar's move cards (doc 69 §3 [H], ticket H3): four cards in one
 * roving toolbar, each a real button named with everything it prints (key,
 * move, type, range, power, PP, and its state), cast by click, tap or key
 * through the same guard as the move wheel.
 */

/** Let the friendly-fire prompt's promise settle. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

interface Gates {
    active?: boolean;
    groundMenu?: boolean;
    wheel?: boolean;
    cutscene?: boolean;
    dialog?: boolean;
    answer?: boolean;
    /** The floor's sky. */
    weather?: string;
    /** The floor's conditions, and the leader's types (a Grass walker by default). */
    floor?: FloorConditionType[];
    types?: string[];
}

function render(slots: MoveSlotSnapshot[], gates: Gates = {}) {
    TestBed.resetTestingModule();
    const submitAction = vi.fn();
    const buffered = signal<unknown>(null);
    const requestMoveWheel = vi.fn();
    // The friendly-fire prompt (`FriendlyFireDialogComponent`), answered at once.
    const confirm = vi.fn(() => ({ closed: of({ go: gates.answer ?? false, snooze: false }) }));
    const play = vi.fn();
    const player = signal<Record<string, unknown>>({ id: 'player', moveSlots: slots, stats: { types: gates.types ?? ['Grass'] } });
    TestBed.configureTestingModule({
        imports: [DungeonMoveCardsComponent],
        providers: [
            {
                provide: DungeonTurnStore,
                useValue: {
                    playerEntity: player,
                    requestMoveWheel,
                    strikeFloor: signal({ weather: gates.weather ?? null, conditions: gates.floor ?? [] }),
                    dungeonActive: () => gates.active ?? true,
                    groundMenuOpen: () => gates.groundMenu ?? false,
                    moveWheelOpen: () => gates.wheel ?? false,
                    cutsceneActive: () => gates.cutscene ?? false,
                },
            },
            { provide: DungeonActionService, useValue: { submitAction, buffered } },
            // The blips go through the one UI-sound guard, which never throws.
            { provide: UiSfxService, useValue: { play } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => gates.dialog ?? false, open: confirm } },
            // The friendly-fire guard keys its once-a-run answer on this.
            { provide: DungeonRunService, useValue: { runInstanceId: () => 'run-1' } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, string | number>) => logText(key, params),
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(DungeonMoveCardsComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const card = (slot: number) => host.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!;
    return { fixture, host, card, player, buffered, requestMoveWheel, submitAction, confirm, play, cmp: fixture.componentInstance };
}

const TACKLE: MoveSlotSnapshot = { name: 'Tackle', currentPp: 12, maxPp: 35 };

describe('the move cards’ shared cast guard (move-cast.ts)', () => {
    it('refuses an empty slot, then a sealed one, then one out of PP', () => {
        expect(moveCastRefusal(null)).toBe('empty');
        expect(moveCastRefusal({ ...TACKLE, sealed: true, currentPp: 0 })).toBe('sealed');
        expect(moveCastRefusal({ ...TACKLE, currentPp: 0 })).toBe('no-pp');
        expect(moveCastRefusal(TACKLE)).toBeNull();
    });

    it('casts through submitAction, and never submits a refused slot', () => {
        const submitAction = vi.fn();
        const friendlyFire = { shouldAsk: () => false, confirm: vi.fn() };
        expect(castMoveSlot(TACKLE, { friendlyFire, actions: { submitAction } })).toBe('cast');
        expect(submitAction).toHaveBeenCalledWith({ type: 'attack', moveName: 'Tackle' });
        submitAction.mockClear();
        expect(castMoveSlot({ ...TACKLE, sealed: true }, { friendlyFire, actions: { submitAction } })).toBe('refused');
        expect(castMoveSlot(undefined, { friendlyFire, actions: { submitAction } })).toBe('refused');
        expect(submitAction).not.toHaveBeenCalled();
        expect(friendlyFire.confirm).not.toHaveBeenCalled();
    });

    it('casts a blast at once when the guard would not ask (said yes this run, or the warning off)', () => {
        const submitAction = vi.fn();
        const friendlyFire = { shouldAsk: vi.fn(() => false), confirm: vi.fn() };
        const surf: MoveSlotSnapshot = { name: 'Surf', currentPp: 10, maxPp: 15, alliesInBlast: 2 };
        expect(castMoveSlot(surf, { friendlyFire, actions: { submitAction } })).toBe('cast');
        expect(friendlyFire.shouldAsk).toHaveBeenCalledWith(2);
        expect(friendlyFire.confirm).not.toHaveBeenCalled();
        expect(submitAction).toHaveBeenCalledWith({ type: 'attack', moveName: 'Surf' });
    });
});

describe('the move cards say everything they show (doc 69 §6.1)', () => {
    it('is ONE roving toolbar named Moves, four cells, one tab stop', () => {
        const view = render([TACKLE]);
        const toolbars = view.host.querySelectorAll('[role="toolbar"]');
        expect(toolbars).toHaveLength(1);
        expect(toolbars[0].getAttribute('aria-label')).toBe('Moves');
        expect(view.host.querySelectorAll('[data-slot]')).toHaveLength(4);
        const buttons = [...view.host.querySelectorAll<HTMLButtonElement>('button.card')];
        expect(buttons).toHaveLength(1);
        expect(buttons.every(b => b.getAttribute('type') === 'button')).toBe(true);
    });

    it('names a ready card with its key, move, type, range, power and PP, in reading order', () => {
        const view = render([TACKLE]);
        const label = view.card(1).getAttribute('aria-label')!;
        expect(label.startsWith('1, Tackle, ')).toBe(true);
        expect(label).toContain('12 of 35 PP');
        expect(view.card(1).getAttribute('aria-disabled')).toBeNull();
        expect(view.card(1).querySelector('.name')?.textContent?.trim()).toBe('Tackle');
        expect(view.card(1).querySelector('.pp')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('PP 12/35');
    });

    it('prints a line move’s reach in tiles, and says it in the card’s name', () => {
        const view = render([{ name: 'Flamethrower', currentPp: 12, maxPp: 12 }, { name: 'Sleep Powder', currentPp: 13, maxPp: 13 }]);
        expect(view.card(1).querySelector('.words')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Fire · Line 10 tiles');
        expect(view.card(1).getAttribute('aria-label')).toContain(', Fire, Line 10 tiles, ');
        expect(view.card(2).querySelector('.words')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Grass · Around user');
    });

    it('prints the range this floor gives the leader: the dash on Grassy Terrain, the room on Psychic Terrain (doc 83 §3.13)', () => {
        const glide = { name: 'Grassy Glide', currentPp: 20, maxPp: 20 };
        const force = { name: 'Expanding Force', currentPp: 10, maxPp: 10 };
        const words = (view: ReturnType<typeof render>, slot: number) =>
            view.card(slot).querySelector('.words')?.textContent?.replace(/\s+/g, ' ').trim();
        const plain = render([glide]);
        const dash = render([glide], { floor: ['grassyTerrain'] });
        expect(words(dash, 1)).not.toBe(words(plain, 1));
        expect(words(dash, 1)).toBe(`Grass · ${logText(MOVE_CARD_RANGE_KEYS['front-2'])}`);
        expect(dash.card(1).getAttribute('aria-label')).toContain(`, Grass, ${logText(MOVE_CARD_RANGE_KEYS['front-2'])}, `);
        // Off the ground the terrain does nothing.
        expect(words(render([glide], { floor: ['grassyTerrain'], types: ['Flying'] }), 1)).toBe(words(plain, 1));
        expect(words(render([force], { floor: ['psychicTerrain'] }), 1)).toBe(`Psychic · ${logText(MOVE_CARD_RANGE_KEYS.room)}`);
    });

    it('says and colors the type the next strike would have: the sky’s, the terrain’s, the leader’s own', () => {
        const slots = ['Weather Ball', 'Terrain Pulse', 'Revelation Dance'].map(name => ({ name, currentPp: 10, maxPp: 10 }));
        const types = (gates: Gates) => {
            const view = render(slots, gates);
            const words = [1, 2, 3].map(slot => view.card(slot).querySelector('.words')?.textContent?.trim().split(/\s/)[0]);
            expect([1, 2, 3].map(slot => view.card(slot).getAttribute('aria-label')!.split(', ')[2])).toEqual(words);
            return words;
        };
        expect(types({})).toEqual(['Normal', 'Normal', 'Grass']);
        expect(types({ weather: 'rain', floor: ['electricTerrain'] })).toEqual(['Water', 'Electric', 'Grass']);
        expect(types({ weather: 'sunny', types: ['Ghost'] })).toEqual(['Fire', 'Normal', 'Ghost']);
    });

    it('marks a sealed card and a status-locked card refused in words, not only dimmed', () => {
        const view = render([{ ...TACKLE, sealed: true }, { name: 'Ember', currentPp: 10, maxPp: 25, lockedBy: 'taunt' }]);
        for (const slot of [1, 2]) expect(view.card(slot).getAttribute('aria-disabled')).toBe('true');
        expect(view.card(1).getAttribute('aria-label')).toMatch(/, Sealed$/i);
        expect(view.card(1).querySelector('.state')?.textContent?.trim()).toMatch(/sealed/i);
        for (const slot of [1, 2]) expect(view.card(slot).hasAttribute('data-restore')).toBe(false);
    });

    it('keeps a dry card pressable: "No PP" on the card, "press to restore" in its name (#6373)', () => {
        const view = render([TACKLE, { name: 'Ember', currentPp: 0, maxPp: 25 }]);
        const dry = view.card(2);
        expect(dry.tagName).toBe('BUTTON');
        expect(dry.getAttribute('aria-disabled')).toBeNull();
        expect(dry.hasAttribute('disabled')).toBe(false);
        expect(dry.hasAttribute('data-restore')).toBe(true);
        expect(dry.classList).toContain('no-pp');
        expect(dry.querySelector('.state')?.textContent?.trim()).toBe('No PP');
        expect(dry.getAttribute('aria-label')).toMatch(/^2, Ember, .*, 0 of 25 PP, No PP, press to restore$/);
        // A ready card says nothing of the kind.
        expect(view.card(1).getAttribute('aria-label')).not.toMatch(/restore/);
        expect(view.card(1).hasAttribute('data-restore')).toBe(false);
    });

    it('warns of teammates in a room-wide blast, and of a linked move', () => {
        const view = render([
            { name: 'Surf', currentPp: 10, maxPp: 15, hitsAllies: true, alliesInBlast: 2, linkedToNext: true },
        ]);
        const label = view.card(1).getAttribute('aria-label')!;
        expect(label).toContain('Allies in range');
        expect(label).toMatch(/linked/i);
        expect(view.card(1).querySelector('.state.warn')?.textContent?.trim()).toBe('Allies in range');
    });

    it('draws an empty slot as a dashed cell, never a control', () => {
        const view = render([TACKLE]);
        const empty = view.card(4);
        expect(empty.tagName).toBe('DIV');
        expect(empty.classList).toContain('empty');
        expect(empty.querySelector('.key')?.textContent?.trim()).toBe('4');
    });

    it('keys every card’s range word in the pack, and fills PP pips on the PP share', () => {
        for (const key of Object.values(MOVE_CARD_RANGE_KEYS)) expect(logText(key)).not.toBe(key);
        expect(ppPips(35, 35)).toBe(MOVE_CARD_PIPS);
        expect(ppPips(0, 35)).toBe(0);
        // A single PP left is still one pip: it is not empty.
        expect(ppPips(1, 35)).toBe(1);
        expect(ppPips(12, 35)).toBe(3);
        const view = render([TACKLE]);
        expect(view.card(1).querySelectorAll('.pip')).toHaveLength(MOVE_CARD_PIPS);
        expect(view.card(1).querySelectorAll('.pip.on')).toHaveLength(3);
    });
});

describe('casting from a card', () => {
    it('a click casts in the current facing through submitAction', () => {
        const view = render([TACKLE]);
        view.card(1).click();
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'attack', moveName: 'Tackle' });
        expect(view.play).toHaveBeenCalledWith('menuConfirm', expect.anything());
    });

    it('a pointer press never takes focus, so Space after a tap is still the walker’s', () => {
        const view = render([TACKLE]);
        const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        view.card(1).dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
    });

    it('a refused card submits nothing and says no with the cancel sound', () => {
        const view = render([{ ...TACKLE, sealed: true }]);
        expect(view.cmp.cast(0)).toBe('refused');
        expect(view.cmp.cast(3)).toBe('refused');
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.play).toHaveBeenCalledWith('menuCancel', expect.anything());
    });

    it('a click on a dry card asks for its restore page and submits nothing (#6373)', () => {
        const view = render([TACKLE, { name: 'Ember', currentPp: 0, maxPp: 25 }]);
        const asked: unknown[] = [];
        view.cmp.restore.subscribe(press => asked.push(press));
        view.card(2).click();
        expect(asked).toEqual([{ index: 1, moveName: 'Ember' }]);
        expect(view.submitAction).not.toHaveBeenCalled();
        // The restore page makes its own sound (the confirm, or the cancel
        // when the bag has nothing to offer): the card adds none.
        expect(view.play).not.toHaveBeenCalled();
    });

    it('its slot key (the overlay’s cast) does the same', () => {
        const view = render([TACKLE, { name: 'Ember', currentPp: 0, maxPp: 25 }]);
        const asked: unknown[] = [];
        view.cmp.restore.subscribe(press => asked.push(press));
        expect(view.cmp.cast(1)).toBe('restore');
        expect(asked).toEqual([{ index: 1, moveName: 'Ember' }]);
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('a sealed or locked card out of PP still refuses, and asks for nothing', () => {
        const view = render([
            { name: 'Ember', currentPp: 0, maxPp: 25, sealed: true },
            { name: 'Growl', currentPp: 0, maxPp: 40, lockedBy: 'taunt' },
        ]);
        const asked: unknown[] = [];
        view.cmp.restore.subscribe(press => asked.push(press));
        expect(view.cmp.cast(0)).toBe('refused');
        view.card(2).click();
        expect(asked).toEqual([]);
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.play).toHaveBeenCalledTimes(2);
        expect(view.play).toHaveBeenCalledWith('menuCancel', expect.anything());
    });

    it('a dry card is blocked like any other while something else owns input', () => {
        const view = render([{ name: 'Ember', currentPp: 0, maxPp: 25 }], { groundMenu: true });
        const asked: unknown[] = [];
        view.cmp.restore.subscribe(press => asked.push(press));
        expect(view.cmp.cast(0)).toBe('blocked');
        expect(asked).toEqual([]);
    });

    it('asks first when teammates stand in the blast, and casts only on yes', async () => {
        const no = render([{ name: 'Surf', currentPp: 10, maxPp: 15, alliesInBlast: 1 }]);
        expect(no.cmp.cast(0)).toBe('confirming');
        await settle();
        expect(no.confirm).toHaveBeenCalledOnce();
        expect(no.submitAction).not.toHaveBeenCalled();

        const yes = render([{ name: 'Surf', currentPp: 10, maxPp: 15, alliesInBlast: 1 }], { answer: true });
        yes.cmp.cast(0);
        await settle();
        expect(yes.submitAction).toHaveBeenCalledWith({ type: 'attack', moveName: 'Surf' });

        // Yes answered it for the run: the next blast casts at once.
        yes.submitAction.mockClear();
        expect(yes.cmp.cast(0)).toBe('cast');
        expect(yes.confirm).toHaveBeenCalledOnce();
        expect(yes.submitAction).toHaveBeenCalledWith({ type: 'attack', moveName: 'Surf' });
    });

    it.each<[string, Gates]>([
        ['no floor', { active: false }],
        ['the ground menu', { groundMenu: true }],
        ['the move wheel', { wheel: true }],
        ['a scripted scene', { cutscene: true }],
        ['a dialog', { dialog: true }],
    ])('is blocked while %s owns input', (_what, gates) => {
        const view = render([TACKLE], gates);
        expect(view.cmp.cast(0)).toBe('blocked');
        expect(view.submitAction).not.toHaveBeenCalled();
    });
});

describe('the move cards on a slim row (doc 69 §7)', () => {
    const FOUR: MoveSlotSnapshot[] = ['Tackle', 'Growl', 'Ember', 'Smokescreen'].map(name => ({ name, currentPp: 10, maxPp: 10 }));

    it('the slim row draws every known move small, each named in full, and casts on a tap (owner 2026-12-23)', () => {
        const { fixture, host, card, submitAction } = render([FOUR[0], { ...FOUR[1], sealed: true }, FOUR[2]]);
        const full = [1, 2].map(slot => card(slot).getAttribute('aria-label'));
        fixture.componentRef.setInput('slim', true);
        fixture.detectChanges();
        // The moves there are: no empty card
        expect(host.querySelectorAll('.card')).toHaveLength(3);
        expect([1, 2].map(slot => card(slot).getAttribute('aria-label'))).toEqual(full);
        expect(card(1).querySelector('.name')?.textContent).toBe(FOUR[0].name);
        expect(card(1).querySelector('.pp')?.textContent?.trim()).toBe(`${FOUR[0].currentPp}/${FOUR[0].maxPp}`);
        // Shut, it says why instead of its PP
        expect(card(2).querySelector('.pp')).toBeNull();
        expect(card(2).querySelector('.state')?.textContent).toBe(logText('dungeon.hud.moves.sealed'));
        card(1).click();
        expect(submitAction).toHaveBeenCalledWith({ type: 'attack', moveName: FOUR[0].name });
    });

    it('the bar’s own slim row draws the same buttons, each letter count given to its name’s size', () => {
        const { fixture, host, card } = render([FOUR[0], { ...FOUR[1], name: 'Double-Edge' }]);
        const full = card(2).getAttribute('aria-label');
        fixture.componentRef.setInput('shape', 'row');
        fixture.detectChanges();
        expect(host.querySelectorAll('.card')).toHaveLength(2);
        expect(card(2).querySelector('.name')?.textContent).toBe('Double-Edge');
        expect(card(2).getAttribute('aria-label'), 'whole, whatever the card shows').toBe(full);
        const letters = () => card(2).style.getPropertyValue('--name-letters');
        expect(letters()).toBe('11');
        // On two lines the longest word is what has to fit
        fixture.componentRef.setInput('twoLines', true);
        fixture.detectChanges();
        expect(letters()).toBe('6');
    });
});

describe('the move cards keep their sections aligned (owner 2026-11-03)', () => {
    it('draws every card on the same fixed rows, none of which wraps', () => {
        const view = render([TACKLE]);
        const card = view.card(1);
        for (const row of ['.head', '.pp']) expect(card.querySelector(row), row).not.toBeNull();
        const style = getComputedStyle(card);
        expect(style.display).toBe('grid');
    });
});

describe('the move cards show each move’s rank (doc 87 §7; player request 2026-12-18)', () => {
    it('draws the move lists’ chip and bar, compact, after the type and range, and says it after the PP', () => {
        const view = render([{ ...TACKLE, rankPoints: 32 }]);
        const meter = view.card(1).querySelector('.sub app-move-rank-meter')!;
        expect(meter).not.toBeNull();
        expect(meter.classList).toContain('compact');
        expect(meter.querySelector('.chip')?.textContent?.trim()).toBe('R2');
        expect((meter.querySelector('.fill') as HTMLElement).style.width).toBe('48.6%');
        expect(view.card(1).getAttribute('aria-label')).toContain('12 of 35 PP, Rank 2 of 5, 32 of 50 points');
    });

    it('at rank 5 the bar is full and the chip says R5, with "Max" in the name rather than on the card', () => {
        const view = render([{ ...TACKLE, rankPoints: MOVE_RANK_POINTS_CAP }]);
        const meter = view.card(1).querySelector('app-move-rank-meter')!;
        expect(meter.querySelector('.chip')?.textContent?.trim()).toBe('R5');
        expect((meter.querySelector('.fill') as HTMLElement).style.width).toBe('100%');
        expect(meter.querySelector('.max-word')).toBeNull();
        expect(view.card(1).getAttribute('aria-label')).toContain('Rank 5 of 5, Max');
    });

    it('keeps the rank ahead of a dry card’s state words', () => {
        const view = render([{ ...TACKLE, currentPp: 0, rankPoints: 32 }]);
        expect(view.card(1).getAttribute('aria-label')).toContain('Rank 2 of 5, 32 of 50 points, No PP');
    });

    it('shows no rank for a slot without the team’s points (a guest, a spar), nor for a move that does not rank', () => {
        const view = render([TACKLE, { name: 'Growl', currentPp: 40, maxPp: 40, rankPoints: 40 }]);
        for (const slot of [1, 2]) {
            expect(view.card(slot).querySelector('app-move-rank-meter')).toBeNull();
            expect(view.card(slot).getAttribute('aria-label')).not.toContain('Rank');
        }
    });

    it('holds the chip at 4.5:1 and the bar at 3:1 on every type’s card, lit, flat and hovered (WCAG 1.4.3, 1.4.11)', () => {
        for (const type of [...Object.keys(TYPE_COLOURS), '???']) {
            const tint = typeTint(type, DHUD_PANEL_BG);
            for (const ground of [tint.top, tint.body, tint.hover]) {
                expect(contrastRatio(PMD_GOLD, ground), `${type} chip and fill on ${ground}`).toBeGreaterThanOrEqual(4.5);
                expect(contrastRatio(PMD_INFO, ground), `${type} bar edge on ${ground}`).toBeGreaterThanOrEqual(3);
            }
        }
    });
});

describe('the cards low on space (HudBarShape)', () => {
    it('keeps every card, its key and its whole name', () => {
        const view = render([TACKLE, { ...TACKLE, name: 'Growl', currentPp: 0 }]);
        const names = () => [1, 2, 3, 4].map(slot => view.card(slot).getAttribute('aria-label') ?? view.card(slot).textContent?.trim());
        const before = names();
        view.fixture.componentRef.setInput('shape', 'cards');
        view.fixture.detectChanges();
        expect(view.host.classList).toContain('tall');
        expect(names()).toEqual(before);
        expect(view.card(2).querySelector('.state')?.textContent).toBe('No PP');
    });
});

describe('a bar the player made narrow (owner 2026-12-31)', () => {
    const SLOTS = ['Tackle', 'Growl', 'Ember', 'Fly'].map(name => ({ ...TACKLE, name }));

    function narrow(slots: MoveSlotSnapshot[] = SLOTS, shown = 2, shape: 'roomy' | 'cards' | 'row' = 'cards') {
        const view = render(slots);
        view.fixture.componentRef.setInput('shown', shown);
        view.fixture.componentRef.setInput('narrowed', true);
        view.fixture.componentRef.setInput('shape', shape);
        view.fixture.detectChanges();
        const more = () => view.host.querySelector<HTMLButtonElement>('.more');
        const cards = () => [...view.host.querySelectorAll('[data-slot]')].map(card => card.getAttribute('data-slot'));
        return { ...view, more, cards };
    }

    it.each(['roomy', 'cards'] as const)('%s: shows the first moves with their own numbers, and one button for the rest that opens the wheel', shape => {
        const view = narrow(SLOTS, 2, shape);
        expect(view.cards()).toEqual(['1', '2']);
        expect(view.host.classList, 'the card whose name has its own line').toContain('tall');
        expect(view.more()!.getAttribute('aria-label')).toBe('More moves: open the move wheel');
        view.more()!.click();
        expect(view.requestMoveWheel).toHaveBeenCalledTimes(1);
        view.fixture.componentRef.setInput('shown', 3);
        view.fixture.detectChanges();
        expect(view.cards()).toEqual(['1', '2', '3']);
        view.fixture.componentRef.setInput('shown', 4);
        view.fixture.detectChanges();
        expect([view.cards().length, view.more()]).toEqual([4, null]);
    });

    it('still casts a move out of sight by its key', () => {
        const view = narrow();
        expect(view.cmp.cast(3)).toBe('cast');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'attack', moveName: 'Fly' });
    });

    it('says on the button that a move out of sight is charging or queued, and nothing for one in sight', () => {
        const view = narrow();
        const said = () => {
            view.fixture.detectChanges();
            return [view.more()!.querySelector('.more-word')!.textContent!.trim(), view.more()!.getAttribute('aria-label')];
        };
        view.buffered.set({ type: 'attack', moveName: 'Ember' });
        expect(said()).toEqual(['Queued', 'More moves: open the move wheel. Ember: Queued']);
        view.player.update(player => ({ ...player, stats: { types: ['Fire'], charging: { moveName: 'Fly', direction: 'down' } } }));
        expect(said()).toEqual(['Charging', 'More moves: open the move wheel. Fly: Charging']);
        view.player.update(player => ({ ...player, stats: { types: ['Fire'], charging: { moveName: 'Growl', direction: 'down' } } }));
        view.buffered.set({ type: 'attack', moveName: 'Tackle' });
        expect(said()[0]).toBe('More');
        view.buffered.set({ type: 'useItem', itemKey: 'apple' });
        expect(said()[0]).toBe('More');
    });

    it('draws no button for empty slots, and leaves the slim row alone', () => {
        expect(narrow(SLOTS.slice(0, 2)).more()).toBeNull();
        const row = narrow(SLOTS, 2, 'row');
        expect([row.cards().length, row.more()]).toEqual([4, null]);
    });
});
