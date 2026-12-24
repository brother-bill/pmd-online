import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadButton, LibGamepadInputDevice, LibGamepadService, type LibGamepadButtonEvent } from '@singularity/ngx-ui';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService, padGlyph, type InputDevice } from '../../../../core/services/input/input-device.service';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../config/balance.config';
import { noticeRectsIntersect, type NoticeRect } from '../../../lib/screen-notice/screen-notice-placement';
import { SCREEN_NOTICE_PAD_BUTTON, ScreenNoticeComponent } from './screen-notice.component';

/**
 * The one screen notice in a page: where it stands among the boxes that
 * wear data-screen-notice-avoid (the rule itself is
 * screen-notice-placement.spec.ts), what a screen reader hears, and every
 * way it goes. The step-down line's own words are the two views' specs.
 */

const LINE = 'This 3D view was running slowly, so Auto lowered the video quality to High.';

interface Rig {
    fixture: ComponentFixture<ScreenNoticeComponent>;
    el: HTMLElement;
    notices: ScreenNoticeService;
    panes: ReturnType<typeof signal<boolean>>;
    device: ReturnType<typeof signal<InputDevice>>;
    pad: Subject<LibGamepadButtonEvent>;
    registerAction: ReturnType<typeof vi.fn>;
    unregisterAction: ReturnType<typeof vi.fn>;
}

const added: HTMLElement[] = [];

/** A box in the page that the notice must avoid, at a fixed client rect. */
function obstacle(rect: NoticeRect): HTMLElement {
    const el = document.createElement('div');
    el.setAttribute('data-screen-notice-avoid', '');
    el.getBoundingClientRect = () => DOMRect.fromRect({ x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top });
    document.body.appendChild(el);
    added.push(el);
    return el;
}

function setViewport(width: number, height: number): void {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
}

async function setup(): Promise<Rig> {
    const panes = signal(false);
    const device = signal<InputDevice>('keyboard');
    const pad = new Subject<LibGamepadButtonEvent>();
    const registerAction = vi.fn();
    const unregisterAction = vi.fn();
    await TestBed.configureTestingModule({
        imports: [ScreenNoticeComponent],
        providers: [
            { provide: DialogService, useValue: { hasOpenPanes: panes } },
            { provide: InputDeviceService, useValue: { device, padGlyph: (button: number) => padGlyph(button, 'xbox') } },
            { provide: LibGamepadService, useValue: { registerAction, unregisterAction, buttonEvents: () => pad.asObservable() } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ScreenNoticeComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, notices: TestBed.inject(ScreenNoticeService), panes, device, pad, registerAction, unregisterAction };
}

/** Shows the line and gives its box a measured size. */
function showSized(rig: Rig, width: number, height: number): HTMLElement {
    rig.notices.show({ text: LINE, dismissLabel: 'OK' });
    rig.fixture.detectChanges();
    const box = rig.el.querySelector<HTMLElement>('.screen-notice')!;
    Object.defineProperty(box, 'offsetWidth', { configurable: true, value: width });
    Object.defineProperty(box, 'offsetHeight', { configurable: true, value: height });
    return box;
}

/** The notice's client box as placed. */
function placedBox(rig: Rig, width: number, height: number): NoticeRect {
    rig.fixture.componentInstance.place();
    rig.fixture.detectChanges();
    const at = rig.fixture.componentInstance.placement()!;
    expect(at.clear).toBe(true);
    const box = rig.el.querySelector<HTMLElement>('.screen-notice')!;
    expect(box.style.left).toBe(`${at.left}px`);
    expect(box.style.top).toBe(`${at.top}px`);
    expect(box.classList.contains('placed')).toBe(true);
    return { left: at.left, top: at.top, right: at.left + width, bottom: at.top + height };
}

describe('ScreenNoticeComponent', () => {
    let rig: Rig;
    const ownWidth = window.innerWidth;
    const ownHeight = window.innerHeight;

    beforeEach(async () => {
        rig = await setup();
    });

    afterEach(() => {
        for (const el of added.splice(0)) el.remove();
        rig.fixture.destroy();
        rig.fixture.nativeElement.remove();
        setViewport(ownWidth, ownHeight);
    });

    describe('placement', () => {
        it('desktop, chat open: stands clear of the open chat panel and its unread badge in the bottom left', () => {
            setViewport(1920, 1080);
            const chat = obstacle({ left: 12, top: 550, right: 1092, bottom: 1068 });
            const badge = obstacle({ left: 1078, top: 540, right: 1104, bottom: 566 });
            const tools = obstacle({ left: 20, top: 20, right: 540, bottom: 84 });
            const dock = obstacle({ left: 1700, top: 1000, right: 1900, bottom: 1064 });
            showSized(rig, 720, 84);
            const at = placedBox(rig, 720, 84);
            for (const el of [chat, badge, tools, dock]) {
                expect(noticeRectsIntersect(at, el.getBoundingClientRect())).toBe(false);
            }
        });

        it('desktop, chat closed: the bottom center, clear of the resting chat and the dock', () => {
            setViewport(1920, 1080);
            const resting = obstacle({ left: 12, top: 1010, right: 532, bottom: 1068 });
            const dock = obstacle({ left: 1700, top: 1000, right: 1900, bottom: 1064 });
            showSized(rig, 720, 84);
            const at = placedBox(rig, 720, 84);
            expect(at.left).toBe(600);
            for (const el of [resting, dock]) expect(noticeRectsIntersect(at, el.getBoundingClientRect())).toBe(false);
        });

        it('phone held upright: off the deck band and the docked chat, inside the screen', () => {
            setViewport(390, 844);
            const deck = obstacle({ left: 0, top: 267, right: 390, bottom: 844 });
            const chat = obstacle({ left: 12, top: 331, right: 378, bottom: 631 });
            const tools = obstacle({ left: 52, top: 6, right: 202, bottom: 38 });
            showSized(rig, 366, 70);
            const at = placedBox(rig, 366, 70);
            for (const el of [deck, chat, tools]) expect(noticeRectsIntersect(at, el.getBoundingClientRect())).toBe(false);
            expect(at.left).toBeGreaterThanOrEqual(0);
            expect(at.right).toBeLessThanOrEqual(390);
        });

        it('moves when the chat opens under it: the next frame measures again', () => {
            setViewport(1920, 1080);
            showSized(rig, 720, 84);
            const before = placedBox(rig, 720, 84);
            const chat = obstacle({ left: 12, top: 550, right: 1092, bottom: 1068 });
            expect(noticeRectsIntersect(before, chat.getBoundingClientRect())).toBe(true);
            const after = placedBox(rig, 720, 84);
            expect(noticeRectsIntersect(after, chat.getBoundingClientRect())).toBe(false);
        });

        it('never avoids itself, and skips a box that draws nothing', () => {
            setViewport(800, 600);
            obstacle({ left: 0, top: 0, right: 0, bottom: 0 });
            const box = showSized(rig, 300, 60);
            box.setAttribute('data-screen-notice-avoid', '');
            box.getBoundingClientRect = () => DOMRect.fromRect({ x: 250, y: 528, width: 300, height: 60 });
            const at = placedBox(rig, 300, 60);
            expect(at).toMatchObject({ left: 250, top: 528 });
        });
    });

    describe('what is said', () => {
        it('a polite status region that is always in the DOM, the line in it as it arrives, and the button described by it', () => {
            const region = rig.el.querySelector<HTMLElement>('[role="status"]')!;
            expect(region).not.toBeNull();
            expect(region.textContent!.trim()).toBe('');
            showSized(rig, 300, 60);
            expect(rig.el.querySelector('[role="status"]')).toBe(region);
            expect(region.textContent!.trim()).toBe(LINE);
            // The visible line is its twin, hidden so it is not read twice.
            expect(rig.el.querySelector('.screen-notice .text')!.getAttribute('aria-hidden')).toBe('true');
            const button = rig.el.querySelector<HTMLButtonElement>('.screen-notice button')!;
            expect(button.hasAttribute('libgamebtn')).toBe(true);
            expect(button.getAttribute('aria-describedby')).toBe(region.id);
            expect(button.textContent!.trim()).toBe('OK');
        });

        it('a standing notice once: back after a passing one, only its visible line has it', () => {
            const region = rig.el.querySelector<HTMLElement>('[role="status"]')!;
            rig.notices.show({ text: 'Standing.', dismissLabel: 'OK', stands: true });
            rig.fixture.detectChanges();
            expect(region.textContent!.trim()).toBe('Standing.');
            const passing = rig.notices.show({ text: 'Passing.', dismissLabel: 'OK' });
            rig.fixture.detectChanges();
            expect(region.textContent!.trim()).toBe('Passing.');
            passing.dismiss();
            rig.fixture.detectChanges();
            expect(region.textContent!.trim()).toBe('');
            const line = rig.el.querySelector<HTMLElement>('.screen-notice .text')!;
            expect(line.textContent!.trim()).toBe('Standing.');
            expect(line.hasAttribute('aria-hidden')).toBe(false);
            expect(rig.el.querySelector('.screen-notice button')!.getAttribute('aria-describedby')).toBe(line.id);
        });
    });

    describe('how it goes', () => {
        it('by itself, after its time', () => {
            vi.useFakeTimers();
            try {
                showSized(rig, 300, 60);
                vi.advanceTimersByTime(BALANCE.screenNotice.showMs);
                rig.fixture.detectChanges();
                expect(rig.el.querySelector('.screen-notice')).toBeNull();
            } finally {
                vi.useRealTimers();
            }
        });

        it('on its button', () => {
            showSized(rig, 300, 60);
            rig.el.querySelector<HTMLButtonElement>('.screen-notice button')!.click();
            rig.fixture.detectChanges();
            expect(rig.notices.current()).toBeNull();
            expect(rig.el.querySelector('.screen-notice')).toBeNull();
            expect(rig.el.querySelector('[role="status"]')!.textContent!.trim()).toBe('');
        });

        it('on Escape, heard on the window first, but not from a text field outside it', () => {
            const behind = vi.fn();
            window.addEventListener('keydown', behind);
            try {
                showSized(rig, 300, 60);
                const field = document.createElement('input');
                document.body.appendChild(field);
                added.push(field);
                field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
                expect(rig.notices.current(), 'the chat composer keeps its Escape').not.toBeNull();
                const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
                document.body.dispatchEvent(escape);
                expect(rig.notices.current()).toBeNull();
                expect(escape.defaultPrevented).toBe(true);
                expect(behind, 'the view under it never hears it').toHaveBeenCalledTimes(1);
            } finally {
                window.removeEventListener('keydown', behind);
            }
        });

        it('on the pad\'s START while it is up, with START\'s glyph on the button while a pad is in hand', () => {
            expect(SCREEN_NOTICE_PAD_BUTTON).toBe(LibGamepadButton.START);
            showSized(rig, 300, 60);
            expect(rig.registerAction).toHaveBeenCalledWith('pmdScreenNoticeDismiss', { gamepad: { buttons: [LibGamepadButton.START] } });
            expect(rig.el.querySelector('.screen-notice .glyph')).toBeNull();
            rig.device.set('gamepad');
            rig.fixture.detectChanges();
            expect(rig.el.querySelector('.screen-notice .glyph')!.textContent).toBe(padGlyph(LibGamepadButton.START, 'xbox'));
            // A keyboard press of a mapped key is not the pad's.
            rig.pad.next({ action: 'pmdScreenNoticeDismiss', type: 'down', device: LibGamepadInputDevice.KEYBOARD } as LibGamepadButtonEvent);
            expect(rig.notices.current()).not.toBeNull();
            rig.pad.next({ action: 'pmdScreenNoticeDismiss', type: 'down', device: LibGamepadInputDevice.GAMEPAD } as LibGamepadButtonEvent);
            expect(rig.notices.current()).toBeNull();
            rig.fixture.detectChanges();
            expect(rig.unregisterAction).toHaveBeenCalledWith('pmdScreenNoticeDismiss');
        });

        it('hides under a dialog pane (the story box) with its count held, and comes back after', () => {
            vi.useFakeTimers();
            try {
                showSized(rig, 300, 60);
                rig.panes.set(true);
                rig.fixture.detectChanges();
                expect(rig.el.querySelector('.screen-notice')).toBeNull();
                vi.advanceTimersByTime(BALANCE.screenNotice.showMs * 2);
                expect(rig.notices.current()).not.toBeNull();
                rig.panes.set(false);
                rig.fixture.detectChanges();
                expect(rig.el.querySelector('.screen-notice')).not.toBeNull();
                vi.advanceTimersByTime(BALANCE.screenNotice.showMs);
                expect(rig.notices.current()).toBeNull();
            } finally {
                vi.useRealTimers();
            }
        });

        it('holds its count while focus is in it', () => {
            vi.useFakeTimers();
            try {
                showSized(rig, 300, 60);
                const button = rig.el.querySelector<HTMLButtonElement>('.screen-notice button')!;
                button.focus();
                vi.advanceTimersByTime(BALANCE.screenNotice.showMs * 2);
                expect(rig.notices.current()).not.toBeNull();
                button.blur();
                vi.advanceTimersByTime(BALANCE.screenNotice.showMs);
                expect(rig.notices.current()).toBeNull();
            } finally {
                vi.useRealTimers();
            }
        });
    });
});
