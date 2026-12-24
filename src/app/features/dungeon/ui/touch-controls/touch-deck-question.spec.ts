import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OverlayContainer } from '@angular/cdk/overlay';
import { LibGamepadButton, LibSoundFxService } from '@singularity/ngx-ui';
import type { ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { IssueReportInputService } from '../../../../core/services/report-shortcut/issue-report-input.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { virtualGamepad } from '../../../../shared/lib/input/virtual-pad';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { StoryTextDialogComponent } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryLine, StoryTextData, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { TouchControlsComponent } from './touch-controls.component';

/**
 * A question on a phone is answered with the on-screen buttons (player
 * report, 2026-12-22, "Snubbull question freeze the game"). The CDK's
 * backdrop lies over the whole touch deck, so every finger on it lands on the
 * backdrop. That reads a story line on, but a question waits for a reply, so
 * A and the stick did nothing and the game looked frozen.
 *
 * The real pieces end to end: the deck, the pad service, `DialogService`, the
 * CDK overlay and the real box. jsdom has no layout, so `elementsFromPoint`
 * is stubbed with what a browser answers there: the backdrop, then the deck.
 */
const QUESTION: StoryLine = {
    text: 'Hey. Is your name Anthony?',
    choice: { id: 'name', options: [{ key: 'no', label: 'No.' }, { key: 'yes', label: 'Yes.' }] },
};

describe('the touch deck answers a question through its backdrop', () => {
    let deck: ComponentFixture<TouchControlsComponent>;
    let dialogs: DialogService;
    let under: Element[];

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: DungeonTurnStore,
                    useValue: {
                        dungeonActive: signal(false), groundMenuOpen: signal(false), moveWheelOpen: signal(false),
                        hudFocusActive: signal(false), cutsceneActive: signal(false),
                    },
                },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: IssueReportInputService, useValue: { open: () => true } },
                { provide: PortraitLoaderService, useValue: {} },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
            ],
        });
        deck = TestBed.createComponent(TouchControlsComponent);
        deck.detectChanges();
        document.body.append(deck.nativeElement as HTMLElement);
        dialogs = TestBed.inject(DialogService);
        under = [];
        (document as { elementsFromPoint: (x: number, y: number) => Element[] }).elementsFromPoint =
            () => [backdrop(), ...under];
        // Every control has a box; the focus walk skips what has none.
        vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
        dialogs.closeAll();
        deck.destroy();
        (deck.nativeElement as HTMLElement).remove();
        delete (document as { elementsFromPoint?: unknown }).elementsFromPoint;
        TestBed.inject(OverlayContainer).ngOnDestroy();
    });

    const backdrop = (): Element => [...document.querySelectorAll('.cdk-overlay-backdrop')].at(-1)!;
    const control = (selector: string): Element => (deck.nativeElement as HTMLElement).querySelector(selector)!;
    const options = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.choice-option')];

    /** One event of a finger, on the backdrop, with the deck's `on` under it. */
    function finger(type: 'pointerdown' | 'pointermove' | 'pointerup', on: Element, x = 340, y = 546): PointerEvent {
        under = [on];
        const event = new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 7 });
        backdrop().dispatchEvent(event);
        TestBed.tick();
        return event;
    }

    /** A tap as a browser delivers it: the press, then its click unless the touch was canceled. */
    function tap(selector: string): void {
        const target = backdrop();
        finger('pointerdown', control(selector));
        const touch = new Event('touchstart', { bubbles: true, cancelable: true });
        Object.assign(touch, { changedTouches: [{ identifier: 1, target, clientX: 340, clientY: 546 }] });
        target.dispatchEvent(touch);
        window.dispatchEvent(new PointerEvent('pointerup', { clientX: 340, clientY: 546, pointerId: 7 }));
        if (!touch.defaultPrevented) target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        TestBed.tick();
    }

    function ask(lines: (string | StoryLine)[]) {
        const closed = vi.fn();
        const ref = dialogs.open<StoryTextDialogComponent, StoryTextData, StoryTextResult>(
            StoryTextDialogComponent, { data: { lines }, disableClose: true });
        ref.closed.subscribe(closed);
        TestBed.tick();
        return closed;
    }

    it('A finishes the line, then picks the reply the cursor is on, once', () => {
        const closed = ask([QUESTION]);
        tap('.face-a'); // still typing: a tap anywhere finishes the line
        expect(options()).toHaveLength(2);
        expect(document.activeElement).toBe(options()[0]);
        expect(closed).not.toHaveBeenCalled();
        tap('.face-a');
        expect(closed).toHaveBeenCalledExactlyOnceWith({ name: 'no' });
    });

    it('one press of A answers the question and leaves the line after it typing', () => {
        ask([QUESTION, 'Best of luck, whoever you are.']);
        tap('.face-a');
        tap('.face-a');
        expect(document.querySelector('.story-line-sizer')?.getAttribute('data-text')).toBe('Best of luck, whoever you are.');
        expect(document.querySelector('.story-line:not(.story-line-sizer)')?.textContent?.trim()).toBe('');
    });

    it('the stick moves the cursor, and A picks where it stopped', () => {
        const closed = ask([QUESTION]);
        tap('.face-a');
        vi.spyOn(control('.stick-base') as HTMLElement, 'offsetWidth', 'get').mockReturnValue(100);
        const base = control('.stick-base');
        expect(finger('pointerdown', base, 80, 570).defaultPrevented).toBe(true);
        finger('pointermove', base, 80, 620);
        finger('pointerup', base, 80, 620);
        expect(document.activeElement).toBe(options()[1]);
        tap('.face-a');
        expect(closed).toHaveBeenCalledExactlyOnceWith({ name: 'yes' });
    });

    it('a tap on the D-pad moves the cursor too, past the drawn cross included', () => {
        TestBed.inject(UiSettingsService).setTouchPad('dpad');
        deck.detectChanges();
        const closed = ask([QUESTION]);
        tap('.face-a');
        const base = control('.stick-base');
        vi.spyOn(base, 'getBoundingClientRect').mockReturnValue(new DOMRect(25, 515, 110, 110));
        const canvas = document.createElement('canvas');
        expect(finger('pointerdown', canvas, 80, 634).defaultPrevented).toBe(true);
        finger('pointerup', canvas, 80, 634);
        expect(document.activeElement).toBe(options()[1]);
        finger('pointerdown', base, 80, 530);
        finger('pointerup', base, 80, 530);
        expect(document.activeElement).toBe(options()[0]);
        expect(closed).not.toHaveBeenCalled();
    });

    it('a held A is one press: it does not read on past the reply, nor reach gameplay', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        ask([QUESTION, 'Best of luck.', 'Bye.']);
        tap('.face-a');
        finger('pointerdown', control('.face-a'));
        vi.advanceTimersByTime(2_000);
        expect(document.querySelector('.story-line-sizer')?.getAttribute('data-text')).toBe('Best of luck.');
        expect(virtualGamepad()!.buttons[LibGamepadButton.A].pressed).toBe(false);
    });

    it('still picks nothing for a tap on the bare page, or on a panel that covers the deck', () => {
        const closed = ask([QUESTION]);
        tap('.face-a');
        const panel = document.createElement('div');
        under = [panel, control('.face-a')];
        backdrop().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 7 }));
        under = [document.body];
        backdrop().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 7 }));
        TestBed.tick();
        expect(closed).not.toHaveBeenCalled();
        expect(options()).toHaveLength(2);
    });

    it('A answers a yes/no prompt too, once its grace has passed', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
        const answer = dialogs.confirm({ title: 'Proceed to the next floor?', body: '' });
        TestBed.tick();
        vi.advanceTimersByTime(BALANCE.confirmGraceMs + 50);
        document.querySelector<HTMLButtonElement>('app-confirm-dialog button')!.focus();
        tap('.face-a');
        await expect(answer).resolves.toBe(true);
    });
});
