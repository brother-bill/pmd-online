import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogService } from './dialog.service';
import { takeWhenNoDialog } from './take-when-no-dialog';

/** The rule on its own; its panels are `colosseum-panels-under-dialog.spec.ts`'s. */
describe('takeWhenNoDialog', () => {
    const open = signal(false);
    const ask = signal<readonly string[] | null | undefined>(null);
    let log: string[];

    function mount() {
        @Component({ standalone: true, template: '' })
        class PanelComponent {
            constructor() {
                takeWhenNoDialog(ask, (now, was) => {
                    log.push(`take ${now.join()} after ${was?.join() ?? 'nothing'}`);
                    return () => log.push(`release ${now.join()}`);
                });
            }
        }
        TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: { hasOpenDialogs: open } }] });
        return TestBed.createComponent(PanelComponent);
    }
    /** What one change did. */
    const after = (change: () => void): string[] => {
        log = [];
        change();
        TestBed.tick();
        return log;
    };

    beforeEach(() => {
        open.set(false);
        ask.set(null);
        log = [];
    });

    it('takes an ask once, and not again as a dialog opens and closes over it', () => {
        mount();
        expect(after(() => ask.set(['a']))).toEqual(['take a after nothing']);
        expect(after(() => ask.set(['a']))).toEqual([]);
        expect(after(() => open.set(true))).toEqual([]);
        expect(after(() => open.set(false))).toEqual([]);
    });

    it('under a dialog waits for it to close, and takes only the latest ask', () => {
        mount();
        after(() => ask.set(['a']));
        open.set(true);
        expect(after(() => ask.set(['b']))).toEqual([]);
        expect(after(() => ask.set(['c']))).toEqual([]);
        expect(after(() => open.set(false))).toEqual(['release a', 'take c after a']);
    });

    it('null lets go at once, dialog or not, and the same ask is new after it', () => {
        mount();
        after(() => ask.set(['a']));
        open.set(true);
        expect(after(() => ask.set(null))).toEqual(['release a']);
        expect(after(() => ask.set(['a']))).toEqual([]);
        expect(after(() => open.set(false))).toEqual(['take a after nothing']);
    });

    it('undefined changes nothing', () => {
        mount();
        after(() => ask.set(['a']));
        expect(after(() => ask.set(undefined))).toEqual([]);
        expect(after(() => ask.set(['a']))).toEqual([]);
    });

    it('lets go as the panel is destroyed', () => {
        const panel = mount();
        after(() => ask.set(['a']));
        expect(after(() => panel.destroy())).toEqual(['release a']);
    });
});
