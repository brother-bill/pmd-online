import { afterEach, describe, expect, it, vi } from 'vitest';
import { LibToolTipDirective } from '@singularity/ngx-ui';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../shared/config/ui-scale.config';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { MoveSlotSnapshot } from '../../lib/turn-system';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { DungeonHudOverlayComponent } from './dungeon-hud-overlay.component';
import { DungeonMoveCardsComponent } from './dungeon-move-cards.component';
import {
    HUD_FOCUS_GROUPS,
    focusFromKeyboard,
    hudFocusTarget,
    logLineSpoken,
    nextHudFocusGroup,
    padStepsPast,
    panelLevelUpIndex,
    stepInHudGroup,
} from './hud-focus';
import { ownNoteLine, partyNoteLine } from '../../../multiplayer/lib/party-wait-lines';
import { toneOf } from '../../../../shared/lib/log-tone/log-tone';
import { entityRef, logLine } from '../../../../shared/lib/log-line/log-line';

/** HUD focus mode's groups and the read-aloud filter (doc 69 §6.1-6.2, H7/H8). */
describe('hud-focus (doc 69 §6.2, H7)', () => {
    afterEach(() => (document.body.innerHTML = ''));

    it('finds a roving toolbar’s current item first, then the first enabled button', () => {
        document.body.innerHTML = `
            <div data-hud-group="toolbar">
                <button id="a" tabindex="-1">a</button><button id="b" tabindex="0">b</button>
            </div>
            <div data-hud-group="items"><button id="x" disabled>x</button><button id="y">y</button></div>`;
        expect(hudFocusTarget(document, 'toolbar')?.id).toBe('b');
        expect(hudFocusTarget(document, 'items')?.id).toBe('y');
    });

    it('takes a focusable group box itself (the log), and skips hidden or folded groups', () => {
        document.body.innerHTML = `
            <div data-hud-group="log" tabindex="0" id="log"></div>
            <div data-hud-group="party" class="folded"><button>p</button></div>
            <div data-hud-group="requests" style="display:none"><button>r</button></div>
            <div data-hud-group="moves" hidden><button>m</button></div>`;
        expect(hudFocusTarget(document, 'log')?.id).toBe('log');
        expect(hudFocusTarget(document, 'party')).toBeNull();
        expect(hudFocusTarget(document, 'requests')).toBeNull();
        expect(hudFocusTarget(document, 'moves')).toBeNull();
        expect(hudFocusTarget(document, 'system')).toBeNull();
    });

    it('steps within a group in Tab order, skipping what Tab skips, and stops at either end', () => {
        document.body.innerHTML = `
            <div data-hud-group="party">
                <button id="a">a</button><button id="off" disabled>off</button>
                <button id="r" tabindex="-1">r</button><span hidden><button id="h">h</button></span>
                <button id="b">b</button>
            </div>
            <div data-hud-group="requests"><button id="c">c</button></div>`;
        const el = (id: string) => document.getElementById(id)!;
        expect(stepInHudGroup(el('a'), 1)?.id).toBe('b');
        expect(stepInHudGroup(el('b'), -1)?.id).toBe('a');
        expect(stepInHudGroup(el('b'), 1)).toBeNull();
        expect(stepInHudGroup(el('a'), -1)).toBeNull();
        // Never into the next group, and nothing from outside one
        expect(stepInHudGroup(el('c'), -1)).toBeNull();
        document.body.insertAdjacentHTML('beforeend', '<button id="loose">x</button>');
        expect(stepInHudGroup(el('loose'), 1)).toBeNull();
    });

    it('lands on a group\'s marked entry before the controls ahead of it (the chat panel, #6128)', () => {
        document.body.innerHTML = `
            <section data-hud-group="log" tabindex="-1">
                <div class="log-head">
                    <button id="move" class="lib-game-drag-handle" aria-pressed="false">move</button>
                    <button id="fold">fold</button>
                    <button id="resize" class="lib-game-drag-handle" aria-pressed="false">resize</button>
                </div>
                <div id="log" role="log" tabindex="0" data-hud-entry></div>
            </section>`;
        const el = (id: string) => document.getElementById(id)!;
        expect(hudFocusTarget(document, 'log')?.id).toBe('log');
        // The pad walks back from the log to the head's controls, in order.
        expect(stepInHudGroup(el('log'), -1)?.id).toBe('resize');
        expect(stepInHudGroup(el('resize'), -1)?.id).toBe('fold');
        expect(stepInHudGroup(el('fold'), -1)?.id).toBe('move');
        // An entry that cannot take focus (at rest, tabindex -1) falls back to the first control.
        el('log').setAttribute('tabindex', '-1');
        expect(hudFocusTarget(document, 'log')?.id).toBe('move');
    });

    it('steps the d-pad past a move or resize handle until it is grabbed (#6128)', () => {
        document.body.innerHTML = `
            <button id="handle" class="lib-game-drag-handle" aria-pressed="false"></button>
            <button id="plain"></button>`;
        const handle = document.getElementById('handle')!;
        expect(padStepsPast(handle)).toBe(true);
        handle.setAttribute('aria-pressed', 'true');
        expect(padStepsPast(handle)).toBe(false);
        expect(padStepsPast(document.getElementById('plain')!)).toBe(false);
    });

    it('walks the groups in F6 order, skipping empty ones, and runs out after the last', () => {
        const can = new Set(['toolbar', 'items', 'log']);
        const has = (g: string) => can.has(g);
        expect(nextHudFocusGroup(null, has)).toBe('toolbar');
        expect(nextHudFocusGroup('toolbar', has)).toBe('items');
        expect(nextHudFocusGroup('items', has)).toBe('log');
        expect(nextHudFocusGroup('log', has)).toBeNull();
        expect(HUD_FOCUS_GROUPS[0]).toBe('toolbar');
        expect(HUD_FOCUS_GROUPS.at(-1)).toBe('log');
    });

    it('reads aloud by setting: Important is danger, rewards, level-ups and your own hurt', () => {
        const mine = logLine('dungeon.log.combat.took-damage', { name: entityRef('self', 'Pikachu'), damage: 3 });
        const ally = logLine('dungeon.log.combat.took-damage', { name: entityRef('ally', 'Bulbasaur'), damage: 3 });
        const any = logLine('dungeon.log.combat.used-move', { name: 'Rattata' });
        expect(logLineSpoken(mine, 'hurt', 'off')).toBe(false);
        expect(logLineSpoken(any, 'info', 'everything')).toBe(true);
        expect(logLineSpoken(mine, 'hurt', 'important')).toBe(true);
        expect(logLineSpoken(ally, 'hurt', 'important')).toBe(false);
        expect(logLineSpoken(any, 'danger', 'important')).toBe(true);
        expect(logLineSpoken(any, 'levelUp', 'important')).toBe(true);
        expect(logLineSpoken(any, 'reward', 'important')).toBe(true);
        expect(logLineSpoken(any, 'hit', 'important')).toBe(false);
    });

    it('reads who a Pit party waits for, unless reading is off (doc 97 §5.2)', () => {
        for (const line of [partyNoteLine(0, 'Ana'), partyNoteLine(90, 'Ana'), partyNoteLine(-1, 'Ana'), ownNoteLine(30), partyNoteLine(0, 'Ana', true), ownNoteLine(-1, true)]) {
            expect(logLineSpoken(line, toneOf(line), 'important'), line.key).toBe(true);
            expect(logLineSpoken(line, toneOf(line), 'off'), line.key).toBe(false);
        }
    });

    it('leaves a level-up line to the panel only when the panel announced it', () => {
        const line = logLine('dungeon.log.exp.level-up', { name: entityRef('self', 'Bulbasaur'), level: 6, hp: 3 });
        expect(panelLevelUpIndex(line, [])).toBe(-1);
        expect(panelLevelUpIndex(line, [{ name: 'Charmander', level: 6 }])).toBe(-1);
        expect(panelLevelUpIndex(line, [{ name: 'Bulbasaur', level: 5 }, { name: 'Bulbasaur', level: 6 }])).toBe(1);
        const other = logLine('dungeon.log.combat.took-damage', { name: entityRef('self', 'Bulbasaur'), level: 6 });
        expect(panelLevelUpIndex(other, [{ name: 'Bulbasaur', level: 6 }])).toBe(-1);
    });
});

describe('focusFromKeyboard', () => {
    it('is false for an element that does not hold focus, and never throws', () => {
        const el = document.createElement('button');
        document.body.append(el);
        expect(focusFromKeyboard(el)).toBe(false);
        el.remove();
    });
});

/**
 * A move card out of PP in HUD focus mode (#6373 part 2, option A): the
 * REAL overlay and move cards (the other pieces stubbed), the ground menu's
 * `offerMoveRestore` caught. Pressing the dry card opens the restore page,
 * and Back (the menu running `returnFocus`) puts the mode back on that
 * card (WCAG 2.4.3), as a quick slot and a party row already do.
 */
describe('a dry move card and HUD focus (#6373 part 2)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem('pmd:ui-settings');
        document.body.innerHTML = '';
    });

    const SLOTS: MoveSlotSnapshot[] = [
        { name: 'Ember', currentPp: 0, maxPp: 25 },
        { name: 'Scratch', currentPp: 30, maxPp: 35 },
        { name: 'Growl', currentPp: 0, maxPp: 40, sealed: true },
        { name: 'Leer', currentPp: 0, maxPp: 30, lockedBy: 'taunt' },
    ];

    function setup({ opens = true } = {}) {
        TestBed.overrideComponent(DungeonHudOverlayComponent, {
            set: { imports: [LibToolTipDirective, DungeonMoveCardsComponent], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
        });
        const submitAction = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: false }).provider(),
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: DungeonActionService, useValue: { submitAction } },
            ],
        });
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.syncEntities([
            {
                id: 'player', speciesName: 'Charmander', pokemonId: '0004', isPlayer: true, isAlly: false,
                position: { x: 1, y: 1 }, moves: SLOTS.map(slot => slot.name), moveSlots: SLOTS,
                statuses: [], heldItem: null, stats: createEntityStats('Charmander', 10),
            } as never,
        ]);
        store.setPhase('player');
        const fixture = TestBed.createComponent(DungeonHudOverlayComponent);
        document.body.append(fixture.nativeElement);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const card = (slot: number) => host.querySelector<HTMLButtonElement>(`app-dungeon-move-cards [data-slot="${slot}"]`)!;
        const calls: { moveName: string; returnFocus?: () => void }[] = [];
        const menu = {
            offerMoveRestore: (moveName: string, opts: { returnFocus?: () => void } = {}) => {
                calls.push({ moveName, returnFocus: opts.returnFocus });
                return opens;
            },
        };
        const overlay = fixture.componentInstance;
        (overlay as unknown as { groundMenu: () => unknown }).groundMenu = () => menu;
        const game = document.createElement('canvas');
        game.tabIndex = 0;
        document.body.append(game);
        game.focus();
        const press = (key: string, code: string) => {
            const e = new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true });
            document.dispatchEvent(e);
            return e;
        };
        return { store, fixture, host, card, calls, overlay, game, press, submitAction };
    }

    it('F6 onto the dry card, press it: the page opens, and Back hands focus back to the card', () => {
        const { store, card, calls, overlay, game, press, submitAction } = setup();
        press('F6', 'F6');
        expect(overlay.activeFocusGroup()).toBe('moves');
        expect(document.activeElement).toBe(card(1));
        // Enter, Space or A on a focused button is its click
        card(1).click();
        expect(calls.map(call => call.moveName)).toEqual(['Ember']);
        expect(submitAction).not.toHaveBeenCalled();
        expect(store.hudFocusActive()).toBe(false);
        // The menu takes focus, then the player backs out
        game.focus();
        calls[0].returnFocus!();
        expect(store.hudFocusActive()).toBe(true);
        expect(overlay.activeFocusGroup()).toBe('moves');
        expect(document.activeElement).toBe(card(1));
        // …and the mode still hands the game back where it was before F6
        overlay.leaveFocusMode(true);
        expect(document.activeElement).toBe(game);
    });

    it('its slot key in the mode does the same; from the floor, the key or a click hands nothing back', () => {
        const view = setup();
        view.press('F6', 'F6');
        expect(view.press('1', 'Digit1').defaultPrevented).toBe(true);
        expect(view.calls).toHaveLength(1);
        view.game.focus();
        view.calls[0].returnFocus!();
        expect(document.activeElement).toBe(view.card(1));
        view.overlay.leaveFocusMode(true);

        view.press('1', 'Digit1');
        view.card(1).click();
        expect(view.calls.slice(1)).toEqual([
            { moveName: 'Ember', returnFocus: undefined },
            { moveName: 'Ember', returnFocus: undefined },
        ]);
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('when no page opens (nothing in the bag restores PP), the mode stays on the card', () => {
        const { store, card, calls, overlay } = setup({ opens: false });
        overlay.stepFocusMode();
        card(1).click();
        expect(calls).toHaveLength(1);
        expect(store.hudFocusActive()).toBe(true);
        expect(overlay.activeFocusGroup()).toBe('moves');
        expect(document.activeElement).toBe(card(1));
    });

    it('a sealed or locked card still refuses: no page, nothing cast', () => {
        const { card, calls, press, submitAction } = setup();
        press('3', 'Digit3');
        press('4', 'Digit4');
        card(3).click();
        card(4).click();
        expect(calls).toEqual([]);
        expect(submitAction).not.toHaveBeenCalled();
    });
});
