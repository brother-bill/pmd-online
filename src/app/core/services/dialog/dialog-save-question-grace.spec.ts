import { Component, inject } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeElementsVisible } from '../../../../testing/fakes/offset-parent';
import { rendered } from '../../../../testing/hold-confirm';
import { BALANCE } from '../../../shared/config/balance.config';
import { DialogService } from './dialog.service';

/**
 * A question about the save comes up by itself, so the button the player was
 * already on must not answer it: which save is kept is not a mash's to say.
 * The pad, the keys, the mouse and a finger, each held or going down as the
 * question appears, through the real `DialogService` and pad service.
 *
 * jsdom makes no click of its own, so the helpers send what a browser sends:
 * a click with `detail` 1 for a pointer, 0 for a key or `.click()`.
 */

const GRACE = BALANCE.confirmGraceMs;

@Component({
    selector: 'app-two-saves',
    template: `
        <button type="button" class="cloud" (click)="ref.close('cloud')">Cloud</button>
        <button type="button" class="device" (click)="ref.close('device')">Device</button>
    `,
})
class TwoSavesComponent {
    readonly ref = inject<DialogRef<string>>(DialogRef);
}

describe('DialogService — a save question and the press already being made', () => {
    let service: DialogService;
    let undoVisible: () => void;
    let answers: unknown[];

    const button = (at = 0): HTMLButtonElement =>
        [...document.querySelectorAll('cdk-dialog-container')].at(-1)!.querySelectorAll('button')[at];

    /** Up by itself, with the focus on its first answer. */
    async function ask(name = 'save'): Promise<void> {
        service
            .open<TwoSavesComponent, never, string>(TwoSavesComponent, { disableClose: true }, { saveQuestion: true })
            .closed.subscribe(answer => answers.push([name, answer]));
        TestBed.tick();
        button().focus();
    }

    const wait = async (ms: number): Promise<void> => {
        await vi.advanceTimersByTimeAsync(ms);
        TestBed.tick();
    };

    function pointer(type: string, target: Element, pointerId = 1): void {
        target.dispatchEvent(new PointerEvent(type, { pointerId, bubbles: true, cancelable: true }));
    }

    /** What ends a press: up, and the click the browser makes of it. */
    function lift(target: Element, pointerId = 1, click: EventInit & PointerEventInit = { pointerId }): void {
        pointer('pointerup', target, pointerId);
        target.dispatchEvent(new PointerEvent('click', { detail: 1, bubbles: true, cancelable: true, ...click }));
    }

    /** A key event, and the click Chromium makes of one nobody canceled (Enter down, Space up). */
    function key(type: 'keydown' | 'keyup', k: string, repeat = false): void {
        const target = document.activeElement ?? document.body;
        const went = target.dispatchEvent(new KeyboardEvent(type, { key: k, repeat, bubbles: true, cancelable: true }));
        const clicks = type === (k === 'Enter' ? 'keydown' : 'keyup');
        if (went && clicks && target instanceof HTMLButtonElement) target.click();
    }

    beforeEach(() => {
        vi.useFakeTimers();
        undoVisible = makeElementsVisible();
        answers = [];
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot()],
            providers: [{ provide: LibSoundFxService, useValue: { play: () => undefined } }],
        });
        service = TestBed.inject(DialogService);
    });

    afterEach(() => {
        service.closeAll();
        TestBed.inject(LibGamepadService).setVirtualButton(LibGamepadButton.A, false);
        undoVisible();
        vi.useRealTimers();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    describe('the pad', () => {
        const a = (down: boolean): void => TestBed.inject(LibGamepadService).setVirtualButton(LibGamepadButton.A, down);

        it('an A held from before does not answer, however long it is held', async () => {
            a(true);
            await rendered();
            await ask();
            for (let i = 0; i < 40; i++) await rendered();
            expect(answers).toEqual([]);

            a(false);
            await rendered();
            a(true);
            await rendered();
            expect(answers).toEqual([['save', 'cloud']]);
        });

        it('an A pressed as it appears does not answer', async () => {
            await ask();
            a(true);
            await wait(20);
            a(false);
            await wait(GRACE * 2);
            expect(answers).toEqual([]);
        });
    });

    describe('the keyboard', () => {
        it('an Enter held from before, repeating, does not answer', async () => {
            key('keydown', 'Enter');
            await ask();
            for (let i = 0; i < 20; i++) {
                key('keydown', 'Enter', true);
                await wait(50);
            }
            expect(answers).toEqual([]);

            key('keyup', 'Enter');
            key('keydown', 'Enter');
            expect(answers).toEqual([['save', 'cloud']]);
        });

        it('an Enter pressed as it appears does not answer', async () => {
            await ask();
            key('keydown', 'Enter');
            key('keyup', 'Enter');
            await wait(GRACE * 2);
            expect(answers).toEqual([]);
        });

        it('a Space that went down before it does not answer as it comes up', async () => {
            key('keydown', ' ');
            await ask();
            await wait(GRACE * 2);
            key('keyup', ' ');
            expect(answers).toEqual([]);

            key('keydown', ' ');
            key('keyup', ' ');
            expect(answers).toEqual([['save', 'cloud']]);
        });
    });

    describe.each([
        ['a click', 1, 1],
        ['a tap', 7, 8],
    ])('%s', (_name, first, next) => {
        it('whose pointerdown came before it does not answer, however late it ends', async () => {
            pointer('pointerdown', document.body, first);
            await ask();
            await wait(GRACE * 4);
            lift(button(1), first);
            expect(answers).toEqual([]);

            pointer('pointerdown', button(1), next);
            lift(button(1), next);
            expect(answers).toEqual([['save', 'device']]);
        });

        it('pressed as it appears does not answer, even let go later', async () => {
            await ask();
            pointer('pointerdown', button(1), first);
            await wait(GRACE * 4);
            lift(button(1), first);
            expect(answers).toEqual([]);
        });

        it('in a browser whose click does not say which pointer made it', async () => {
            pointer('pointerdown', document.body, first);
            await ask();
            await wait(GRACE * 4);
            lift(button(1), first, {});
            expect(answers).toEqual([]);

            pointer('pointerdown', button(1), next);
            lift(button(1), next, {});
            expect(answers).toEqual([['save', 'device']]);
        });
    });

    it('a finger still down from before does not take a second finger’s tap for its own', async () => {
        pointer('pointerdown', document.body, 7);
        await ask();
        await wait(GRACE * 2);
        pointer('pointerdown', button(1), 8);
        lift(button(1), 8);
        expect(answers).toEqual([['save', 'device']]);
    });

    it('a press no pointer made (a screen reader’s) answers once the question has been up', async () => {
        await ask();
        await wait(GRACE);
        button(1).dispatchEvent(new PointerEvent('click', { detail: 1, bubbles: true, cancelable: true }));
        expect(answers).toEqual([['save', 'device']]);
    });

    it('a double click on one question does not answer the one it was covering', async () => {
        await ask('first');
        await ask('second');
        await wait(GRACE * 2);
        pointer('pointerdown', button());
        lift(button());
        await wait(50);
        pointer('pointerdown', button());
        lift(button());
        expect(answers).toEqual([['second', 'cloud']]);

        await wait(GRACE * 2);
        pointer('pointerdown', button());
        lift(button());
        expect(answers).toEqual([['second', 'cloud'], ['first', 'cloud']]);
    });

    it('a yes/no about the save has it too', async () => {
        pointer('pointerdown', document.body, 7);
        const answer = vi.fn();
        void service.confirm({ title: 'Closed', body: 'Reload.', notice: true }, undefined, { saveQuestion: true }).then(answer);
        TestBed.tick();
        await wait(GRACE * 4);
        lift(button(), 7);
        await wait(0);
        expect(answer).not.toHaveBeenCalled();

        pointer('pointerdown', button(), 8);
        lift(button(), 8);
        await wait(0);
        expect(answer).toHaveBeenCalledWith(true);
    });

    it('leaves the pointer alone in every other dialog, and the touch deck as it was', async () => {
        service.open<TwoSavesComponent, never, string>(TwoSavesComponent).closed.subscribe(answer => answers.push(answer));
        TestBed.tick();
        pointer('pointerdown', button());
        lift(button());
        expect(answers).toEqual(['cloud']);

        // The deck reaches through a prompt's backdrop, and never through a save question's.
        await ask();
        expect(service.promptWaiting()).toBe(false);
    });
});
