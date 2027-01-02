import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { PmdQtyComponent } from './pmd-qty.component';

@Component({
    standalone: true,
    imports: [PmdQtyComponent],
    template: `
        <app-pmd-qty
            [stepOnly]="stepOnly()"
            [(value)]="qty"
            [max]="max()"
            [label]="label()"
            [valueText]="valueText()"
            [ownsArrows]="ownsArrows()" />
    `,
})
class HostComponent {
    readonly qty = signal(1);
    readonly max = signal(99);
    readonly stepOnly = signal(true);
    readonly label = signal<string | null>(null);
    readonly valueText = signal<((count: number) => string) | null>(null);
    readonly ownsArrows = signal(true);
    readonly picker = viewChild.required(PmdQtyComponent);
}

/** A held minus or plus moves the number, whatever holds it (owner 2026-12-31). */
describe('PmdQtyComponent', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<HostComponent>>;
    let host: HostComponent;
    const el = () => fixture.nativeElement as HTMLElement;
    const minus = () => el().querySelector<HTMLButtonElement>('.lib-game-stepper__step--decrease')!;
    const plus = () => el().querySelector<HTMLButtonElement>('.lib-game-stepper__step--increase')!;
    const { delayMs, firstMs, leastMs } = BALANCE.holdSteps;

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({
            providers: [{ provide: TranslationService, useValue: { instant: (key: string) => key } }],
        });
        // The dialogs' confirm, whose release ends a hold.
        TestBed.inject(LibGamepadService).registerAction('confirm', { gamepad: { buttons: [LibGamepadButton.A] } });
        fixture = TestBed.createComponent(HostComponent);
        host = fixture.componentInstance;
        document.body.append(el());
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        el().remove();
        vi.useRealTimers();
    });

    function pass(ms: number): void {
        vi.advanceTimersByTime(ms);
        fixture.detectChanges();
    }

    /** jsdom has no PointerEvent of its own to speak of. */
    function pointer(type: string, on: EventTarget, init: MouseEventInit = {}): void {
        on.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }), { isPrimary: true }));
    }
    const click = (on: EventTarget) => on.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    /** A key as Chromium plays it: Enter clicks a button at each keydown nobody canceled, Space at its keyup. */
    function key(type: 'keydown' | 'keyup', name: 'Enter' | ' ', repeat = false): void {
        const target = document.activeElement as HTMLElement;
        const canceled = !target.dispatchEvent(new KeyboardEvent(type, { key: name, repeat, bubbles: true, cancelable: true }));
        if (!canceled && type === (name === 'Enter' ? 'keydown' : 'keyup')) target.click();
        fixture.detectChanges();
    }

    const holds: [string, (button: HTMLButtonElement) => void, (button: HTMLButtonElement) => void][] = [
        ['a mouse or a finger', button => pointer('pointerdown', button), button => { pointer('pointerup', button); click(button); }],
        ['Enter', button => { button.focus(); key('keydown', 'Enter'); }, () => key('keyup', 'Enter')],
        ['Space', button => { button.focus(); key('keydown', ' '); }, () => key('keyup', ' ')],
        ['the pad’s A', button => {
            button.focus();
            TestBed.inject(LibGamepadService).setVirtualButton(LibGamepadButton.A, true);
            // The dialogs' own press of what has focus (`DialogService`).
            button.click();
        }, () => TestBed.inject(LibGamepadService).setVirtualButton(LibGamepadButton.A, false)],
    ];
    for (const [name, down, up] of holds) {
        it(`${name}: a short press is one step, on its own`, () => {
            for (const expected of [2, 3]) {
                down(plus());
                pass(delayMs - 50);
                up(plus());
                pass(5_000);
                expect(host.qty()).toBe(expected);
            }
            down(minus());
            up(minus());
            expect(host.qty()).toBe(2);
        });

        it(`${name}: held, it goes on, faster, and ends with the press`, () => {
            // A finger's own step comes with its click, as it is let go.
            const first = name === 'Enter' || name.startsWith('the pad') ? 1 : 0;
            down(plus());
            pass(delayMs);
            expect(host.qty()).toBe(2 + first);
            pass(firstMs);
            const early = host.qty();
            pass(1_000);
            const slow = host.qty() - early;
            pass(3_000);
            const before = host.qty();
            pass(1_000);
            const fast = host.qty() - before;
            expect(fast).toBeGreaterThan(slow);
            expect(fast).toBeLessThanOrEqual(1_000 / leastMs + 1);
            const held = host.qty();
            up(plus());
            pass(5_000);
            expect(host.qty()).toBe(held);
            // And the next press counts.
            down(plus());
            up(plus());
            expect(host.qty()).toBe(held + 1);
        });

        it(`${name}: stops at both ends`, () => {
            host.max.set(7);
            fixture.detectChanges();
            down(plus());
            pass(10_000);
            expect(host.qty()).toBe(7);
            up(plus());
            down(minus());
            pass(10_000);
            expect(host.qty()).toBe(1);
            up(minus());
            expect(host.qty()).toBe(1);
        });
    }

    it('the repeats of a held Enter and of a held A add no steps of their own', () => {
        plus().focus();
        key('keydown', 'Enter');
        for (let repeat = 0; repeat < 30; repeat++) key('keydown', 'Enter', true);
        expect(host.qty()).toBe(2);
        key('keyup', 'Enter');

        const pad = TestBed.inject(LibGamepadService);
        pad.setVirtualButton(LibGamepadButton.A, true);
        for (let repeat = 0; repeat < 30; repeat++) plus().click();
        expect(host.qty()).toBe(3);
        pad.setVirtualButton(LibGamepadButton.A, false);
        plus().click();
        expect(host.qty()).toBe(4);
    });

    it('a pointer that slides off, a scroll that takes the finger, and focus that leaves all end it', () => {
        for (const end of [
            () => pointer('pointerout', plus(), { relatedTarget: document.body }),
            () => pointer('pointercancel', document),
        ]) {
            host.qty.set(1);
            fixture.detectChanges();
            pointer('pointerdown', plus());
            pass(delayMs);
            end();
            pass(5_000);
            expect(host.qty()).toBe(2);
        }
        plus().focus();
        key('keydown', ' ');
        pass(delayMs);
        minus().focus();
        pass(5_000);
        expect(host.qty()).toBe(3);
    });

    it('a right click holds nothing', () => {
        pointer('pointerdown', plus(), { button: 2 });
        pass(5_000);
        expect(host.qty()).toBe(1);
    });

    it('takes a dialog’s own name and words, and leaves it the arrows when asked', () => {
        const number = () => el().querySelector('[role="spinbutton"]')!;
        expect(number().getAttribute('aria-label')).toBe('story.storage.qty.label');
        expect(number().getAttribute('aria-valuetext')).toBe('story.storage.qty.valuetext');
        host.label.set('Amount');
        host.valueText.set(count => `${count}, and no more`);
        host.ownsArrows.set(false);
        fixture.detectChanges();
        expect(number().getAttribute('aria-label')).toBe('Amount');
        expect(number().getAttribute('aria-valuetext')).toBe('1, and no more');
        expect(number().hasAttribute('data-pmd-arrow-owner')).toBe(false);
    });

    it('steps from outside, within its ends', () => {
        host.max.set(7);
        fixture.detectChanges();
        host.picker().stepBy(10);
        expect(host.qty()).toBe(7);
        host.picker().stepBy(-10);
        expect(host.qty()).toBe(1);
    });

    it('has a field to type in and All for feeding, and only the number for a counter', () => {
        expect(el().querySelector('input, .all')).toBeNull();
        expect(el().querySelectorAll('[role="group"]')).toHaveLength(1);
        expect(el().querySelector('[role="spinbutton"]')!.hasAttribute('data-pmd-arrow-owner')).toBe(true);
        host.stepOnly.set(false);
        fixture.detectChanges();
        expect(el().querySelector('input')).not.toBeNull();
        el().querySelector<HTMLButtonElement>('.all')!.click();
        expect(host.qty()).toBe(99);
    });
});
