import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../../testing/en-pack';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HUD_EM_DESIGN_PX } from '../../../../core/services/ui-settings/hud-piece-prefs';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { HudArrangeService } from '../../services/hud-arrange/hud-arrange.service';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { HudArrangeModeComponent } from './hud-arrange-mode.component';
import type { HudArranger, HudArrangeView } from './hud-arranger';
import { layoutHud, type HudLayoutInput } from './hud-layout';

/**
 * The arrange mode by every input (doc 116 §7), over the real rules and the
 * real store. The HUD's boxes are 1920x1080's; what the browser makes of them
 * is `e2e/tests/hud-piece-sizes.spec.ts`.
 */
const box = (left: number, top: number, right: number, bottom: number): NoticeRect => ({ left, top, right, bottom });
const PIECES: HudLayoutInput['pieces'] = {
    'move-bar': { usual: box(477, 908, 1904, 1064) },
    vitals: { usual: box(573, 16, 847, 113) },
    minimap: { usual: box(1554, 16, 1904, 224), least: { width: 240, height: 120 }, keepsShape: true },
    party: { usual: box(16, 16, 381, 715) },
    log: { usual: box(16, 732, 318, 1064), fixed: true },
    requests: { usual: box(1584, 232, 1904, 396), least: { width: 240, height: 48 }, fullHeight: 164 },
};

describe('HudArrangeModeComponent (doc 116 §7)', () => {
    let host: HTMLElement;
    const room = signal(true);
    const carry = vi.fn();

    function open() {
        localStorage.clear();
        room.set(true);
        carry.mockClear();
        const mode = { close: vi.fn(), on: signal(true) };
        TestBed.configureTestingModule({
            providers: [
                { provide: HudArrangeService, useValue: mode },
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: PhoneLayoutService, useValue: { hudArrangeable: room, box: signal({ width: 1920, height: 1080 }) } },
            ],
        });
        const ui = TestBed.inject(UiSettingsService);
        const view = computed((): HudArrangeView | null => {
            if (!room()) return null;
            const pieces = { ...PIECES };
            for (const id of ['minimap', 'requests'] as const) {
                const { place, widthEm, heightEm } = ui.hudPiece(id) ?? {};
                const { usual } = PIECES[id]!;
                const width = widthEm === undefined ? usual.right - usual.left : widthEm * HUD_EM_DESIGN_PX;
                const height = heightEm === undefined ? usual.bottom - usual.top : heightEm * HUD_EM_DESIGN_PX;
                pieces[id] = { ...PIECES[id]!, place, size: widthEm ?? heightEm ? { width, height } : undefined, ...(heightEm === undefined ? {} : { fullHeight: undefined }) };
            }
            for (const id of ['vitals', 'move-bar'] as const) pieces[id] = { ...PIECES[id]!, place: ui.hudPiece(id)?.place };
            const layout = ui.chatLayout();
            if (layout) {
                const size = { width: layout.widthEm * 36, height: layout.heightEm * 36 };
                const [left, top] = [layout.x * (1920 - size.width), layout.y * (1080 - size.height)];
                pieces.log = { usual: box(left, top, left + size.width, top + size.height) };
            }
            for (const id of ['requests', 'minimap', 'log'] as const) pieces[id] = { ...pieces[id]!, hidden: ui.hudHidden(id) };
            const input = { box: { width: 1920, height: 1080 }, edges: { left: 16, top: 16, right: 16, bottom: 16 }, middle: box(780, 241, 1140, 601), pieces };
            const log = {
                frame: { viewport: { width: 1920, height: 1080 }, insets: { left: 0, top: 0, right: 0, bottom: 0 }, emPx: 36, minSize: { width: 162, height: 162 } },
                left: 0, top: 0, scale: 1, head: 0, usual: { width: 302, height: 332 }, opensTo: null, line: false, onBar: null,
            };
            return { input, ...layoutHud(input), requestsWant: 164, mapRise: 0.5, realPx: 1, partyFolded: false, moves: { width: 1002, least: 300, most: 1002 }, log, hidden: (['requests', 'minimap', 'log'] as const).filter(id => ui.hudHidden(id)), hiddenMoves: ui.hudHidden('move-bar') ? 1002 : null };
        });
        const fixture = TestBed.createComponent(HudArrangeModeComponent);
        fixture.componentRef.setInput('arranger', { view, carry } as unknown as HudArranger);
        document.body.append(fixture.nativeElement);
        fixture.detectChanges();
        TestBed.tick();
        host = fixture.nativeElement as HTMLElement;
        return { fixture, ui, mode, view, settle: () => { fixture.detectChanges(); TestBed.tick(); } };
    }
    afterEach(() => {
        host.remove();
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
        localStorage.clear();
    });

    const el = <T extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<T>(selector)!;
    const grab = (id: string) => el<HTMLButtonElement>(`[data-piece="${id}"] .grab`);
    const act = (name: string) => el<HTMLButtonElement>(`[data-action="${name}"]`);
    const press = (key: string, init: KeyboardEventInit = {}) =>
        (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
    const off = (button: HTMLElement) => button.getAttribute('aria-disabled') === 'true';
    const pointer = (target: HTMLElement, type: string, x: number, y: number) =>
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, isPrimary: true, clientX: x, clientY: y }));

    it('starts on the map, holds the keys and the pad, and gives them back', () => {
        const { fixture } = open();
        const dialogs = TestBed.inject(DialogService);
        expect(document.activeElement).toBe(grab('minimap'));
        expect(grab('minimap').getAttribute('aria-label')).toBe('Minimap');
        expect(dialogs.hasOpenDialogs()).toBe(true);
        expect([act('put-back'), act('undo'), act('reset-all')].every(off)).toBe(true);
        fixture.destroy();
        expect(dialogs.hasOpenDialogs()).toBe(false);
        expect(press('ArrowLeft'), 'the game\'s again').toBe(true);
    });

    it('says in one line how the piece is moved by what the player has in hand', () => {
        const { settle } = open();
        const how = () => el('.how').textContent?.trim();
        expect(how()).toBe('Arrow keys move the piece.');
        TestBed.inject(InputDeviceService).use('gamepad');
        settle();
        expect(how()).toBe('Press the piece, then use the d-pad.');
        expect(document.getElementById(grab('minimap').getAttribute('aria-describedby')!)?.textContent, 'a screen reader has both with the frame').toContain('arrow keys');
    });

    it('drags a piece with a shadow where it lands, keeps it on release, and undoes it', () => {
        const { ui, settle } = open();
        pointer(grab('minimap'), 'pointerdown', 1700, 100);
        pointer(grab('minimap'), 'pointermove', 700, 700);
        settle();
        const shadow = el('.shadow');
        expect(Number.parseFloat(shadow.style.left)).toBeCloseTo(554, 0);
        expect(Number.parseFloat(shadow.style.top)).toBeCloseTo(616, 0);
        expect(el('[data-piece="minimap"]').style.left).toBe('554px');
        expect(carry).toHaveBeenLastCalledWith('minimap', { dx: -1000, dy: 600 });
        expect(ui.hudPiece('minimap'), 'nothing is kept yet').toBeUndefined();

        pointer(grab('minimap'), 'pointerup', 700, 700);
        settle();
        expect(carry).toHaveBeenLastCalledWith('minimap', null);
        expect(el('.shadow')).toBeNull();
        expect(ui.hudPiece('minimap')?.place).toMatchObject({ x: 'left', y: 'bottom' });
        expect(grab('minimap').getAttribute('aria-label')).toBe('Minimap, changed');
        expect(el('[data-piece="minimap"] .dot')).not.toBeNull();
        expect(el('[role="status"]').textContent).toBe('Minimap: Bottom.');
        act('undo').click();
        settle();
        expect(ui.hudPieces()).toEqual({});
        expect(off(act('undo'))).toBe(true);
    });

    it('a press without a drag picks the piece and no more', () => {
        const { ui, settle } = open();
        pointer(grab('requests'), 'pointerdown', 1700, 300);
        pointer(grab('requests'), 'pointerup', 1700, 300);
        grab('requests').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        settle();
        expect(grab('requests').getAttribute('aria-pressed')).toBe('false');
        expect(grab('requests').getAttribute('aria-current')).toBe('true');
        expect(document.activeElement).toBe(grab('requests'));
        expect(ui.hudPieces()).toEqual({});
    });

    it('sizes a piece by its corner, away from the edge it stands at', () => {
        const { ui, settle } = open();
        const corner = el('[data-piece="minimap"] .corner');
        expect(corner.classList.contains('left')).toBe(true);
        pointer(corner, 'pointerdown', 1554, 224);
        pointer(corner, 'pointermove', 1454, 224);
        settle();
        expect(Number.parseFloat(el('.shadow').style.width)).toBeCloseTo(450, 0);
        pointer(corner, 'pointerup', 1454, 224);
        expect(ui.hudPiece('minimap')).toEqual({ widthEm: 12.5 });
    });

    it('moves by the arrows and sizes by − and +, a run of one being one change to undo', () => {
        const { ui, settle } = open();
        for (let i = 0; i < 3; i++) {
            press('ArrowDown', { shiftKey: true });
            settle();
        }
        const { place } = ui.hudPiece('minimap')!;
        expect(place).toBeDefined();
        press('-');
        press('-');
        settle();
        expect(ui.hudPiece('minimap')?.widthEm).toBeCloseTo((350 - 48) / 36, 2);
        act('undo').click();
        expect(ui.hudPiece('minimap')).toEqual({ place });
        act('undo').click();
        expect(ui.hudPieces()).toEqual({});
    });

    it('takes a piece past what is in its way when the arrow is pressed on', () => {
        const { ui, view, settle } = open();
        let least = 1554;
        for (let i = 0; i < 40; i++) {
            press('ArrowLeft', { shiftKey: true });
            settle();
            least = Math.min(least, view()!.boxes.minimap!.left);
        }
        expect(ui.hudPiece('minimap')).toBeDefined();
        expect(least, 'left of the leader').toBeLessThan(780 - 350);
    });

    it('steps through the pieces by Q and E, LB and RB, and puts one back without the other', () => {
        const { fixture, ui, settle } = open();
        const place = { x: 'left', dxEm: 11, y: 'bottom', dyEm: 7 } as const;
        ui.setHudPieces({ minimap: { place }, requests: { widthEm: 10 }, 'move-bar': { widthEm: 20 } });
        press('e');
        settle();
        expect(document.activeElement).toBe(grab('requests'));
        act('put-back').click();
        expect(ui.hudPieces()).toEqual({ minimap: { place }, 'move-bar': { widthEm: 20 } });
        fixture.componentInstance.onPad('hudArrangePrev');
        settle();
        expect(document.activeElement).toBe(grab('minimap'));
        press('e');
        expect(document.activeElement).toBe(grab('requests'));
        act('reset-all').click();
        expect(ui.hudPieces()).toEqual({});
        act('undo').click();
        expect(ui.hudPieces()).toEqual({ minimap: { place }, 'move-bar': { widthEm: 20 } });
    });

    it('sends a piece to one of the nine places with one press', () => {
        const { ui, settle } = open();
        const right = el<HTMLButtonElement>('[data-place="right"]');
        expect(right.getAttribute('aria-label')).toBe('Right');
        expect(el('[data-place="top-right"]').getAttribute('aria-pressed')).toBe('true');
        right.click();
        settle();
        expect(right.getAttribute('aria-pressed')).toBe('true');
        expect(el('[role="status"]').textContent).toBe('Minimap: Right.');
        expect(ui.hudPiece('minimap')?.place).toMatchObject({ x: 'right', dxEm: 0 });
    });

    it('gives the requests a width and a height, and the map the one size', () => {
        const { ui, settle } = open();
        const axes = () => Array.from(host.querySelectorAll<HTMLElement>('.size'), each => each.getAttribute('aria-label'));
        expect(axes()).toEqual(['Size']);
        press('e');
        settle();
        expect(axes()).toEqual(['Width', 'Height']);
        const [less, more] = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-axis="height"] button'));
        expect(off(more), 'all of the list is there').toBe(true);
        less.click();
        settle();
        expect(ui.hudPiece('requests')).toEqual({ heightEm: expect.closeTo(140 / 36, 3) });
        expect(off(more)).toBe(false);
        more.click();
        expect(ui.hudPiece('requests')).toBeUndefined();
    });

    it('takes a piece in the hand by A, and B puts it back without finishing', () => {
        const { fixture, ui, mode, settle } = open();
        fixture.componentInstance.onPad('hudArrangeConfirm');
        settle();
        expect(grab('minimap').getAttribute('aria-pressed')).toBe('true');
        press('ArrowDown', { shiftKey: true });
        settle();
        expect(el('.shadow')).not.toBeNull();
        press('Escape');
        settle();
        expect([grab('minimap').getAttribute('aria-pressed'), ui.hudPieces(), el('.shadow')]).toEqual(['false', {}, null]);
        expect(mode.close).not.toHaveBeenCalled();
        fixture.componentInstance.onPad('hudArrangeBack');
        expect(mode.close).toHaveBeenCalledOnce();
    });

    it('finishes by Escape and by Done', () => {
        const { mode } = open();
        press('Escape');
        act('done').click();
        expect(mode.close).toHaveBeenCalledTimes(2);
    });

    it('says why it is off in a window too small, and keeps what was chosen', () => {
        const { ui, mode, settle } = open();
        ui.setHudPiece('minimap', { widthEm: 9 });
        room.set(false);
        settle();
        expect(el('.no-room').textContent).toContain('enough room');
        expect(host.querySelectorAll('.frame, .nine')).toHaveLength(0);
        expect(document.activeElement).toBe(act('done'));
        press('ArrowLeft');
        press('-');
        expect(ui.hudPieces()).toEqual({ minimap: { widthEm: 9 } });
        press('Escape');
        expect(mode.close).toHaveBeenCalled();
        room.set(true);
        settle();
        expect(host.querySelectorAll('.frame')).toHaveLength(6);
    });

    it('steps through every piece on the screen, round it from the top left, each with the sizes it has', () => {
        const { settle } = open();
        const seen: string[][] = [];
        for (let i = 0; i < 6; i++) {
            press('e');
            settle();
            const grabbed = document.activeElement as HTMLElement;
            const frame = grabbed.closest<HTMLElement>('.frame')!;
            const axes = Array.from(host.querySelectorAll<HTMLElement>('.size'), each => each.getAttribute('aria-label')!);
            expect(frame.querySelector('.corner') !== null, 'a corner to drag').toBe(axes.length > 0);
            seen.push([grabbed.getAttribute('aria-label')!, ...axes]);
        }
        expect(seen).toEqual([
            ['Requests', 'Width', 'Height'], ['Moves and items bar', 'Width'], ['Log', 'Width', 'Height'],
            ['Party panel', 'Width'], ['HP and Belly'], ['Minimap', 'Size'],
        ]);
    });

    it('moves the log in the chat\'s own layout, with the dot, Put back, Undo and Reset all of any piece', () => {
        const { ui, settle } = open();
        press('e');
        settle();
        press('e');
        settle();
        press('e');
        settle();
        expect(document.activeElement).toBe(grab('log'));
        el('[data-place="right"]').click();
        settle();
        expect(el('[role="status"]').textContent).toBe('Log: Right.');
        const right = ui.chatLayout();
        expect(right).toBeDefined();
        expect(ui.hudPieces()).toEqual({});
        expect(grab('log').getAttribute('aria-label')).toBe('Log, changed');
        act('put-back').click();
        settle();
        expect(ui.chatLayout()).toBeUndefined();
        act('undo').click();
        expect(ui.chatLayout()).toEqual(right);
        settle();
        act('reset-all').click();
        expect([ui.chatLayout(), ui.hudPieces()]).toEqual([undefined, {}]);
        act('undo').click();
        act('undo').click();
        expect(ui.chatLayout()).toBeUndefined();
    });

    it('hides the picked piece and leaves its outline to bring it back by, each one change to undo (doc 116 §10)', () => {
        const { ui, settle } = open();
        press('e');
        settle();
        expect(act('hide').textContent?.trim()).toBe('Hide');
        act('hide').click();
        settle();
        expect(ui.hudHidden('requests')).toBe(true);
        expect(el('[role="status"]').textContent).toBe('Requests: hidden.');
        expect(grab('requests').getAttribute('aria-label')).toBe('Requests, hidden');
        expect(el('[data-piece="requests"]').classList.contains('out')).toBe(true);
        expect(el('[data-piece="requests"] .tag').textContent).toBe('RequestsHidden');
        expect(el('[data-piece="requests"] .dot')).not.toBeNull();
        expect(act('hide').textContent?.trim()).toBe('Show');
        expect(off(act('reset-all'))).toBe(false);

        act('hide').click();
        settle();
        expect([ui.hudPieces(), el('[role="status"]').textContent]).toEqual([{}, 'Requests: shown again.']);
        act('undo').click();
        expect(ui.hudHidden('requests')).toBe(true);
        act('undo').click();
        expect(ui.hudPieces()).toEqual({});
    });

    it('hides the map by M\'s own choice and the log by Settings\' one, and the one reset brings all of it back', () => {
        const { ui, settle } = open();
        act('hide').click();
        settle();
        expect(ui.dungeonHudPrefs(false).minimap).toBe('hidden');
        press('e');
        settle();
        press('e');
        settle();
        expect(act('hide').textContent?.trim(), 'the bar itself stays').toBe('Hide moves');
        act('hide').click();
        settle();
        expect(el('[data-piece="move-bar"]').classList.contains('out')).toBe(false);
        expect(el('.frame.moves .tag').textContent).toBe('MovesHidden');
        expect([act('hide').textContent?.trim(), el('[role="status"]').textContent]).toEqual(['Show moves', 'Moves: hidden.']);
        press('e');
        settle();
        expect(document.getElementById(act('hide').getAttribute('aria-describedby')!)?.textContent).toBe('Hides the chat too, in town as well.');
        act('hide').click();
        settle();
        expect(ui.chatUi()).toBe('hide');
        const hidden = () => (['minimap', 'move-bar', 'log'] as const).filter(id => ui.hudHidden(id));
        expect(hidden()).toEqual(['minimap', 'move-bar', 'log']);

        act('reset-all').click();
        settle();
        expect([hidden(), off(act('reset-all'))]).toEqual([[], true]);
        act('undo').click();
        expect(hidden()).toEqual(['minimap', 'move-bar', 'log']);
        act('put-back').click();
        expect(hidden(), 'Put back shows the one').toEqual(['minimap', 'move-bar']);
    });

    it('never hides HP and Belly, and says so', () => {
        const { ui, settle } = open();
        press('q');
        settle();
        expect(document.activeElement).toBe(grab('vitals'));
        expect(off(act('hide'))).toBe(true);
        expect(document.getElementById(act('hide').getAttribute('aria-describedby')!)?.textContent).toBe('HP and Belly always stay in sight.');
        act('hide').click();
        expect(ui.hudPieces()).toEqual({});
    });

    it('takes the bar from place to place by one arrow, and offers only the places it can have', () => {
        const { ui, settle } = open();
        press('e');
        settle();
        press('e');
        settle();
        expect(document.activeElement).toBe(grab('move-bar'));
        const offered = () => Array.from(host.querySelectorAll<HTMLElement>('.nine button')).filter(each => !off(each)).map(each => each.dataset['place']);
        expect(offered(), 'the log is in its corner').toEqual(['bottom-right']);
        press('ArrowLeft');
        el('[data-place="bottom"]').click();
        expect(ui.hudPieces()).toEqual({});
        settle();
        expect(el('[role="status"]').textContent).toBe('There isn\'t enough room there: Moves and items bar.');

        ui.setChatLayout({ x: 1, y: 0.55, widthEm: 302 / 36, heightEm: 332 / 36 });
        settle();
        expect(offered()).toEqual(['bottom-left', 'bottom', 'bottom-right']);
        press('ArrowLeft');
        settle();
        expect(ui.hudPiece('move-bar')?.place?.x).toBe('middle');
        press('ArrowLeft');
        settle();
        expect(ui.hudPiece('move-bar')?.place?.x).toBe('left');
        expect(el('[role="status"]').textContent).toBe('Moves and items bar: Bottom left.');
        press('ArrowUp');
        press('ArrowRight');
        press('ArrowRight');
        settle();
        press('ArrowRight');
        settle();
        expect(ui.hudPiece('move-bar')).toBeUndefined();
    });
});
