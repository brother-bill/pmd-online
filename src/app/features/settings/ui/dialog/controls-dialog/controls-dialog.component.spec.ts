import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../../core/services/input/input-bindings.service';
import { Home3dOverlayService } from '../../../../home/services/home-3d-overlay.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import {
    ALL_INPUT_ACTIONS,
    DEFAULT_INPUT_BINDINGS,
    HOME_EDITOR_ACTIONS,
    PLOT_ACTIONS,
    INPUT_ACTIONS,
    INPUT_ACTION_GROUPS,
    DUNGEON_ACTIONS,
    DUNGEON_MENU_ACTIONS,
    GLOBAL_ACTIONS,
    DUNGEON_FLOOR_PAD_BUTTONS,
    findBindingConflict,
} from '../../../../../shared/config/input-bindings.config';
import type { InputAction } from '../../../../../shared/config/input-bindings.config';
import { ControlsDialogComponent } from './controls-dialog.component';
import { CONTROLS_DIALOG, openControlsDialog } from '../../../../../core/dialogs/controls.dialog';
import { enText } from '../../../../../../testing/en-pack';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { padButtonName } from '../../../../../shared/lib/controls-labels/controls-labels';

/**
 * The Controls dialog is the only way a PLAYER reaches `InputBindingsService`
 * (before it, only `__pmdTestApi.remapInput` could). So every assertion here
 * goes through the dialog the way a player would — a click on Change, then a
 * real keydown or a pad press — and then asks the SERVICE what it now
 * answers, since `actionFor()` is what the editor, the plot and the pond
 * read.
 */

const STORAGE_KEY = 'pmd:input-bindings';
/** How many actions have a row: all but the lake's Cheer while the shared pier is off. */
const LISTED = ALL_INPUT_ACTIONS.length - (BALANCE.sharedPier ? 0 : 1);

/** The real en.json, so a missing key fails here too. */
const transStub = {
    instant: (key: string, params?: Record<string, string | number>) => {
        let text = enText(key);
        for (const [name, value] of Object.entries(params ?? {})) {
            text = text.split(`{{${name}}}`).join(String(value));
        }
        return text;
    },
};

/** A pad button's name in the dialog's words (the Xbox printing, the default). */
const padName = (button: number): string =>
    padButtonName(button, (key, params) => transStub.instant(key, params as Record<string, string | number> | undefined));

interface Harness {
    fixture: ComponentFixture<ControlsDialogComponent>;
    el: HTMLElement;
    bindings: InputBindingsService;
    gamepad: LibGamepadService;
    close: ReturnType<typeof vi.fn>;
    /** The row for an action, by its visible name. */
    row(name: string): HTMLElement;
    change(name: string): HTMLButtonElement;
    reset(name: string): HTMLButtonElement;
    notice(): string;
    /** A key pressed on whatever holds focus, as a browser dispatches it. */
    press(key: string, init?: KeyboardEventInit): KeyboardEvent;
    pad(button: number): void;
}

function render(providers: Provider[] = []): Harness {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [ControlsDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: transStub },
            ...providers,
        ],
    });
    const fixture = TestBed.createComponent(ControlsDialogComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const row = (name: string) => {
        const found = [...el.querySelectorAll<HTMLElement>('.binding')].find(
            li => li.querySelector('.action-name')?.textContent?.trim() === name,
        );
        if (!found) throw new Error(`no row named ${name}`);
        return found;
    };
    const buttons = (name: string) => row(name).querySelectorAll<HTMLButtonElement>('button');
    return {
        fixture,
        el,
        bindings: TestBed.inject(InputBindingsService),
        gamepad: TestBed.inject(LibGamepadService),
        close,
        row,
        change: name => buttons(name)[0],
        reset: name => buttons(name)[1],
        notice: () => el.querySelector('.notice')?.textContent?.trim() ?? '',
        press(key, init = {}) {
            const target = (document.activeElement as HTMLElement | null) ?? document.body;
            const event = new KeyboardEvent('keydown', {
                key,
                bubbles: true,
                cancelable: true,
                ...init,
            });
            target.dispatchEvent(event);
            target.dispatchEvent(
                new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true, ...init }),
            );
            fixture.detectChanges();
            return event;
        },
        pad(button) {
            const gamepad = TestBed.inject(LibGamepadService);
            gamepad.setVirtualButton(button, true);
            fixture.detectChanges();
            gamepad.setVirtualButton(button, false);
            fixture.detectChanges();
        },
    };
}

function keydown(key: string): KeyboardEvent {
    return new KeyboardEvent('keydown', { key });
}

function startCapture(h: Harness, name: string): void {
    const change = h.change(name);
    change.focus();
    change.click();
    h.fixture.detectChanges();
}

describe('ControlsDialogComponent', () => {
    let h: Harness | undefined;

    beforeEach(() => localStorage.removeItem(STORAGE_KEY));
    afterEach(() => {
        h?.fixture.destroy();
        (h?.fixture.nativeElement as HTMLElement | undefined)?.remove();
        h = undefined;
        TestBed.resetTestingModule();
        localStorage.removeItem(STORAGE_KEY);
    });

    it('lists every action once, under its surface, with its routes in words', () => {
        h = render();
        const names = [...h.el.querySelectorAll('.action-name')].map(n => n.textContent?.trim());
        // Every action, the home's "3D view" among them: it ships on (ticket #1583, step 3).
        expect(names).toHaveLength(LISTED);
        expect(new Set(names).size).toBe(LISTED);
        const headings = [...h.el.querySelectorAll('.group-title')].map(n => n.textContent?.trim());
        expect(headings).toEqual([
            'Walking',
            'Home editor',
            'Home plot',
            'Menus and dialogs',
            'The bag',
            'Home in 3D',
            'Camp in 3D',
            'Fishing',
            'Colosseum',
            'In a dungeon',
            'Everywhere',
        ]);
        const sprint = h.row('Sprint (hold)').textContent ?? '';
        expect(sprint).toContain('Keyboard: Shift');
        expect(sprint).not.toContain('Shift, B');
        expect(sprint).toContain('Controller: B button');
        const rotate = h.row('Rotate').textContent ?? '';
        expect(rotate).toContain('Keyboard: R');
        expect(rotate).toContain('Controller: X button');
        expect(h.row('Talk or use a door').textContent).toContain('Keyboard: E, Space');
        expect(h.row('Done decorating').textContent).toContain('Keyboard: none');
        // Every control has a name that contains its visible text (2.5.3).
        expect(h.change('Rotate').getAttribute('aria-label')).toBe('Change Rotate');
        // The 3D camera's rows (doc 56 §4): zoom and recentre, and no look —
        // nothing turns the camera (owner playtest 2026-10-27).
        const zoomIn = h.row('3D camera: zoom in').textContent ?? '';
        expect(zoomIn).toContain('Keyboard: =');
        expect(zoomIn).toContain('Controller: Right trigger (RT)');
        expect(h.row('3D camera: recenter').textContent).toContain('Keyboard: C');
        expect(names).not.toContain('3D camera: look left');
        expect(names).not.toContain('3D camera: look right');
        // The camp's camera turns between its stops (ticket #3303, B3D-10):
        // a key and a right-stick flick each way, listed under the camp.
        const turnLeft = h.row('3D camera: turn left').textContent ?? '';
        expect(turnLeft).toContain('Keyboard: Comma');
        expect(turnLeft).toContain('Controller: Right stick left');
        expect(h.row('3D camera: turn right').textContent).toContain('Keyboard: Full stop');
        expect(h.row('3D camera: turn right').textContent).toContain('Controller: Right stick right');
        expect(h.reset('Rotate').getAttribute('aria-label')).toBe('Reset Rotate');
    });

    it('lists the Colosseum item key under the arena, with its key and its pad button (doc 64 §4.3 S5)', () => {
        h = render();
        const row = h.row('Colosseum: use a seed or orb next turn');
        expect(row.textContent).toContain('Keyboard: U');
        expect(row.textContent).toContain('Controller: Left bumper (LB)');
        const colosseum = INPUT_ACTION_GROUPS.find(group => group.id === 'colosseum')!;
        expect(colosseum.actions).toContain(INPUT_ACTIONS.COLOSSEUM_ITEM);
        // Live beside the arena's other keys, and taking none of their routes.
        for (const action of colosseum.actions) {
            if (action === INPUT_ACTIONS.COLOSSEUM_ITEM) continue;
            expect(DEFAULT_INPUT_BINDINGS[action].keys).not.toContain('u');
            expect(DEFAULT_INPUT_BINDINGS[action].buttons).not.toContain(LibGamepadButton.LB);
        }
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.COLOSSEUM_ITEM, { key: 'u' })).toBeNull();
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.COLOSSEUM_ITEM, { button: LibGamepadButton.LB })).toBeNull();
    });

    it('lists the camp camera\'s turns under the camp, conflict-free beside the walked plot (ticket #3303, B3D-10)', () => {
        h = render();
        const section = h.el.querySelector('section[data-group="camp3d"]')!;
        const rows = [...section.querySelectorAll('.action-name')].map(n => n.textContent?.trim());
        // …and the way to the 2D camp's notice, F6 / the right stick up.
        expect(rows).toEqual(['3D camera: turn left', '3D camera: turn right', '2D camp or house: go to the buttons of the notice']);
        const camp = INPUT_ACTION_GROUPS.find(group => group.id === 'camp3d')!;
        for (const turn of [INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT, INPUT_ACTIONS.CAMP_HUD_FOCUS]) {
            const { keys, buttons } = DEFAULT_INPUT_BINDINGS[turn];
            for (const key of keys) expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, turn, { key })).toBeNull();
            for (const button of buttons) expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, turn, { button })).toBeNull();
            // Live beside the plot's verbs, its walk and the room's zoom.
            expect(camp.actions).toEqual(expect.arrayContaining([turn, INPUT_ACTIONS.HOME_INTERACT, INPUT_ACTIONS.HOME_VIEW_3D, INPUT_ACTIONS.SPRINT, INPUT_ACTIONS.HOME_CAMERA_ZOOM_IN]));
        }
        // A remap onto a key the walked camp already uses is refused, and says whose it is.
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, { key: 'shift' }))
            .toEqual({ action: INPUT_ACTIONS.SPRINT, group: 'camp3d' });
        // The docked editor's group comes first, and is live beside the turns
        // too (doc 77 §2.2), so a route both hold is refused in its name.
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, { key: 'e' }))
            .toEqual({ action: INPUT_ACTIONS.DIALOG_TAB_NEXT, group: 'home3d' });
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT, { button: LibGamepadButton.R3 }))
            .toEqual({ action: INPUT_ACTIONS.HOME_CAMERA_RECENTRE, group: 'home3d' });
    });

    it("notes the camp's turns under Home in 3D, which lists none of their rows, and says turning works on a yard over the camp (doc 77 §2.2)", () => {
        h = render();
        const home3d = h.el.querySelector('section[data-group="home3d"]')!;
        const rows = [...home3d.querySelectorAll('.action-name')].map(n => n.textContent?.trim());
        const turns = ['3D camera: turn left', '3D camera: turn right'];
        for (const turn of turns) expect(rows).not.toContain(turn);
        const hints = [...home3d.querySelectorAll(':scope > .hint')].map(p => p.textContent?.trim());
        expect(hints).toContain(enText('story.controls.sharedNoteBelow').replace('{{actions}}', turns.join(', ')));
        expect(hints).toContain(enText('story.controls.intro.home3dCampTurn'));
        // The "set above" note still names only what an earlier section lists.
        const above = hints.find(hint => hint?.endsWith('set above.')) ?? '';
        for (const turn of turns) expect(above).not.toContain(turn);
        // Each turn is still listed once, under the camp, below.
        const sections = [...h.el.querySelectorAll<HTMLElement>('section[data-group]')].map(s => s.dataset['group']);
        expect(sections.indexOf('camp3d')).toBeGreaterThan(sections.indexOf('home3d'));
        const names = [...h.el.querySelectorAll('.action-name')].map(n => n.textContent?.trim());
        for (const turn of turns) {
            expect(names.filter(name => name === turn)).toHaveLength(1);
            expect(h.row(turn).closest('section')?.getAttribute('data-group')).toBe('camp3d');
        }
    });

    describe('the dungeon HUD section (doc 69 §6.2, ticket F4)', () => {
        it('lists the move, item and view keys under In a dungeon, in words', () => {
            h = render();
            const section = h.el.querySelector('section[data-group="dungeon"]')!;
            const rows = [...section.querySelectorAll('.action-name')].map(n => n.textContent?.trim());
            expect(rows).toEqual([
                'Use move 1',
                'Use move 2',
                'Use move 3',
                'Use move 4',
                'Use quick item 1',
                'Use quick item 2',
                'Use quick item 3',
                'Use quick item 4',
                'Use quick item 5',
                'Use quick item 6',
                'Use quick item 7',
                'Use quick item 8',
                'Map size: small, large or hidden',
                'Fold or unfold the team cards',
                'Fold or unfold the battle log',
                'Fold or unfold the requests',
                "Move between the HUD's panels",
                'Talk to who the prompt names',
                'Walk to a spot on the map',
                // The ground menu's bag key (#6105), listed by itself after the HUD's keys.
                'Open the bag',
                // The leader's own: Rest (owner 2026-12-30).
                'Wait a turn / Rest (hold)',
            ]);
            // Sprint is live in a dungeon too: named in the section's note, listed under Walking.
            // (The section's first line is its pointer intro, #4540.)
            const hints = [...section.querySelectorAll(':scope > .hint')].map(p => p.textContent ?? '');
            expect(hints.some(hint => hint.includes('Sprint (hold)'))).toBe(true);
            expect(h.row('Use move 1').textContent).toContain('Keyboard: 1');
            expect(h.row('Use move 1').textContent).toContain('Controller: none');
            expect(h.row('Use quick item 8').textContent).toContain('Keyboard: Shift + 8');
            expect(h.row('Map size: small, large or hidden').textContent).toContain('Keyboard: M');
            expect(h.row('Fold or unfold the team cards').textContent).toContain('Keyboard: P');
            expect(h.row('Fold or unfold the battle log').textContent).toContain('Keyboard: L');
            expect(h.row('Fold or unfold the requests').textContent).toContain('Keyboard: J');
            const focus = h.row("Move between the HUD's panels").textContent ?? '';
            expect(focus).toContain('Keyboard: F6');
            expect(focus).toContain('Controller: Right stick press (R3)');
            expect(h.row('Open the bag').textContent).toContain('Keyboard: I, B');
            expect(h.row('Open the bag').textContent).toContain('Controller: none');
            expect(h.change('Use move 1').getAttribute('aria-label')).toBe('Change Use move 1');
        });

        it('ships with no route shared inside the dungeon, Sprint and the report shortcut included', () => {
            for (const action of [...DUNGEON_ACTIONS, ...DUNGEON_MENU_ACTIONS]) {
                const { keys, buttons } = DEFAULT_INPUT_BINDINGS[action];
                for (const key of keys) expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, action, { key }), `${action} ${key}`).toBeNull();
                for (const button of buttons) expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, action, { button }), `${action} ${button}`).toBeNull();
            }
            // Doc 69 proposed View (SELECT) for the map; SELECT is chat and the report shortcut there.
            expect(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.DUNGEON_MINIMAP].buttons).not.toContain(LibGamepadButton.SELECT);
        });

        it("takes I and B for the bag, free beside the HUD's keys, the walk and the global shortcuts (#6105, Discord 2026-12-18)", () => {
            expect(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.DUNGEON_BAG]).toEqual({ keys: ['i', 'b'], buttons: [] });
            // The ground menu reads it, not the overlay's matcher.
            expect(DUNGEON_ACTIONS).not.toContain(INPUT_ACTIONS.DUNGEON_BAG);
            const dungeon = INPUT_ACTION_GROUPS.find(group => group.id === 'dungeon')!;
            expect(dungeon.actions).toContain(INPUT_ACTIONS.DUNGEON_BAG);
            for (const action of [...dungeon.actions, ...GLOBAL_ACTIONS]) {
                if (action === INPUT_ACTIONS.DUNGEON_BAG) continue;
                expect(DEFAULT_INPUT_BINDINGS[action].keys, action).not.toContain('i');
                expect(DEFAULT_INPUT_BINDINGS[action].keys, action).not.toContain('b');
            }
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.DUNGEON_BAG, { key: 'i' })).toBeNull();
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.DUNGEON_BAG, { key: 'b' })).toBeNull();
            // Sprint gave B up: putting it back is refused in the bag's name until the bag lets go.
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.SPRINT, { key: 'b' })).toEqual({
                action: INPUT_ACTIONS.DUNGEON_BAG,
                group: 'dungeon',
            });
            // Live on the ground menu's Items page, so Sort's key is refused in its name.
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.DUNGEON_BAG, { key: 's' })).toEqual({
                action: INPUT_ACTIONS.BAG_SORT,
                group: 'bag',
            });
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.DUNGEON_BAG, { key: 'm' })).toEqual({
                action: INPUT_ACTIONS.DUNGEON_MINIMAP,
                group: 'dungeon',
            });
        });

        it('names the bag key in a note under The bag, whose rows are set under In a dungeon', () => {
            h = render();
            const bag = h.el.querySelector('section[data-group="bag"]')!;
            const rows = [...bag.querySelectorAll('.action-name')].map(n => n.textContent?.trim());
            expect(rows).not.toContain('Open the bag');
            const hints = [...bag.querySelectorAll(':scope > .hint')].map(p => p.textContent?.trim());
            expect(hints).toContain('Also uses Open the bag, set below.');
        });

        it('refuses a dungeon key that another dungeon action holds, and says which', () => {
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.DUNGEON_FOLD_LOG, { key: 'm' })).toEqual({
                action: INPUT_ACTIONS.DUNGEON_MINIMAP,
                group: 'dungeon',
            });
            // B is the bag's (Discord QoL request 2026-12-18), beside I.
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.DUNGEON_MOVE_1, { key: 'b' })).toEqual({
                action: INPUT_ACTIONS.DUNGEON_BAG,
                group: 'dungeon',
            });
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.DUNGEON_MOVE_1, { key: 'shift' })).toEqual({
                action: INPUT_ACTIONS.SPRINT,
                group: 'dungeon',
            });
        });

        it("refuses the floor's own pad buttons to a dungeon action, naming the floor's use (#6105)", () => {
            h = render();
            const rt = padName(LibGamepadButton.RT);
            const a = padName(LibGamepadButton.A);
            startCapture(h, 'Use quick item 1');
            h.pad(LibGamepadButton.RT);
            expect(h.bindings.buttonsFor(INPUT_ACTIONS.DUNGEON_ITEM_1)).toEqual([]);
            expect(h.notice()).toBe(
                `${rt} opens the quick-item wheel on a dungeon floor. Press a different button, or Escape or B to cancel.`,
            );
            // The capture stays open for the next try.
            expect(h.change('Use quick item 1').textContent?.trim()).toBe('Cancel');
            h.pad(LibGamepadButton.A);
            expect(h.bindings.buttonsFor(INPUT_ACTIONS.DUNGEON_ITEM_1)).toEqual([]);
            expect(h.notice()).toContain(`${a} attacks and talks on a dungeon floor.`);

            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.DUNGEON_ITEM_5, { button: LibGamepadButton.RT })).toEqual({
                floor: 'itemWheel',
                button: LibGamepadButton.RT,
            });
            for (const { button, use } of DUNGEON_FLOOR_PAD_BUTTONS) {
                for (const action of [...DUNGEON_ACTIONS, ...DUNGEON_MENU_ACTIONS, INPUT_ACTIONS.SPRINT]) {
                    expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, action, { button }), `${action} ${button}`).toEqual({ floor: use, button });
                }
            }
            // Outside the dungeon group a floor's button is the surface's own business.
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.COLOSSEUM_ITEM, { button: LibGamepadButton.RT })).toBeNull();
        });

        describe('Rest (owner 2026-12-30)', () => {
            const REST = INPUT_ACTIONS.DUNGEON_REST;
            const name = enText('story.controls.action.dungeonRest');
            const routes = () => [...h!.row(name).querySelectorAll('.route')].map(route => route.textContent?.trim());

            it('is listed under In a dungeon with its chord on each device, following Sprint', () => {
                h = render();
                expect(h.row(name).closest('section')?.dataset['group']).toBe('dungeon');
                expect(routes()).toEqual([
                    'Keyboard: Shift + Space',
                    'Controller: B button + A button',
                    "Touch: hold Ⓑ, then tap Ⓐ (can't be changed)",
                ]);
                h.bindings.setBinding(INPUT_ACTIONS.SPRINT, { keys: ['k'] });
                h.fixture.detectChanges();
                expect(routes()[0]).toBe('Keyboard: K + Space');
            });

            it('takes one bare key, leaves the pad alone, and Reset puts the chord back', () => {
                h = render();
                startCapture(h, name);
                h.press('N', { shiftKey: true });
                expect(h.bindings.keysFor(REST)).toEqual(['n']);
                expect(routes().slice(0, 2)).toEqual(['Keyboard: N', 'Controller: B button + A button']);
                h.reset(name).click();
                h.fixture.detectChanges();
                expect(h.bindings.binding(REST)).toEqual(DEFAULT_INPUT_BINDINGS[REST]);
                expect(routes()[0]).toBe('Keyboard: Shift + Space');
            });

            it('refuses what the floor reads itself and what another action holds, by name', () => {
                h = render();
                startCapture(h, name);
                h.press(' ');
                expect(h.notice()).toContain('Space attacks and talks on a dungeon floor.');
                h.press('w');
                expect(h.notice()).toContain('W walks on a dungeon floor.');
                h.press('m');
                expect(h.notice()).toContain(enText('story.controls.action.dungeonMinimap'));
                h.press('Shift', { shiftKey: true });
                expect(h.notice()).toContain(enText('story.controls.action.sprint'));
                h.pad(LibGamepadButton.L3);
                expect(h.notice()).toContain(enText('story.controls.action.dungeonMapWalk'));
                expect(h.bindings.binding(REST)).toEqual(DEFAULT_INPUT_BINDINGS[REST]);
            });

            it('keeps Shift+Space from another dungeon action while it is Rest\'s', () => {
                const route = { key: 'shift+space' };
                expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.DUNGEON_BAG, route)).toEqual({ action: REST, group: 'dungeon' });
                const moved = { ...DEFAULT_INPUT_BINDINGS, [REST]: { keys: ['n'], buttons: [] } };
                expect(findBindingConflict(moved, INPUT_ACTIONS.DUNGEON_BAG, route)).toBeNull();
            });
        });

        it('gives B to a quick slot once Sprint is moved off it: B, L3 and R3 are bindings on a floor', () => {
            h = render();
            startCapture(h, 'Use quick item 1');
            h.pad(LibGamepadButton.B);
            // B is the claim's cancel while a capture is open, so the check is the config's.
            expect(findBindingConflict(h.bindings.bindings(), INPUT_ACTIONS.DUNGEON_ITEM_1, { button: LibGamepadButton.B })).toEqual({
                action: INPUT_ACTIONS.SPRINT,
                group: 'dungeon',
            });
            h.bindings.setBinding(INPUT_ACTIONS.SPRINT, { buttons: [] });
            expect(findBindingConflict(h.bindings.bindings(), INPUT_ACTIONS.DUNGEON_ITEM_1, { button: LibGamepadButton.B })).toBeNull();
            for (const button of [LibGamepadButton.B, LibGamepadButton.L3, LibGamepadButton.R3]) {
                expect(DUNGEON_FLOOR_PAD_BUTTONS.map(entry => entry.button)).not.toContain(button);
            }
        });

        it('keeps a saved binding on a floor button, and says on its row that it gives way there', () => {
            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify({ v: 1, actions: { [INPUT_ACTIONS.DUNGEON_ITEM_1]: { keys: ['shift+1'], buttons: [LibGamepadButton.RT] } } }),
            );
            h = render();
            const rt = padName(LibGamepadButton.RT);
            expect(h.bindings.buttonsFor(INPUT_ACTIONS.DUNGEON_ITEM_1)).toEqual([LibGamepadButton.RT]);
            const note = h.row('Use quick item 1').querySelector('.floor-clash');
            expect(note?.textContent?.trim()).toBe(
                `${rt} opens the quick-item wheel on a dungeon floor. This binding gives way to it there.`,
            );
            expect(h.change('Use quick item 1').getAttribute('aria-describedby')).toContain(note!.id);
            expect(h.row('Use quick item 2').querySelector('.floor-clash')).toBeNull();
        });

        it('captures Shift+digit by its physical key, so it reads the same on every layout', () => {
            h = render();
            startCapture(h, 'Use quick item 3');
            h.press('Shift', { shiftKey: true, code: 'ShiftLeft' });
            // A US layout types "(" for Shift+9; the binding still says Shift + 9.
            h.press('(', { shiftKey: true, code: 'Digit9' });
            expect(h.bindings.keysFor(INPUT_ACTIONS.DUNGEON_ITEM_3)).toEqual(['shift+9']);
            expect(h.row('Use quick item 3').textContent).toContain('Keyboard: Shift + 9');
            // Shift+1 is quick item 1's, so it is refused for item 4, by name.
            startCapture(h, 'Use quick item 4');
            h.press('!', { shiftKey: true, code: 'Digit1' });
            expect(h.bindings.keysFor(INPUT_ACTIONS.DUNGEON_ITEM_4)).toEqual(['shift+4']);
            expect(h.notice()).toContain('Use quick item 1');
            expect(h.notice()).toContain('In a dungeon');
        });

        it('answers a keyboard press and a pad press through the service', () => {
            h = render();
            const press = (key: string, code: string, shiftKey = false) =>
                new KeyboardEvent('keydown', { key, code, shiftKey });
            expect(h.bindings.actionFor(press('2', 'Digit2'), DUNGEON_ACTIONS)).toBe(INPUT_ACTIONS.DUNGEON_MOVE_2);
            expect(h.bindings.actionFor(press('@', 'Digit2', true), DUNGEON_ACTIONS)).toBe(INPUT_ACTIONS.DUNGEON_ITEM_2);
            // AZERTY: the unshifted key types "é", Shift types "2".
            expect(h.bindings.actionFor(press('é', 'Digit2'), DUNGEON_ACTIONS)).toBe(INPUT_ACTIONS.DUNGEON_MOVE_2);
            expect(h.bindings.actionFor(press('2', 'Digit2', true), DUNGEON_ACTIONS)).toBe(INPUT_ACTIONS.DUNGEON_ITEM_2);
            expect(h.bindings.actionFor(press('F6', 'F6'), DUNGEON_ACTIONS)).toBe(INPUT_ACTIONS.DUNGEON_HUD_FOCUS);
            expect(h.bindings.actionForButton(LibGamepadButton.R3, DUNGEON_ACTIONS)).toBe(INPUT_ACTIONS.DUNGEON_HUD_FOCUS);
        });

        it('binds a pad button to the map through the dialog', () => {
            h = render();
            // L3 is the map's walk-to cursor by default (dhud.map-walk), and
            // the left shoulder is the emote ring's on a floor (#6105), so the
            // walk-to cursor gives L3 up first.
            h.bindings.setBinding(INPUT_ACTIONS.DUNGEON_MAP_WALK, { buttons: [] });
            startCapture(h, 'Map size: small, large or hidden');
            h.pad(LibGamepadButton.LB);
            expect(h.bindings.buttonsFor(INPUT_ACTIONS.DUNGEON_MINIMAP)).toEqual([]);
            h.pad(LibGamepadButton.L3);
            expect(h.bindings.buttonsFor(INPUT_ACTIONS.DUNGEON_MINIMAP)).toEqual([LibGamepadButton.L3]);
            expect(h.row('Map size: small, large or hidden').textContent).toContain(
                `Controller: ${padName(LibGamepadButton.L3)}`,
            );
        });
    });

    it('puts every action the service knows into some group', () => {
        for (const action of ALL_INPUT_ACTIONS) {
            expect(
                INPUT_ACTION_GROUPS.some(group => group.actions.includes(action)),
                `${action} is in no group, so the dialog cannot list it`,
            ).toBe(true);
        }
    });

    it('saves a captured key, and actionFor() answers to it', () => {
        h = render();
        startCapture(h, 'Rotate');
        expect(h.notice()).toContain('Press a key or controller button for Rotate');
        expect(h.change('Rotate').textContent?.trim()).toBe('Cancel');

        const press = h.press('k');

        expect(press.defaultPrevented).toBe(true);
        expect(h.bindings.actionFor(keydown('k'), HOME_EDITOR_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_ROTATE,
        );
        expect(h.bindings.actionFor(keydown('r'), HOME_EDITOR_ACTIONS)).toBeNull();
        // Only the keyboard side changed.
        expect(h.bindings.buttonsFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual([LibGamepadButton.X]);
        expect(h.row('Rotate').textContent).toContain('Keyboard: K');
        expect(h.notice()).toBe('Rotate is now K.');
        expect(h.change('Rotate').textContent?.trim()).toBe('Change');
    });

    it('takes the key before Phaser, DialogService or the CDK dialog can act on it', () => {
        h = render();
        // Phaser's KeyboardManager listens on window in the bubble phase.
        const phaser: string[] = [];
        const onKey = (event: KeyboardEvent) => phaser.push(`${event.type}:${event.key}`);
        window.addEventListener('keydown', onKey);
        window.addEventListener('keyup', onKey);
        try {
            startCapture(h, 'Move up');
            h.press('ArrowLeft');
            // ArrowLeft is Move left's already — refused, and focus did not move.
            expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_UP)).toEqual(['arrowup']);
            expect(document.activeElement).toBe(h.change('Move up'));
            h.press('w');
            expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_UP)).toEqual(['w']);
            // The keydowns stopped; the keyups still arrive, so no key sticks.
            expect(phaser).toEqual(['keyup:ArrowLeft', 'keyup:w']);
        } finally {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('keyup', onKey);
        }
    });

    it('binds a key with its modifier, and waits through a bare modifier', () => {
        h = render();
        startCapture(h, 'Undo');
        h.press('Shift', { shiftKey: true });
        expect(h.change('Undo').textContent?.trim()).toBe('Cancel');
        h.press('Z', { shiftKey: true });
        expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_UNDO)).toEqual(['shift+z']);
        expect(h.row('Undo').textContent).toContain('Keyboard: Shift + Z');
    });

    it('binds Sprint to a lone Shift — a held action is one key held', () => {
        h = render();
        startCapture(h, 'Sprint (hold)');
        h.press('k');
        expect(h.bindings.keysFor(INPUT_ACTIONS.SPRINT)).toEqual(['k']);

        startCapture(h, 'Sprint (hold)');
        h.press('Shift', { shiftKey: true });
        expect(h.bindings.keysFor(INPUT_ACTIONS.SPRINT)).toEqual(['shift']);
        expect(h.notice()).toBe('Sprint (hold) is now Shift.');
        expect(h.change('Sprint (hold)').textContent?.trim()).toBe('Change');
    });

    it('binds Sprint to the bare key, never a chord, and refuses Ctrl/Alt/Meta alone', () => {
        h = render();
        startCapture(h, 'Sprint (hold)');
        // Ctrl held under WASD is the browser's (Ctrl+W closes the tab).
        h.press('Control', { ctrlKey: true });
        expect(h.notice()).toContain("Control can't be used");
        expect(h.change('Sprint (hold)').textContent?.trim()).toBe('Cancel');
        h.press('Alt', { altKey: true });
        expect(h.notice()).toContain("Alt can't be used");
        // A modified press binds its key alone: Ctrl+K held is K held.
        h.press('k', { ctrlKey: true });
        expect(h.bindings.keysFor(INPUT_ACTIONS.SPRINT)).toEqual(['k']);
    });

    it('refuses the home view key for Sprint because the room uses it to try 3D again', () => {
        h = render();
        const before = h.bindings.keysFor(INPUT_ACTIONS.SPRINT);
        const viewKey = h.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0];
        startCapture(h, 'Sprint (hold)');
        h.press(viewKey);
        expect(h.bindings.keysFor(INPUT_ACTIONS.SPRINT)).toEqual(before);
        expect(h.notice()).toContain(`${viewKey.toUpperCase()} is already Try the 3D view again in Home plot`);
        expect(h.change('Sprint (hold)').textContent?.trim()).toBe('Cancel');
        expect(findBindingConflict(h.bindings.bindings(), INPUT_ACTIONS.SPRINT, { key: viewKey })).toEqual({
            action: INPUT_ACTIONS.HOME_VIEW_3D,
            group: 'plot',
        });
        expect(findBindingConflict(h.bindings.bindings(), INPUT_ACTIONS.SPRINT, { button: LibGamepadButton.L3 })).toEqual({
            action: INPUT_ACTIONS.HOME_VIEW_3D,
            group: 'plot',
        });
    });

    it('checks Sprint against the plot, where it is live beside the house verbs', () => {
        const map = { ...DEFAULT_INPUT_BINDINGS };
        expect(findBindingConflict(map, INPUT_ACTIONS.SPRINT, { key: 'e' })).toEqual({
            action: INPUT_ACTIONS.HOME_INTERACT,
            group: 'plot',
        });
        expect(findBindingConflict(map, INPUT_ACTIONS.HOME_RESIDENTS, { key: 'Shift' })).toEqual({
            action: INPUT_ACTIONS.SPRINT,
            group: 'plot',
        });
        // The pond does not walk, so Sprint's B is no business of Leave's.
        expect(findBindingConflict(map, INPUT_ACTIONS.SPRINT, { button: LibGamepadButton.B })).toBeNull();
    });

    it('refuses a key another action on the same surface uses, and says which', () => {
        h = render();
        startCapture(h, 'Rotate');
        h.press('h');
        expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['r']);
        expect(h.notice()).toContain('H is already Next room in Home editor');
        // Still capturing: the next press is the next try.
        expect(h.change('Rotate').textContent?.trim()).toBe('Cancel');
        h.press('k');
        expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['k']);
    });

    it('lets a key another SURFACE uses through — the pond is not the editor', () => {
        h = render();
        startCapture(h, 'Rotate');
        // Space is Strike's (fishing) and Interact's (plot), neither of
        // which is live in the editor.
        h.press(' ');
        expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['space']);
    });

    describe('the lake\'s Cheer (doc 108 §4)', () => {
        const balance = BALANCE as { sharedPier: boolean };
        const shipped = balance.sharedPier;
        afterEach(() => void (balance.sharedPier = shipped));

        it('is listed under Fishing with its key and button, remaps, and keeps them from Strike', () => {
            balance.sharedPier = true;
            h = render();
            const row = h.row('Cheer for a rare catch').textContent ?? '';
            expect(row).toContain('Keyboard: H');
            expect(row).toContain('Controller: Y button');
            startCapture(h, 'Strike');
            h.press('h');
            expect(h.notice()).toContain('Cheer for a rare catch');
            expect(h.bindings.keysFor(INPUT_ACTIONS.FISHING_STRIKE)).toEqual(['space', 'e']);
            h.press('Escape');
            startCapture(h, 'Cheer for a rare catch');
            h.press('k');
            expect(h.bindings.keysFor(INPUT_ACTIONS.FISHING_CHEER)).toEqual(['k']);
        });

        it('is not listed while the shared pier is off, and holds no key then', () => {
            balance.sharedPier = false;
            h = render();
            expect(h.el.textContent).not.toContain('Cheer for a rare catch');
            startCapture(h, 'Strike');
            h.press('h');
            expect(h.bindings.keysFor(INPUT_ACTIONS.FISHING_STRIKE)).toEqual(['h']);
            startCapture(h, 'Strike');
            h.pad(LibGamepadButton.Y);
            expect(h.bindings.buttonsFor(INPUT_ACTIONS.FISHING_STRIKE)).toEqual([LibGamepadButton.Y]);
        });
    });

    it('cancels on Escape without closing the dialog or changing anything', () => {
        h = render();
        startCapture(h, 'Rotate');
        const escape = h.press('Escape');
        expect(escape.defaultPrevented).toBe(true);
        expect(h.close).not.toHaveBeenCalled();
        expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['r']);
        expect(h.change('Rotate').textContent?.trim()).toBe('Change');
        expect(h.notice()).toBe('Rotate was not changed.');
    });

    it('leaves Tab alone, so a capture is never a keyboard trap', () => {
        h = render();
        startCapture(h, 'Rotate');
        const tab = h.press('Tab');
        expect(tab.defaultPrevented).toBe(false);
        expect(h.change('Rotate').textContent?.trim()).toBe('Change');
        expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['r']);
    });

    it('cancels from the row button — the way out for a mouse or a finger', () => {
        h = render();
        startCapture(h, 'Rotate');
        h.change('Rotate').click();
        h.fixture.detectChanges();
        expect(h.change('Rotate').textContent?.trim()).toBe('Change');
        h.pad(LibGamepadButton.LB);
        expect(h.bindings.buttonsFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual([LibGamepadButton.X]);
    });

    it('saves a captured pad button, including A, without clicking anything', () => {
        h = render();
        startCapture(h, 'Talk or use a door');
        h.pad(LibGamepadButton.LB);
        expect(h.bindings.buttonsFor(INPUT_ACTIONS.HOME_INTERACT)).toEqual([LibGamepadButton.LB]);
        expect(h.bindings.actionForButton(LibGamepadButton.LB, PLOT_ACTIONS)).toBe(INPUT_ACTIONS.HOME_INTERACT);
        expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_INTERACT)).toEqual(['e', 'space']);
        expect(h.row('Talk or use a door').textContent).toContain('Controller: Left bumper (LB)');

        // A is the dialog's own "click" — during a capture it is a binding,
        // and the focused Change must not be pressed by it.
        startCapture(h, 'Strike');
        h.pad(LibGamepadButton.X);
        expect(h.bindings.buttonsFor(INPUT_ACTIONS.FISHING_STRIKE)).toEqual([LibGamepadButton.X]);
        startCapture(h, 'Strike');
        h.pad(LibGamepadButton.A);
        expect(h.bindings.buttonsFor(INPUT_ACTIONS.FISHING_STRIKE)).toEqual([LibGamepadButton.A]);
        expect(h.change('Strike').textContent?.trim()).toBe('Change');
    });

    it('cancels on B, and refuses a pad button the surface already uses', () => {
        h = render();
        startCapture(h, 'Rotate');
        h.pad(LibGamepadButton.B);
        expect(h.change('Rotate').textContent?.trim()).toBe('Change');
        expect(h.close).not.toHaveBeenCalled();
        expect(h.bindings.buttonsFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual([LibGamepadButton.X]);

        startCapture(h, 'Rotate');
        h.pad(LibGamepadButton.Y);
        expect(h.bindings.buttonsFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual([LibGamepadButton.X]);
        expect(h.notice()).toContain('Y button is already Next room in Home editor');
    });

    it('lets a shipped overlap be put back — Y both opens the editor and walks its rooms', () => {
        const map = { ...DEFAULT_INPUT_BINDINGS };
        const route = { button: LibGamepadButton.Y };
        expect(findBindingConflict(map, INPUT_ACTIONS.HOME_EDITOR, route)).toBeNull();
        expect(findBindingConflict(map, INPUT_ACTIONS.HOME_ROTATE, route)).toEqual({
            action: INPUT_ACTIONS.HOME_ROOM_NEXT,
            group: 'homeEditor',
        });
        // The tab and page pairs are one surface.
        expect(
            findBindingConflict(map, INPUT_ACTIONS.DIALOG_PAGE_NEXT, { key: 'E' }),
        ).toEqual({ action: INPUT_ACTIONS.DIALOG_TAB_NEXT, group: 'dialogs' });
    });

    it('checks the report shortcut against every surface, both ways', () => {
        h = render();
        const report = h.row('Report a bug').textContent ?? '';
        expect(report).toContain('Keyboard: F8');
        expect(report).toContain('Controller: Select');

        const map = { ...DEFAULT_INPUT_BINDINGS };
        // A global action collides with any surface's route…
        expect(findBindingConflict(map, INPUT_ACTIONS.ISSUE_REPORT, { key: 'E' })).toEqual({
            action: INPUT_ACTIONS.HOME_INTERACT,
            group: 'plot',
        });
        // …and a surface's action with the global one, named as such.
        expect(findBindingConflict(map, INPUT_ACTIONS.HOME_ROTATE, { key: 'F8' })).toEqual({
            action: INPUT_ACTIONS.ISSUE_REPORT,
            group: 'global',
        });
        // SELECT is shared with home-editor undo by design (the shell's
        // ownership guard decides who acts), so it can always be put back.
        const select = { button: LibGamepadButton.SELECT };
        expect(findBindingConflict(map, INPUT_ACTIONS.ISSUE_REPORT, select)).toBeNull();
        expect(findBindingConflict(map, INPUT_ACTIONS.HOME_UNDO, select)).toBeNull();
        // R3 is the editor's Free toggle (doc 73 §6) and the 3D camera's
        // recentre (ticket #1583, doc 56 §4), so the global shortcut may not
        // take it; the editor's own group is the first to say so. The two
        // share it by design (the docked editor gives it to the camera), so
        // either can always be put back. LB likewise is the pane tabs'.
        expect(findBindingConflict(map, INPUT_ACTIONS.ISSUE_REPORT, { button: LibGamepadButton.R3 })).toEqual({
            action: INPUT_ACTIONS.HOME_FREE,
            group: 'homeEditor',
        });
        expect(findBindingConflict(map, INPUT_ACTIONS.HOME_FREE, { button: LibGamepadButton.R3 })).toBeNull();
        expect(findBindingConflict(map, INPUT_ACTIONS.HOME_CAMERA_RECENTRE, { button: LibGamepadButton.R3 })).toBeNull();
        expect(findBindingConflict(map, INPUT_ACTIONS.HOME_ROTATE, { button: LibGamepadButton.LB })).toEqual({
            action: INPUT_ACTIONS.DIALOG_TAB_PREV,
            group: 'home3d',
        });
    });

    it("lists the home's 3D view key only while its feature is on (ticket #1583)", () => {
        h = render([{ provide: Home3dOverlayService, useValue: { enabled: () => false } }]);
        expect(h.el.textContent).not.toContain('Try the 3D view again');
        // …and its camera, section and all.
        expect(h.el.textContent).not.toContain('3D camera');
        expect(h.el.textContent).not.toContain('Home in 3D');
        h.fixture.destroy();
        (h.fixture.nativeElement as HTMLElement).remove();
        TestBed.resetTestingModule();
        h = render();
        const row = h.row('Try the 3D view again').textContent ?? '';
        expect(row).toContain(`Keyboard: ${h.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0].toUpperCase()}`);
        expect(row).toContain('(L3)');
        const names = [...h.el.querySelectorAll('.action-name')].map(n => n.textContent?.trim());
        expect(names).toHaveLength(LISTED);
    });

    it('"Reset" restores one action and hands focus back to its row', () => {
        h = render();
        expect(h.reset('Rotate').disabled).toBe(true);
        startCapture(h, 'Rotate');
        h.press('k');
        startCapture(h, 'Undo');
        h.press('u');
        expect(h.reset('Rotate').disabled).toBe(false);

        h.reset('Rotate').click();
        h.fixture.detectChanges();

        expect(h.bindings.binding(INPUT_ACTIONS.HOME_ROTATE)).toEqual(
            DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.HOME_ROTATE],
        );
        expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_UNDO)).toEqual(['u']);
        expect(h.reset('Rotate').disabled).toBe(true);
        expect(document.activeElement).toBe(h.change('Rotate'));
        expect(h.notice()).toBe('Rotate is back to its default.');
    });

    it('"Reset all" asks first, and only a yes restores every default', async () => {
        h = render();
        const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm');
        startCapture(h, 'Rotate');
        h.press('k');
        startCapture(h, 'Next page');
        h.pad(LibGamepadButton.RB);
        // RB is Next tab's: refused. SELECT is free.
        h.pad(LibGamepadButton.SELECT);
        expect(h.bindings.customized()).toBe(true);
        const resetAll = [...h.el.querySelectorAll<HTMLButtonElement>('.actions button')][0];

        confirm.mockResolvedValueOnce(false);
        resetAll.click();
        await confirm.mock.results.at(-1)!.value;
        await Promise.resolve();
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ defaultTo: 'cancel' }));
        expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['k']);

        confirm.mockResolvedValueOnce(true);
        resetAll.click();
        await vi.waitFor(() => expect(h!.bindings.customized()).toBe(false));
        h.fixture.detectChanges();
        expect(h.bindings.bindings()).toEqual(DEFAULT_INPUT_BINDINGS);
        expect(resetAll.disabled).toBe(true);
        expect(document.activeElement).toBe(h.el.querySelector('.binding-actions button'));
        expect(h.notice()).toBe('All controls are back to their defaults.');
    });

    it('persists a remap made here across a new service instance (a reload)', () => {
        h = render();
        startCapture(h, 'Rotate');
        h.press('k');
        startCapture(h, 'Leave the lake');
        h.pad(LibGamepadButton.L3);
        h.fixture.destroy();
        (h.fixture.nativeElement as HTMLElement).remove();
        h = undefined;

        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        const reloaded = TestBed.inject(InputBindingsService);
        const expected: Partial<Record<InputAction, unknown>> = {
            [INPUT_ACTIONS.HOME_ROTATE]: { keys: ['k'], buttons: [LibGamepadButton.X] },
            [INPUT_ACTIONS.FISHING_LEAVE]: { keys: ['escape'], buttons: [LibGamepadButton.L3] },
        };
        for (const [action, binding] of Object.entries(expected)) {
            expect(reloaded.binding(action as InputAction)).toEqual(binding);
        }
        expect(reloaded.actionFor(keydown('k'), HOME_EDITOR_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_ROTATE,
        );
    });

    it('lets go of the pad when it closes mid-capture', () => {
        h = render();
        const unregister = vi.spyOn(h.gamepad, 'unregisterAction');
        startCapture(h, 'Rotate');
        h.fixture.destroy();
        (h.fixture.nativeElement as HTMLElement).remove();
        h = undefined;
        expect(unregister).toHaveBeenCalledWith('controlsCapture');
    });
    /**
     * The home editor's Controls button, `?` and START open this dialog AT
     * the home's section (owner playtest 2026-10-07: the controls belong
     * "in an options menu", not on the editor).
     */
    describe('opened from the home editor', () => {
        it('puts focus on the first row of the section it was asked for, and scrolls it into view', async () => {
            const scrolled = vi.fn();
            const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
            HTMLElement.prototype.scrollIntoView = function (this: HTMLElement, arg?: boolean | ScrollIntoViewOptions) {
                scrolled(this, arg);
            };
            try {
                for (const [section, title] of [['homeEditor', 'Home editor'], ['home3d', 'Home in 3D']] as const) {
                    h = render([{ provide: DIALOG_DATA, useValue: { section } }]);
                    await h.fixture.whenStable();
                    const group = h.el.querySelector<HTMLElement>(`section[data-group="${section}"]`)!;
                    expect(group.querySelector('.group-title')?.textContent?.trim()).toBe(title);
                    expect(scrolled).toHaveBeenLastCalledWith(group, { block: 'start' });
                    const first = group.querySelector('.binding-actions button');
                    expect(document.activeElement).toBe(first);
                    h.fixture.destroy();
                    (h.fixture.nativeElement as HTMLElement).remove();
                    h = undefined;
                    TestBed.resetTestingModule();
                }
            } finally {
                // Put back exactly what was there. jsdom has no
                // scrollIntoView, and writing the absent one back would leave
                // an own `undefined` that shadows any later polyfill.
                if (original) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
                else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
            }
        });

        it('opens at the top, on its first row, when the section is not listed (3D off)', async () => {
            h = render([
                { provide: DIALOG_DATA, useValue: { section: 'home3d' } },
                { provide: Home3dOverlayService, useValue: { enabled: () => false } },
            ]);
            await h.fixture.whenStable();
            expect(document.activeElement).toBe(h.el.querySelector('.binding-actions button'));
        });

        it('says what the editor is for, and its touch and pointer routes, above the rows', () => {
            h = render();
            const intro = (section: string) =>
                [...h!.el.querySelectorAll(`section[data-group="${section}"] > .hint`)].map(p => p.textContent?.trim());
            expect(intro('homeEditor')).toEqual(
                expect.arrayContaining([enText('story.home.editor.how'), enText('story.controls.intro.homeTouch')]),
            );
            expect(intro('home3d')).toEqual(expect.arrayContaining([enText('story.controls.intro.home3d')]));
        });

        it('says how the pointer walks and turns in a dungeon, above its rows (#4540)', () => {
            h = render();
            const intro = [...h.el.querySelectorAll('section[data-group="dungeon"] > .hint')].map(p => p.textContent?.trim());
            expect(intro).toEqual(expect.arrayContaining([enText('story.controls.intro.dungeon')]));
        });

        it('says how to rest with the buttons in hand: the deck\'s on touch, Space and a pad\'s elsewhere (player report 2026-12-27)', () => {
            h = render();
            const device = TestBed.inject(InputDeviceService);
            const intro = () => {
                h!.fixture.detectChanges();
                return [...h!.el.querySelectorAll('section[data-group="dungeon"] > .hint')].map(p => p.textContent?.trim());
            };
            const elsewhere = enText('story.controls.intro.dungeonWait');
            const onTouch = (sprint: string) =>
                enText('story.controls.intro.dungeonWaitTouch').replace('{{sprint}}', sprint).replace('{{attack}}', 'Ⓐ');
            for (const other of ['keyboard', 'gamepad'] as const) {
                device.use(other);
                expect(intro(), other).toContain(elsewhere);
                expect(intro(), other).not.toContain(onTouch('Ⓑ'));
            }
            device.use('touch');
            expect(intro()).toContain(onTouch('Ⓑ'));
            expect(intro()).not.toContain(elsewhere);
            // The deck plays as a pad, so a Sprint moved to Ⓨ is Ⓨ on the deck too.
            h.bindings.setBinding(INPUT_ACTIONS.SPRINT, { buttons: [LibGamepadButton.Y] });
            expect(intro()).toContain(onTouch('Ⓨ'));
        });

        it("lists the editor's own Controls action: ? and START, remappable", () => {
            h = render();
            const row = h.row(enText('story.controls.action.homeControls')).textContent ?? '';
            expect(row).toContain('Keyboard: ?');
            expect(row).toContain(enText('story.controls.pad.start'));
            expect(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.HOME_CONTROLS]).toEqual({ keys: ['?'], buttons: [LibGamepadButton.START] });
            // START was Done's; Done keeps its named button and B, and no
            // pad button collides on the editor's surfaces.
            expect(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.HOME_DONE].buttons).toEqual([]);
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.HOME_CONTROLS, { button: LibGamepadButton.START })).toBeNull();
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.HOME_CONTROLS, { key: '?' })).toBeNull();
        });

        it('lists Put away under the editor: Delete, no pad button, checked on both home surfaces', () => {
            h = render();
            const name = enText('story.controls.action.homePutAway');
            const row = h.row(name).textContent ?? '';
            expect(row).toContain(enText('story.controls.keyboard').replace('{{keys}}', enText('story.controls.key.delete')));
            expect(row).toContain(
                enText('story.controls.controller').replace('{{buttons}}', enText('story.controls.none')),
            );
            expect(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.HOME_PUT_AWAY]).toEqual({ keys: ['delete'], buttons: [] });
            // Live in the 2D editor and in the docked 3D one alike.
            for (const id of ['homeEditor', 'home3d'] as const) {
                expect(INPUT_ACTION_GROUPS.find(group => group.id === id)!.actions).toContain(INPUT_ACTIONS.HOME_PUT_AWAY);
            }
            // The shipped map has no overlap on Delete, both ways round.
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.HOME_PUT_AWAY, { key: 'Delete' })).toBeNull();
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.HOME_ROTATE, { key: 'Delete' })).toEqual({
                action: INPUT_ACTIONS.HOME_PUT_AWAY,
                group: 'homeEditor',
            });
            expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.HOME_CAMERA_RECENTRE, { key: 'Delete' })).toEqual({
                action: INPUT_ACTIONS.HOME_PUT_AWAY,
                group: 'home3d',
            });

            // A key the editor already answers to is refused by name …
            startCapture(h, name);
            h.press('r');
            expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_PUT_AWAY)).toEqual(['delete']);
            expect(h.notice()).toContain(enText('story.controls.action.homeRotate'));
            // … and so is the 3D camera's, which is live beside the docked editor …
            h.press('c');
            expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_PUT_AWAY)).toEqual(['delete']);
            expect(h.notice()).toContain(enText('story.controls.action.homeCameraRecentre'));
            // … as is a pad button the editor holds; a free key goes straight in.
            h.pad(LibGamepadButton.A);
            expect(h.bindings.buttonsFor(INPUT_ACTIONS.HOME_PUT_AWAY)).toEqual([]);
            expect(h.notice()).toContain(enText('story.controls.action.homeSelectPlace'));
            h.press('k');
            expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_PUT_AWAY)).toEqual(['k']);
        });

        it('lists Done with no controller button by default, rather than leaving it out', () => {
            h = render();
            const row = h.row(enText('story.controls.action.homeDone'));
            expect(row.textContent).toContain(
                enText('story.controls.controller').replace('{{buttons}}', enText('story.controls.none')),
            );
            // …and it is a real row a player can bind. Every pad button is
            // spoken for in the 3D editor, so a pad button is refused BY NAME
            // until the player frees one; a free key goes straight in.
            startCapture(h, enText('story.controls.action.homeDone'));
            h.pad(LibGamepadButton.R3);
            expect(h.bindings.buttonsFor(INPUT_ACTIONS.HOME_DONE)).toEqual([]);
            // R3 is the editor's Free toggle (doc 73 §6) and, in 3D, the camera's
            // recentre; the editor's own group is checked first.
            expect(h.notice()).toContain(enText('story.controls.action.homeFree'));
            h.press('k');
            expect(h.bindings.keysFor(INPUT_ACTIONS.HOME_DONE)).toEqual(['k']);
        });

        it('is opened with the section as data and CDK autofocus off', () => {
            const openDialog = vi.fn();
            openControlsDialog({ openDialog } as unknown as DialogService, 'home3d');
            expect(openDialog).toHaveBeenCalledWith(CONTROLS_DIALOG, { data: { section: 'home3d' }, autoFocus: false });
            expect(ControlsDialogComponent.dialogKey).toBe(CONTROLS_DIALOG);
        });
    });
});
