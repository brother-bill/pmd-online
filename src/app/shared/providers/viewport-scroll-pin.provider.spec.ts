import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/common';
import { installViewportScrollPin, provideViewportScrollPin, type PinWindow } from './viewport-scroll-pin.provider';

/**
 * iOS scrolls the page to keep a focused field above the keyboard and can
 * leave it scrolled when the keyboard closes; the game's page never scrolls,
 * so the player had no way back (in-game report 2026-12-19: "Misclick chat,
 * the whole screen messes up"). The pin puts it back at 0.
 */

const PAGE_H = 759;
const KEYBOARD_H = 336;

class FakeViewport extends EventTarget {
    height = PAGE_H;
    scale = 1;
    offsetTop = 0;
    offsetLeft = 0;
}

class FakeWindow extends EventTarget implements PinWindow {
    scrollX = 0;
    scrollY = 0;
    readonly scrollTo = vi.fn((x: number, y: number) => {
        this.scrollX = x;
        this.scrollY = y;
        this.visualViewport.offsetTop = 0;
        this.visualViewport.offsetLeft = 0;
    });
    constructor(readonly visualViewport = new FakeViewport()) {
        super();
    }
}

describe('installViewportScrollPin', () => {
    let win: FakeWindow;
    let field: HTMLInputElement;
    let button: HTMLButtonElement;
    let uninstall: () => void;

    /** iOS opening the keyboard over a focused field and scrolling to it. */
    const keyboardOpens = (): void => {
        win.visualViewport.height = PAGE_H - KEYBOARD_H;
        win.scrollY = 180;
        win.visualViewport.offsetTop = 120;
        win.visualViewport.dispatchEvent(new Event('resize'));
        win.dispatchEvent(new Event('scroll'));
    };

    /** The keyboard gone, the page still where iOS left it. */
    const keyboardCloses = (): void => {
        win.visualViewport.height = PAGE_H;
        win.visualViewport.dispatchEvent(new Event('resize'));
    };

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(PAGE_H);
        field = document.createElement('input');
        button = document.createElement('button');
        document.body.append(field, button);
        win = new FakeWindow();
        uninstall = installViewportScrollPin(document, win, { settleMs: 350, keyboardMinPx: 120 });
    });

    afterEach(() => {
        uninstall();
        field.remove();
        button.remove();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('leaves the scroll iOS made while the field is focused under the keyboard', () => {
        field.focus();
        keyboardOpens();
        expect(win.scrollTo).not.toHaveBeenCalled();
        expect(win.scrollY).toBe(180);
    });

    it('puts the page back at 0 when the field lets go', () => {
        field.focus();
        keyboardOpens();
        field.blur();
        vi.advanceTimersByTime(350);
        expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
        expect(win.scrollY).toBe(0);
        expect(win.visualViewport.offsetTop).toBe(0);
    });

    it('puts it back as the keyboard closes, before the settle look', () => {
        field.focus();
        keyboardOpens();
        field.blur();
        keyboardCloses();
        expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
    });

    it('puts it back when the keyboard closes with focus still in the field (an iPad dismiss key)', () => {
        field.focus();
        keyboardOpens();
        keyboardCloses();
        expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
    });

    it('catches a visual viewport left panned with the window at 0', () => {
        field.focus();
        win.visualViewport.height = PAGE_H - KEYBOARD_H;
        win.visualViewport.offsetTop = 140;
        field.blur();
        vi.advanceTimersByTime(350);
        expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
    });

    it('undoes any stray page scroll with no field focused', () => {
        button.focus();
        win.scrollY = 64;
        win.dispatchEvent(new Event('scroll'));
        expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
    });

    it('does nothing when the page never moved', () => {
        field.focus();
        field.blur();
        vi.advanceTimersByTime(350);
        win.dispatchEvent(new Event('scroll'));
        expect(win.scrollTo).not.toHaveBeenCalled();
    });

    it('waits while focus moves from one field to the next', () => {
        const next = document.createElement('input');
        document.body.append(next);
        field.focus();
        keyboardOpens();
        next.focus();
        vi.advanceTimersByTime(350);
        expect(win.scrollTo).not.toHaveBeenCalled();
        next.remove();
    });

    it('leaves a pinch zoom alone', () => {
        win.visualViewport.scale = 2;
        win.visualViewport.offsetTop = 300;
        win.scrollY = 200;
        win.dispatchEvent(new Event('scroll'));
        expect(win.scrollTo).not.toHaveBeenCalled();
    });

    it('stops listening once uninstalled', () => {
        uninstall();
        win.scrollY = 64;
        win.dispatchEvent(new Event('scroll'));
        expect(win.scrollTo).not.toHaveBeenCalled();
    });

    it('without a visual viewport, leaves a focused field scrolled and pins once it lets go', () => {
        uninstall();
        const bare = new FakeWindow();
        const plain: PinWindow = {
            get scrollX() { return bare.scrollX; },
            get scrollY() { return bare.scrollY; },
            scrollTo: bare.scrollTo,
            visualViewport: null,
            addEventListener: bare.addEventListener.bind(bare),
            removeEventListener: bare.removeEventListener.bind(bare),
        };
        uninstall = installViewportScrollPin(document, plain, { settleMs: 350, keyboardMinPx: 120 });
        field.focus();
        bare.scrollY = 150;
        bare.dispatchEvent(new Event('scroll'));
        expect(bare.scrollTo).not.toHaveBeenCalled();
        field.blur();
        vi.advanceTimersByTime(350);
        expect(bare.scrollTo).toHaveBeenCalledWith(0, 0);
    });
});

describe('provideViewportScrollPin', () => {
    it('installs on the app document and lets go when the injector is destroyed', () => {
        const add = vi.spyOn(document, 'addEventListener');
        const remove = vi.spyOn(document, 'removeEventListener');
        TestBed.configureTestingModule({ providers: [provideViewportScrollPin()] });
        TestBed.inject(DOCUMENT);
        expect(add).toHaveBeenCalledWith('focusout', expect.any(Function));
        TestBed.resetTestingModule();
        expect(remove).toHaveBeenCalledWith('focusout', expect.any(Function));
        add.mockRestore();
        remove.mockRestore();
    });
});
