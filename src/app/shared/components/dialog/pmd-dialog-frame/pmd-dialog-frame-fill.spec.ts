import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { PINNED_MAX_SHARE, PmdDialogFrameComponent } from './pmd-dialog-frame.component';
import { PmdDialogFootRowDirective } from './pmd-dialog-foot-row.directive';
import { PMD_SCROLL_REGION_ATTR } from './pmd-dialog-scroll.directive';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { UI_DIALOG_FILL_QUERY, UI_PHONE_LAYOUT_QUERY, UI_SHORT_SCREEN_QUERY } from '../../../config/ui-scale.config';

/**
 * The frame's fill mode (`PmdDialogFrameComponent`, "Filling a phone's
 * screen"; owner on an iPhone 13 Pro, 2026-12-01): on a phone's screen every
 * dialog is the whole safe area and scrolls as one column between a pinned
 * title, the X and a pinned footer (the footer: owner, 2026-12-29).
 *
 * What a unit spec can hold: WHEN the mode is on (the query, a dialog, the
 * opt-out), that the column is then the one scroll region and the body is
 * not, and the stylesheets that draw it. That the layout really fills the
 * safe area and every control is reached by touch and Tab is the browser's
 * to say: `e2e/tests/dialog-phone-fill.spec.ts`.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP_ROOT = nodeProcess?.cwd() ?? '';
const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');
const FRAME_SOURCE = read('src/app/shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component.ts');

@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame
            label="Kecleon Shop"
            [scroll]="scroll()"
            [size]="size()"
            [phoneLayout]="phoneLayout()"
            [fillBody]="fillBody()"
            [pinRoom]="pinRoom()"
            [pinFooter]="pinFooter()">
            <h2 class="title" pmdDialogHeader>Kecleon Shop</h2>
            <p class="money" pmdDialogHeader>100 Poké</p>
            <p class="lede">rows</p>
            <div class="footer" pmdDialogFooter><button type="button" class="refresh">Refresh</button></div>
        </app-pmd-dialog-frame>
    `,
})
class HostComponent {
    readonly scroll = signal<'body' | 'child' | 'none'>('body');
    readonly size = signal<'auto' | 'full' | 'screen'>('auto');
    readonly phoneLayout = signal<'fill' | 'keep'>('fill');
    readonly fillBody = signal<'screen' | 'rest'>('screen');
    readonly pinFooter = signal(false);
    readonly pinRoom = signal(0);
}

@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent, PmdDialogFootRowDirective],
    template: `
        <app-pmd-dialog-frame title="Name your team">
            <form>
                <input type="text" />
                @if (asking()) {
                    <div class="actions" appPmdDialogFootRow><button type="submit">Save</button></div>
                }
            </form>
        </app-pmd-dialog-frame>
    `,
})
class FormHostComponent {
    readonly asking = signal(true);
}

describe('PmdDialogFrameComponent — filling a phone screen', () => {
    let media: FakeMediaMatcher;

    function configure(inDialog: boolean, phone: boolean) {
        media = new FakeMediaMatcher({ [UI_DIALOG_FILL_QUERY]: phone });
        TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [
                media.provider(),
                ...(inDialog ? [{ provide: DialogRef, useValue: { close: () => undefined } }] : []),
            ],
        });
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        const frame = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-pmd-dialog-frame')!;
        return {
            fixture,
            frame,
            column: frame.querySelector<HTMLElement>(':scope > .frame-column-shell > .frame-column')!,
            body: frame.querySelector<HTMLElement>('.frame-body')!,
        };
    }

    const isRegion = (el: Element) => el.hasAttribute(PMD_SCROLL_REGION_ATTR);

    it('is the phone layout edge, either way up', () => {
        expect(UI_DIALOG_FILL_QUERY).toBe(UI_PHONE_LAYOUT_QUERY);
        expect(UI_DIALOG_FILL_QUERY).toBe('(max-height: 500px), (max-width: 500px)');
    });

    it('fills a phone screen: the column is the one scroll region, the body is not', () => {
        const { frame, column, body } = configure(true, true);
        expect(frame.classList).toContain('pmd-frame-fill');
        expect(isRegion(column)).toBe(true);
        expect(isRegion(body)).toBe(false);
        // The whole chrome is in the column: the header's extras, the body
        // and the footer scroll together; the X stays outside it.
        expect(column.querySelector('.money')).not.toBeNull();
        expect(column.querySelector('.refresh')).not.toBeNull();
        expect(column.contains(frame.querySelector('[data-pmd-frame-close]'))).toBe(false);
    });

    it('keeps today\'s layout off a phone: the body is the region, the column is no box', () => {
        const { frame, column, body } = configure(true, false);
        expect(frame.classList).not.toContain('pmd-frame-fill');
        expect(isRegion(body)).toBe(true);
        expect(isRegion(column)).toBe(false);
    });

    it('follows the screen live (a phone turned, a window resized)', () => {
        const { fixture, frame, column, body } = configure(true, false);
        media.set(UI_DIALOG_FILL_QUERY, true);
        fixture.detectChanges();
        expect(frame.classList).toContain('pmd-frame-fill');
        expect(isRegion(column)).toBe(true);
        expect(isRegion(body)).toBe(false);
        media.set(UI_DIALOG_FILL_QUERY, false);
        fixture.detectChanges();
        expect(frame.classList).not.toContain('pmd-frame-fill');
        expect(isRegion(body)).toBe(true);
    });

    it('a cursor list or a workspace fills too, with no body region either way', () => {
        const { fixture, frame, column, body } = configure(true, true);
        fixture.componentInstance.scroll.set('none');
        fixture.componentInstance.size.set('full');
        fixture.detectChanges();
        expect(frame.classList).toContain('pmd-frame-fill');
        expect(isRegion(column)).toBe(true);
        expect(isRegion(body)).toBe(false);
    });

    it('is upright only while it fills a screen taller than wide, and follows a turn', () => {
        const PORTRAIT = '(orientation: portrait)';
        const { fixture, frame } = configure(true, true);
        expect(frame.classList).not.toContain('fill-upright');
        media.set(PORTRAIT, true);
        fixture.detectChanges();
        expect(frame.classList).toContain('fill-upright');
        // A tall desktop window is not a phone: today's header stays.
        media.set(UI_DIALOG_FILL_QUERY, false);
        fixture.detectChanges();
        expect(frame.classList).not.toContain('fill-upright');
    });

    it('size="screen" fills any screen, as the workspace it is, whatever it asks of a phone', () => {
        const { fixture, frame, column, body } = configure(true, false);
        fixture.componentInstance.size.set('screen');
        fixture.componentInstance.phoneLayout.set('keep');
        fixture.detectChanges();
        expect(frame.classList).toContain('pmd-frame-fill');
        expect(frame.classList).toContain('size-full');
        expect(frame.classList).toContain('size-screen');
        expect(isRegion(column)).toBe(true);
        expect(isRegion(body)).toBe(false);
        fixture.componentInstance.size.set('full');
        fixture.detectChanges();
        expect(frame.classList).not.toContain('pmd-frame-fill');
        expect(frame.classList).not.toContain('size-screen');
    });

    it('size="screen" over a scroller of its own gives the column no scroll', () => {
        const { fixture, column } = configure(true, false);
        fixture.componentInstance.size.set('screen');
        fixture.componentInstance.scroll.set('child');
        fixture.detectChanges();
        expect(isRegion(column)).toBe(false);
        expect(FRAME_SOURCE).toMatch(/:host\(\.pmd-frame-fill\.size-screen:is\(\.scroll-child, \.scroll-none\)\) \.frame-column \{\s*overflow-y: hidden;/);
    });

    it('size="screen" outside a dialog is its host\'s to lay out', () => {
        const { fixture, frame } = configure(false, false);
        fixture.componentInstance.size.set('screen');
        fixture.detectChanges();
        expect(frame.classList).not.toContain('pmd-frame-fill');
    });

    it('a workspace may take what the column has left (fillBody="rest"), the screen under the title by default', () => {
        const { fixture, frame } = configure(true, true);
        fixture.componentInstance.size.set('full');
        fixture.detectChanges();
        expect(frame.classList).not.toContain('fill-body-rest');
        fixture.componentInstance.fillBody.set('rest');
        fixture.detectChanges();
        expect(frame.classList).toContain('fill-body-rest');
        expect(frame.classList).toContain('pmd-frame-fill');
    });

    it('a dialog whose footer is the next step keeps it on the screen (pinFooter), and nothing else moves', () => {
        const { fixture, frame, column } = configure(true, true);
        expect(frame.classList).not.toContain('pin-foot');
        fixture.componentInstance.pinFooter.set(true);
        fixture.detectChanges();
        expect(frame.classList).toContain('pin-foot');
        expect(column.querySelector('.refresh')).not.toBeNull();
        fixture.componentInstance.pinFooter.set(false);
        fixture.detectChanges();
        expect(frame.classList).not.toContain('pin-foot');
    });

    describe('the footer is fixed where the screen has room for it', () => {
        /** The heights a browser would lay out, by class. */
        function heights(of: Record<string, number>) {
            vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
                const name = Object.keys(of).find(cls => this.classList.contains(cls));
                return name ? of[name] : 0;
            });
            // jsdom resolves no `::ng-deep` rule, so the title says it is the pinned row.
            const real = window.getComputedStyle.bind(window);
            vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
                const style = real(el, pseudo);
                if ((el as Element).matches('h2')) Object.defineProperty(style, 'position', { value: 'sticky', configurable: true });
                return style;
            });
        }
        afterEach(() => vi.restoreAllMocks());

        it('stays on the bottom edge, and the frame says how tall it is', () => {
            heights({ 'pmd-frame-fill': 800, 'frame-foot': 60, title: 70 });
            const { frame } = configure(true, true);
            expect(frame.classList).toContain('pin-foot');
            expect(frame.style.getPropertyValue('--pmd-frame-pin-h')).toBe('70px');
            expect(frame.style.getPropertyValue('--pmd-frame-foot-h')).toBe('60px');
        });

        it('goes with the content where it and the title would take over half the screen', () => {
            expect(PINNED_MAX_SHARE).toBe(0.5);
            heights({ 'pmd-frame-fill': 280, 'frame-foot': 71, title: 70 });
            const { fixture, frame } = configure(true, true);
            expect(frame.classList).not.toContain('pin-foot');
            expect(frame.style.getPropertyValue('--pmd-frame-foot-h')).toBe('0px');
            // ...unless the footer is the dialog's next step.
            fixture.componentInstance.pinFooter.set(true);
            fixture.detectChanges();
            expect(frame.classList).toContain('pin-foot');
            expect(frame.style.getPropertyValue('--pmd-frame-foot-h')).toBe('71px');
        });

        it('goes with the content on a short screen whatever share it takes, and so does the title: only the X stays', () => {
            heights({ 'pmd-frame-fill': 300, 'frame-foot': 45, title: 40 });
            const { fixture, frame, column } = configure(true, true);
            expect(frame.classList).toContain('pin-foot');
            media.set(UI_SHORT_SCREEN_QUERY, true);
            fixture.detectChanges();
            expect(frame.classList).toContain('fill-low');
            expect(frame.classList).not.toContain('pin-foot');
            expect(frame.style.getPropertyValue('--pmd-frame-foot-h')).toBe('0px');
            expect(frame.style.getPropertyValue('--pmd-frame-foot-own')).toBe('45px');
            // The title's band past the safe area goes up with the title.
            expect(frame.style.getPropertyValue('--pmd-frame-head-seen')).toBe('40px');
            column.scrollTop = 30;
            column.dispatchEvent(new Event('scroll'));
            expect(frame.style.getPropertyValue('--pmd-frame-head-seen')).toBe('10px');
            column.scrollTop = 90;
            column.dispatchEvent(new Event('scroll'));
            expect(frame.style.getPropertyValue('--pmd-frame-head-seen')).toBe('0px');
            // Not even a footer that is the next step stays there.
            fixture.componentInstance.pinFooter.set(true);
            fixture.detectChanges();
            expect(frame.classList).not.toContain('pin-foot');
            // Turned upright it is fixed again.
            media.set(UI_SHORT_SCREEN_QUERY, false);
            fixture.detectChanges();
            expect(frame.classList).not.toContain('fill-low');
            expect(frame.classList).toContain('pin-foot');
            expect(frame.style.getPropertyValue('--pmd-frame-head-seen')).toBe('');
        });

        it('on a short screen keeps what has focus in view when the content above it changes, unless the player had scrolled off it', () => {
            const observers: { callback: () => void; targets: Element[] }[] = [];
            vi.stubGlobal(
                'ResizeObserver',
                class {
                    readonly targets: Element[] = [];
                    constructor(readonly callback: () => void) {
                        observers.push(this);
                    }
                    observe(el: Element) {
                        this.targets.push(el);
                    }
                    disconnect() {
                        this.targets.length = 0;
                    }
                },
            );
            try {
                heights({ 'pmd-frame-fill': 300, 'frame-foot': 45, title: 40 });
                // The button's top in the content, in a column that shows 300.
                let at = 400;
                vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
                    if (this.classList.contains('refresh')) return new DOMRect(0, at - column.scrollTop, 100, 40);
                    return new DOMRect(0, 0, 100, 300);
                });
                const { fixture, frame, column } = configure(true, true);
                document.body.append(fixture.nativeElement as HTMLElement);
                media.set(UI_SHORT_SCREEN_QUERY, true);
                fixture.detectChanges();
                const grown = () =>
                    observers.filter(o => o.targets.some(el => el.classList.contains('frame-body-shell'))).forEach(o => o.callback());
                column.scrollTop = 140;
                frame.querySelector<HTMLElement>('.refresh')!.focus();
                at = 600;
                grown();
                expect(column.scrollTop).toBe(340);
                // Scrolled away by the player, the next change leaves them there.
                column.scrollTop = 0;
                column.dispatchEvent(new Event('scroll'));
                at = 700;
                grown();
                expect(column.scrollTop).toBe(0);
            } finally {
                vi.unstubAllGlobals();
            }
        });

        describe('a phone turned with the focus on something', () => {
            /** The column's height, and where the focused button's top is in its content. */
            let screen = 800;
            let at = 740;
            function turnable() {
                heights({ 'pmd-frame-fill': 300, 'frame-foot': 45, title: 40 });
                vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => screen);
                const made = configure(true, true);
                const { column, fixture, frame } = made;
                vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
                    if (!this.classList.contains('refresh')) return new DOMRect(0, 0, 100, screen);
                    // A fixed footer's button stands on the screen's edge, however far the column is scrolled.
                    return frame.classList.contains('pin-foot')
                        ? new DOMRect(0, screen - 45, 100, 40)
                        : new DOMRect(0, at - column.scrollTop, 100, 40);
                });
                document.body.append(fixture.nativeElement as HTMLElement);
                const turn = (sideways: boolean) => {
                    screen = sideways ? 300 : 800;
                    media.set(UI_SHORT_SCREEN_QUERY, sideways);
                    fixture.detectChanges();
                };
                const button = frame.querySelector<HTMLElement>('.refresh')!;
                return { ...made, turn, button };
            }
            beforeEach(() => {
                screen = 800;
                at = 740;
            });

            it('sideways, a button of the footer that was fixed is scrolled to, and the focus stays on it', () => {
                const { column, frame, turn, button } = turnable();
                expect(frame.classList).toContain('pin-foot');
                button.focus();
                expect(column.scrollTop).toBe(0);
                turn(true);
                expect(frame.classList).not.toContain('pin-foot');
                // Its foot on the screen's: 740 + 40 - 300.
                expect(column.scrollTop).toBe(480);
                expect(document.activeElement).toBe(button);
                // Upright the footer is fixed again: nothing to scroll for.
                turn(false);
                expect(frame.classList).toContain('pin-foot');
                expect(column.scrollTop).toBe(480);
            });

            it('a scroll the turn itself made is not the player leaving it', () => {
                const { column, turn, button } = turnable();
                turn(true);
                column.scrollTop = 480;
                button.focus();
                // Another height (the browser's bars), heard as a scroll before anything else.
                screen = 260;
                column.scrollTop = 100;
                column.dispatchEvent(new Event('scroll'));
                expect(column.scrollTop).toBe(520);
            });

            it('one the player had scrolled off is left where it is', () => {
                const { column, turn, button } = turnable();
                turn(true);
                column.scrollTop = 480;
                button.focus();
                column.scrollTop = 0;
                column.dispatchEvent(new Event('scroll'));
                screen = 260;
                column.dispatchEvent(new Event('scroll'));
                expect(column.scrollTop).toBe(0);
            });
        });

        it('an editor that is the whole screen keeps its rows on a short one', () => {
            heights({ 'pmd-frame-fill': 300, 'frame-foot': 45, title: 40 });
            const { fixture, frame } = configure(true, true);
            fixture.componentInstance.size.set('screen');
            media.set(UI_SHORT_SCREEN_QUERY, true);
            fixture.detectChanges();
            expect(frame.classList).not.toContain('fill-low');
            expect(frame.classList).toContain('pin-foot');
        });

        it('goes with the content too where that says it needs more room than is left (pinRoom)', () => {
            heights({ 'pmd-frame-fill': 300, 'frame-foot': 50, title: 60 });
            const { fixture, frame } = configure(true, true);
            fixture.componentInstance.pinRoom.set(190);
            fixture.detectChanges();
            expect(frame.classList).toContain('pin-foot');
            fixture.componentInstance.pinRoom.set(191);
            fixture.detectChanges();
            expect(frame.classList).not.toContain('pin-foot');
            expect(frame.style.getPropertyValue('--pmd-frame-foot-h')).toBe('0px');
        });

        it('its band is as tall as what shows of it: all of a pinned one, what has scrolled in of the rest', () => {
            heights({ 'pmd-frame-fill': 280, 'frame-foot': 71, title: 70 });
            let below = 30;
            vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
                // Drawn at twice its own px, as a pane's zoom does; its last 30 are under the screen's foot.
                return this.classList.contains('frame-foot') ? new DOMRect(0, 560 + 2 * below - 142, 100, 142) : new DOMRect(0, 0, 100, 560);
            });
            const { fixture, frame, column } = configure(true, true);
            const seen = () => frame.style.getPropertyValue('--pmd-frame-foot-seen');
            expect(seen()).toBe('41px');
            expect(frame.classList).toContain('foot-band');
            below = 71;
            column.dispatchEvent(new Event('scroll'));
            expect(seen()).toBe('0px');
            expect(frame.classList).not.toContain('foot-band');
            fixture.componentInstance.pinFooter.set(true);
            fixture.detectChanges();
            expect(seen()).toBe('71px');
            media.set(UI_DIALOG_FILL_QUERY, false);
            fixture.detectChanges();
            expect(seen()).toBe('');
            expect(frame.classList).not.toContain('foot-band');
        });

        it('leaves nothing behind off a phone', () => {
            heights({ 'pmd-frame-fill': 800, 'frame-foot': 60, title: 70 });
            const { fixture, frame } = configure(true, true);
            media.set(UI_DIALOG_FILL_QUERY, false);
            fixture.detectChanges();
            expect(frame.classList).not.toContain('pin-foot');
            expect(frame.style.getPropertyValue('--pmd-frame-foot-h')).toBe('');
            expect(frame.style.getPropertyValue('--pmd-frame-pin-h')).toBe('');
        });

        it('is the last row of the body where that row says so (a form\'s Save), while there is one', () => {
            heights({ 'pmd-frame-fill': 800, 'pmd-frame-foot-row': 56 });
            media = new FakeMediaMatcher({ [UI_DIALOG_FILL_QUERY]: true });
            TestBed.configureTestingModule({
                imports: [FormHostComponent],
                providers: [media.provider(), { provide: DialogRef, useValue: { close: () => undefined } }],
            });
            const fixture = TestBed.createComponent(FormHostComponent);
            fixture.detectChanges();
            const frame = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-pmd-dialog-frame')!;
            expect(frame.classList).toContain('body-foot');
            expect(frame.classList).toContain('pin-foot');
            expect(frame.style.getPropertyValue('--pmd-frame-foot-h')).toBe('56px');
            // It stays the form's: nothing moves in the DOM, so Tab order does not either.
            expect(frame.querySelector('form > .actions button')).not.toBeNull();
            fixture.componentInstance.asking.set(false);
            fixture.detectChanges();
            expect(frame.classList).not.toContain('body-foot');
            expect(frame.classList).not.toContain('pin-foot');
        });
    });

    it('every dialog with a foot row imports what makes it one', () => {
        const rows = readdirSync(join(APP_ROOT, 'src/app/'), { recursive: true, encoding: 'utf8' })
            .filter(file => /\.component\.ts$/.test(file) && !file.endsWith('pmd-dialog-frame.component.ts'))
            .map(file => ({ file, source: read(join('src/app', file)) }))
            .filter(({ source }) => /<\w[^>]*\sappPmdDialogFootRow[\s>]/.test(source));
        for (const { file, source } of rows) {
            expect(source, file).toMatch(/imports: \[[^\]]*\bPmdDialogFootRowDirective\b/);
        }
        expect(rows.map(({ file }) => file.split(/[\\/]/).pop()!.replace('-dialog.component.ts', '')).sort()).toEqual([
            'display-name',
            'foreign-save',
            'nickname',
            'online-ban',
            'online-consent',
            'reset-save',
            'save-conflict',
            'team-name',
        ]);
    });

    it('never fills outside a dialog (a frame its host lays out)', () => {
        const { frame, column } = configure(false, true);
        expect(frame.classList).not.toContain('pmd-frame-fill');
        expect(isRegion(column)).toBe(false);
    });

    it('a box that keeps its layout opts out (phoneLayout="keep")', () => {
        const { fixture, frame, body } = configure(true, true);
        fixture.componentInstance.phoneLayout.set('keep');
        fixture.detectChanges();
        expect(frame.classList).not.toContain('pmd-frame-fill');
        expect(isRegion(body)).toBe(true);
    });

    it('Set Out keeps Enter, its one action, on the first screen: its body takes the rest', () => {
        const gate = read('src/app/features/dungeon/ui/dialog/set-out-dialog/set-out-dialog.component.ts');
        expect(gate).toMatch(/<app-pmd-dialog-frame[^>]*fillBody="rest"/);
    });

    it('the story box is the one that keeps its own box', () => {
        const story = read('src/app/features/story/ui/dialog/story-text-dialog/story-text-dialog.component.ts');
        expect(story).toMatch(/<app-pmd-dialog-frame[^>]*phoneLayout="keep"/);
    });

    describe('the stylesheets', () => {
        const fillRule = (selector: string) =>
            new RegExp(`${selector.replace(/[.()]/g, m => `\\${m}`)}\\s*\\{([^}]*)\\}`).exec(FRAME_SOURCE)?.[1] ?? '';

        it('the frame is exactly the safe area: min, max and size, no edge', () => {
            const host = fillRule(':host(.pmd-frame-fill)');
            for (const prop of ['width', 'min-width', 'max-width']) {
                expect(host, prop).toMatch(new RegExp(`(?:^|\\s)${prop}:\\s*var\\(--pmd-frame-fill-w\\);`));
            }
            for (const prop of ['height', 'min-height', 'max-height']) {
                expect(host, prop).toMatch(new RegExp(`(?:^|\\s)${prop}:\\s*var\\(--pmd-frame-fill-h\\);`));
            }
            expect(host).toMatch(/--pmd-frame-fill-w:\s*calc\(var\(--pmd-dialog-fill-w, 100dvw\) \* var\(--ui-dialog-zoom-inv/);
            expect(host).toMatch(/border-radius:\s*0;/);
            expect(host).toMatch(/padding:\s*0;/);
        });

        it('the column scrolls, the title pins, the X stays outside it', () => {
            expect(fillRule(':host(.pmd-frame-fill) .frame-column')).toMatch(/overflow-y:\s*auto;/);
            expect(fillRule(':host(.pmd-frame-fill) .frame-column')).toMatch(
                /scroll-padding-block:\s*var\(--pmd-frame-pin-cover\) var\(--pmd-frame-foot-h, 0px\);/,
            );
            expect(fillRule(':host(.pmd-frame-fill) .frame-head')).toMatch(/display:\s*contents;/);
            expect(FRAME_SOURCE).toMatch(/:host\(\.pmd-frame-fill\) \.frame-title,[^{]*\{[^}]*position:\s*sticky;[^}]*top:\s*var\(--pmd-frame-pin-top\);/);
            const host = fillRule(':host(.pmd-frame-fill)');
            expect(host).toMatch(/--pmd-frame-pin-top:\s*0px;/);
            expect(host).toMatch(/--pmd-frame-pin-cover:\s*var\(--pmd-frame-pin-h\);/);
            expect(fillRule(':host(.pmd-frame-fill) .frame-close')).toMatch(/grid-area:\s*1 \/ 2 \/ 2 \/ 3;/);
            // Off a phone the column and its shell draw no box at all.
            expect(FRAME_SOURCE).toMatch(/\.frame-column-shell,\s*\.frame-column\s*\{\s*display:\s*contents;\s*\}/);
        });

        it('the title and the footer are the full width: the bar stands between them, over the column\'s own padding', () => {
            const column = fillRule(':host(.pmd-frame-fill) .frame-column');
            expect(column).toMatch(/grid-column:\s*1 \/ -1;/);
            expect(column).toMatch(/padding:\s*0 var\(--pmd-frame-pad-end\) var\(--pmd-frame-pad-y\) var\(--pmd-dialog-pad-x\);/);
            const shell = fillRule(':host(.pmd-frame-fill) .frame-column-shell');
            expect(shell).toMatch(/--pmd-scroll-shell-inset-start:\s*var\(--pmd-frame-pin-cover\);/);
            expect(shell).toMatch(/--pmd-scroll-shell-inset-end:\s*var\(--pmd-frame-foot-h, 0px\);/);
            // Both bleed over that padding, the bar's width included.
            expect(FRAME_SOURCE).toMatch(/\.pmd-scroll-shell--gutter \{\s*--pmd-frame-pad-end: calc\(var\(--pmd-dialog-pad-x\) \+ var\(--pmd-scrollbar-w\)\);/);
            expect(FRAME_SOURCE).toMatch(/margin: 0 calc\(-1 \* var\(--pmd-frame-pad-end\)\) var\(--ui-space-4, 8px\) calc\(-1 \* var\(--pmd-dialog-pad-x\)\);/);
            expect(FRAME_SOURCE).toMatch(/margin: auto calc\(-1 \* var\(--pmd-frame-pad-end\)\) calc\(-1 \* var\(--pmd-frame-pad-y\)\)\s*calc\(-1 \* var\(--pmd-dialog-pad-x\)\);/);
        });

        it('a focused footer button never scrolls the content: it is not hidden by its own footer', () => {
            expect(FRAME_SOURCE).toMatch(
                /\.pmd-frame-foot-row \* \{\s*scroll-margin-block: var\(--pmd-frame-foot-h, 0px\) calc\(-1 \* var\(--pmd-frame-foot-h, 0px\)\);/,
            );
        });

        it('fillBody="rest": the body flexes into what is left, over the windowed rule, down to its floor', () => {
            const rest = fillRule(':host(.pmd-frame-fill.fill-body-rest) .frame-body-shell');
            expect(rest).toMatch(/flex:\s*1 1 0;/);
            expect(rest).toMatch(/height:\s*auto;/);
            expect(rest).toMatch(/min-height:\s*var\(--pmd-frame-fill-body-min, calc\(\(100% - var\(--pmd-frame-pin-h\)\) \/ 2\)\);/);
            // After the windowed body's fixed height, which it outranks on order.
            expect(FRAME_SOURCE.indexOf(':host(.pmd-frame-fill.fill-body-rest) .frame-body-shell')).toBeGreaterThan(
                FRAME_SOURCE.indexOf(':host(.pmd-frame-fill.size-full) .frame-body-shell'),
            );
        });

        it('a short screen: the title has no edge to stick to, focus stops below the X, and the footer takes none of a windowed body', () => {
            expect(fillRule(':host(.fill-low)')).toMatch(/--pmd-frame-pin-top:\s*auto;/);
            expect(fillRule(':host(.fill-low)')).toMatch(/--pmd-frame-pin-cover:\s*0px;/);
            expect(fillRule(':host(.fill-low.closable)')).toMatch(/--pmd-frame-pin-cover:\s*var\(--pmd-frame-pin-min\);/);
            expect(FRAME_SOURCE).toMatch(
                /:host\(\.fill-low\.fill-body-rest:is\(\.size-full, \.scroll-none\)[^{]*\.frame-foot:not\(:empty\) \{\s*margin-bottom: calc\(-1 \* \(var\(--pmd-frame-foot-own, 0px\) \+ var\(--pmd-frame-pad-y\)\)\);/,
            );
            expect(FRAME_SOURCE).toMatch(
                /:host\(\.pmd-frame-fill\.fill-low\.fill-body-rest:not\(\.size-full, \.scroll-none\)\) \.frame-body \{\s*height: auto;/,
            );
        });

        it('a header row that names itself the title row pins whole (Set Out\'s strip)', () => {
            expect(FRAME_SOURCE).toMatch(
                /:host\(\.pmd-frame-fill\) \.frame-head ::ng-deep > \[data-pmd-frame-pin\],[^{]*\{[^}]*position:\s*sticky;/,
            );
            // ...as one row, its heading's own block not a second, and adding no weight to that selector,
            // which has to stay under the split row's upright rule (the Register).
            expect(FRAME_SOURCE).toMatch(/:not\(:where\(\[data-pmd-frame-pin\]\)\)\s*> :has\(/);
            // ...and never gives its box up to the two-level rule.
            expect(FRAME_SOURCE).toMatch(/:not\(:has\(> :is\(h1, h2, h3\)\)\):not\(\[data-pmd-frame-pin\]\) \{\s*display:\s*contents;/);
            const setOut = read('src/app/features/dungeon/ui/dialog/set-out-dialog/set-out-dialog.component.ts');
            expect(setOut).toMatch(/<div class="gate-head" pmdDialogHeader data-pmd-frame-pin>/);
            // List and Map go under its title where they do not fit beside it, and the title is never cut.
            expect(setOut).toMatch(/\.gate-head \{[^}]*flex-wrap: wrap;/);
            expect(/\n {12}\.title \{([^}]*)\}/.exec(setOut)![1]).not.toMatch(/nowrap|ellipsis|overflow:/);
        });

        it('a split title row gives up its box upright: its heading alone pins, the rest is a row under it', () => {
            const row = ":host(.fill-upright) .frame-head ::ng-deep [data-pmd-frame-split]";
            const escaped = row.replace(/[.()[\]]/g, m => `\\${m}`);
            const both = escaped.replace('fill-upright', 'pmd-frame-fill\\.fill-upright');
            expect(FRAME_SOURCE).toMatch(new RegExp(`${both} \\{\\s*display:\\s*contents;\\s*position:\\s*static;`));
            // The heading shares the pinned row's one rule.
            expect(FRAME_SOURCE).toMatch(new RegExp(`${escaped} > :is\\(h1, h2, h3\\),[^{]*\\{[^}]*position:\\s*sticky;`));
            // Opt-in: the register asks for it.
            const register = read('src/app/features/dungeon/ui/dialog/team-management-dialog/team-management-dialog.component.ts');
            expect(register).toMatch(/<div class="head-row" data-pmd-frame-split>/);
        });

        it('every tab strip on its title\'s line says data-pmd-frame-split; every other one is a row of its own', () => {
            const templates = readdirSync(join(APP_ROOT, 'src/app'), { recursive: true, encoding: 'utf8' })
                .filter(file => /\.component\.(ts|html)$/.test(file))
                .map(file => ({ file, source: read(join('src/app', file)) }))
                .filter(({ source }) => source.includes('<app-pmd-tab-strip'));
            expect(templates.length).toBeGreaterThan(20);
            const beside: string[] = [];
            for (const { file, source } of templates) {
                const html = source.endsWith('>\n') ? source : /template: `([\s\S]*?)`,\n/.exec(source)?.[1];
                expect(html, file).toBeDefined();
                const page = new DOMParser().parseFromString(html!, 'text/html');
                for (const strip of page.querySelectorAll('app-pmd-tab-strip')) {
                    const row = strip.parentElement!;
                    // The frame itself stacks its header children: a row each.
                    if (row.localName === 'app-pmd-dialog-frame' || !row.querySelector(':scope > :is(h1, h2, h3)')) continue;
                    beside.push(file.split(/[\\/]/).pop()!);
                    expect(row.hasAttribute('data-pmd-frame-split'), file).toBe(true);
                }
            }
            expect(beside.sort()).toEqual([
                'crafting-dialog.component.ts',
                'restaurant-lobby-dialog.component.ts',
                'restaurant-planning.component.ts',
                'team-management-dialog.component.ts',
                'wares-quick-dialog.component.ts',
            ]);
        });

        it('a workspace that scrolls itself takes what is left, so the column has nothing to scroll', () => {
            const shell = fillRule(':host(.pmd-frame-fill:is(.size-full.scroll-child, .size-screen.scroll-none)) .frame-body-shell');
            expect(shell).toMatch(/flex:\s*1 1 0;/);
            expect(shell).toMatch(/height:\s*auto;/);
            expect(shell).toMatch(/min-height:\s*0;/);
            // The handbook is that workspace; its host gives up its width cap
            // there, and its reader stays the skip link's containing block.
            const journal = read('src/app/features/wiki/ui/dialog/journal-dialog/journal-dialog.component.ts');
            expect(journal).toMatch(/<app-pmd-dialog-frame[^>]*scroll="child" size="full">/);
            expect(journal).toMatch(/:host:has\(> app-pmd-dialog-frame\.pmd-frame-fill\) \{ width: auto; \}/);
            const wiki = read('src/app/features/wiki/wiki.component.scss');
            expect(wiki).toMatch(/:host\(\.journal-embedded\), :host-context\(\[data-pmd-scroll-region\]\) \{\s*position:\s*relative;/);
        });

        it('styles.scss drops the gutter for the safe area alone, keyed on the mode', () => {
            const styles = read('src/styles.scss');
            expect(styles).toMatch(/--pmd-dialog-fill-w:\s*calc\(100dvw - var\(--pmd-fill-safe-left\) - var\(--pmd-fill-safe-right\)\);/);
            // Each side its own inset; the side with no notch only a round corner's.
            for (const [free, notch] of [['right', 'left'], ['left', 'right']]) {
                expect(styles).toContain(`--pmd-fill-safe-${free}: env(safe-area-inset-${free}, 0px);`);
                expect(styles).toMatch(new RegExp(`:root\\[data-notch='${notch}'\\] \\{\\s*--pmd-fill-safe-${free}: min\\(env\\(safe-area-inset-${free}, 0px\\), 14px\\);`));
            }
            expect(styles).toMatch(/--pmd-dialog-fill-h:\s*calc\(100dvh - env\(safe-area-inset-top, 0px\) - env\(safe-area-inset-bottom, 0px\)\);/);
            const wrapper = /\.cdk-global-overlay-wrapper:has\(> \.cdk-overlay-pane > cdk-dialog-container app-pmd-dialog-frame\.pmd-frame-fill\) \{([\s\S]*?)\n\}/.exec(
                styles,
            )?.[1];
            expect(wrapper).toBeDefined();
            expect(wrapper).toMatch(/padding:\s*env\(safe-area-inset-top, 0px\) var\(--pmd-fill-safe-right\) env\(safe-area-inset-bottom, 0px\)\s*var\(--pmd-fill-safe-left\);/);
        });
    });
});
