import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { dialogPresses } from './dialog-presses';
import { DialogService } from './dialog.service';

/** The rule on its own; its panels are `colosseum-panels-under-dialog.spec.ts`'s. */
describe('dialogPresses', () => {
    const open = signal(false);
    let isDialogs: ReturnType<typeof dialogPresses>;
    const down = (action = 'a') => isDialogs({ action, type: 'down' });
    const up = (action = 'a') => isDialogs({ action, type: 'up' });

    beforeEach(() => {
        open.set(false);
        @Component({ standalone: true, template: '' })
        class PanelComponent {
            constructor() {
                isDialogs = dialogPresses();
            }
        }
        TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: { hasOpenDialogs: open } }] });
        TestBed.createComponent(PanelComponent);
        TestBed.tick();
    });

    it('leaves the panel its presses and their repeats with no dialog open', () => {
        expect([down(), down(), up(), down()]).toEqual([false, false, false, false]);
    });

    it('keeps a press made on a dialog, and its repeats after the dialog closes, until it is let go', () => {
        open.set(true);
        TestBed.tick();
        expect(down()).toBe(true);
        open.set(false);
        TestBed.tick();
        expect(down()).toBe(true);
        expect(down('b')).toBe(false);
        expect(up()).toBe(false);
        expect(down()).toBe(false);
    });

    it('keeps the very press that closed the dialog, heard before the panel is drawn again', () => {
        open.set(true);
        TestBed.tick();
        open.set(false);
        expect(down()).toBe(true);
        TestBed.tick();
        expect(down()).toBe(true);
        up();
        expect(down()).toBe(false);
    });
});
