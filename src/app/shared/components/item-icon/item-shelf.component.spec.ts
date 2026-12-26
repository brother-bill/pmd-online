import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { TranslateService } from '@ngx-translate/core';
import { PmdItemShelfComponent } from './item-shelf.component';
import type { ItemShelfDetail } from './item-shelf.component';
import { FakeMediaMatcher } from '../../../../testing/fake-media-matcher';
import { PORTRAIT_DETAIL_QUERY } from '../hover-detail/pmd-pointer-media.service';
import { UI_SHORT_SCREEN_QUERY } from '../../config/ui-scale.config';
import { InputDeviceService } from '../../../core/services/input/input-device.service';

/**
 * The one shelf + detail pane layout the Kecleon counters and Kangaskhan
 * Storage share (operator, 2026-11-21). The dialogs' own specs drive it with
 * their real lists; this pins the layout's contract on its own.
 */
describe('PmdItemShelfComponent', () => {
    @Component({
        standalone: true,
        imports: [PmdItemShelfComponent],
        template: `
            <app-pmd-item-shelf [detail]="detail()" [shortcutAction]="action()" [preview]="preview()" [under]="under()" (back)="back()">
                <ul class="grid"><li>tile</li></ul>
                <span pmdShelfArt class="art">art</span>
                <ng-container ngProjectAs="[pmdShelfActions]">
                    <button type="button" class="action">Move</button>
                </ng-container>
            </app-pmd-item-shelf>
        `,
    })
    class HostComponent {
        readonly detail = signal<ItemShelfDetail | null>({
            label: 'What to do with Apple',
            title: 'Apple',
            sub: '×3',
            description: 'Fills the belly.',
        });
        readonly action = signal('Deposit');
        readonly preview = signal(false);
        readonly under = signal(false);
        readonly back = vi.fn();
    }

    function render(media = new FakeMediaMatcher()) {
        TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [
                media.provider(),
                { provide: TranslateService, useValue: { instant: (key: string) => key } },
            ],
        });
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        return { fixture, el: fixture.nativeElement as HTMLElement, media };
    }

    it('puts the large picture beside the words and the button only in a panel, where one under the other would have to be scrolled', () => {
        const { fixture, el } = render();
        const pictured = (under: boolean, preview: boolean) => {
            fixture.componentInstance.under.set(under);
            fixture.componentInstance.preview.set(preview);
            fixture.detectChanges();
            return el.querySelector('.panel')!.classList.contains('pictured');
        };
        expect([pictured(false, true), pictured(true, false), pictured(true, true)]).toEqual([false, false, true]);
    });

    it('marks an English description as English, and not the sentence that ends it', () => {
        const { fixture, el } = render();
        fixture.componentInstance.detail.set({
            label: 'Qué hacer con Baya Aranja',
            title: 'Baya Aranja',
            sub: '×3',
            description: 'Restores HP.',
            descriptionLang: 'en',
            descriptionEnd: 'Una línea en español.',
        });
        fixture.detectChanges();
        const desc = el.querySelector('.panel-desc')!;
        expect(desc.textContent!.trim()).toBe('Restores HP. Una línea en español.');
        expect(desc.querySelector('[lang="en"]')!.textContent).toBe('Restores HP.');
        expect(desc.hasAttribute('lang')).toBe(false);
    });

    it('says who can use an exclusive item in one plain line, and where it works and what it does instead of whom twice (owner 2026-12-22)', () => {
        const { fixture, el } = render();
        const detail = { label: 'What to do with it', title: 'Cruel Ring', sub: '×1', description: 'The whole sentence.' };
        fixture.componentInstance.detail.set({ ...detail, itemId: 'cruel_ring' });
        fixture.detectChanges();
        const desc = el.querySelector('.panel-desc')!;
        expect(desc.textContent).toContain('story.bag.exclusive.marker · ');
        expect(desc.textContent).not.toContain('The whole sentence.');
        expect(desc.querySelector('[lang="en"]')!.textContent).toMatch(/^[A-Z].*\.$/);
        expect(el.querySelector('.panel-who')!.textContent).toBe('story.bag.exclusive.who_family');
        expect(el.querySelector('.panel-who')!.children.length).toBe(0);

        // Any other item, and anything that is no item at all, keeps its own words and has no such line.
        for (const itemId of ['oran_berry', null, undefined]) {
            fixture.componentInstance.detail.set({ ...detail, itemId });
            fixture.detectChanges();
            expect(el.querySelector('.panel-desc')!.textContent!.trim()).toBe('The whole sentence.');
            expect(el.querySelector('.panel-who')).toBeNull();
        }
    });

    it('puts the shelf first and the pane beside it, with the projected art and moves', () => {
        const { el } = render();
        const shelf = el.querySelector('.shelf')!;
        const panel = el.querySelector('.panel')!;
        expect(shelf.querySelector('.grid')).not.toBeNull();
        expect(shelf.compareDocumentPosition(panel)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(panel.querySelector('.thumb .art')!.textContent).toBe('art');
        expect(panel.querySelector('.panel-title')!.textContent!.trim()).toBe('Apple');
        expect(panel.querySelector('.panel-sub')!.textContent!.trim()).toBe('×3');
        expect(panel.querySelector('.panel-desc')!.textContent!.trim()).toBe('Fills the belly.');
        // The moves, then the key hint on its own line after them.
        const actions = panel.querySelector('.panel-actions')!;
        expect(actions.querySelector('button.action')).not.toBeNull();
        expect(actions.nextElementSibling!.matches('.panel-hint-line')).toBe(true);
        expect(actions.nextElementSibling!.querySelector('.panel-hint')).not.toBeNull();
        // No language of its own unless the detail says so.
        expect(panel.querySelector('.panel-desc [lang]')).toBeNull();
        // The scroll region is named by the pane's label.
        const body = panel.querySelector('.panel-body')!;
        const label = el.querySelector(`#${body.getAttribute('aria-labelledby')}`)!;
        expect(label.textContent).toBe('What to do with Apple');
    });

    it('draws no pane for an empty shelf, and no hint for a refused move', () => {
        const { fixture, el } = render();
        fixture.componentInstance.action.set('');
        fixture.detectChanges();
        expect(el.querySelector('.panel-hint')).toBeNull();
        fixture.componentInstance.detail.set(null);
        fixture.detectChanges();
        expect(el.querySelector('.panel')).toBeNull();
        expect(el.querySelector('.shelf .grid')).not.toBeNull();
    });

    /**
     * The hint follows the device, and the device turns to touch on the
     * pointerdown of the tap that is pressing a button. In the buttons' row
     * the hint's going re-wrapped them under the finger: at 844x390 the
     * Wares' Buy moved 178 px between a key press and the next tap, and the
     * tap landed elsewhere (deploy run 46725728083). So the row is the
     * buttons alone, and the hint's line is there with or without a hint
     * (the CSS keeps its height, and drops it only where it is the last of
     * the compact rows).
     */
    it('keeps the key hint out of the buttons’ row, on a line that stays when the device turns to touch', () => {
        const { fixture, el } = render();
        const devices = TestBed.inject(InputDeviceService);
        devices.use('keyboard');
        fixture.detectChanges();
        const actions = el.querySelector('.panel-actions')!;
        const line = () => el.querySelector('.panel-hint-line');
        expect([...actions.children].map(child => child.tagName.toLowerCase())).toEqual(['button']);
        expect(line()!.classList.contains('empty')).toBe(false);
        expect(line()!.textContent).toContain('story.shop.grid.shortcut');

        devices.use('touch');
        fixture.detectChanges();
        expect([...actions.children].map(child => child.tagName.toLowerCase())).toEqual(['button']);
        expect(line()).not.toBeNull();
        expect(actions.nextElementSibling).toBe(line());
        expect(line()!.classList.contains('empty')).toBe(true);
        expect(el.querySelector('.panel-hint')).toBeNull();
    });

    it('draws no hint line on a shelf with no shortcut at all', () => {
        @Component({
            standalone: true,
            imports: [PmdItemShelfComponent],
            template: `
                <app-pmd-item-shelf [detail]="detail">
                    <ng-container ngProjectAs="[pmdShelfActions]">
                        <button type="button" class="action">Take down</button>
                    </ng-container>
                </app-pmd-item-shelf>
            `,
        })
        class NoShortcutHost {
            readonly detail: ItemShelfDetail = { label: 'About Apple', title: 'Apple', sub: '', description: '' };
        }
        TestBed.configureTestingModule({
            imports: [NoShortcutHost],
            providers: [new FakeMediaMatcher().provider(), { provide: TranslateService, useValue: { instant: (key: string) => key } }],
        });
        const fixture = TestBed.createComponent(NoShortcutHost);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('.panel-actions button.action')).not.toBeNull();
        expect(el.querySelector('.panel-hint-line')).toBeNull();
    });

    it('stacks the pane under the shelf in portrait and goes compact on a short screen', () => {
        const { fixture, el, media } = render();
        const host = el.querySelector('app-pmd-item-shelf')!;
        expect(host.classList.contains('stacked')).toBe(false);
        media.set(PORTRAIT_DETAIL_QUERY, true);
        fixture.detectChanges();
        expect(host.classList.contains('stacked')).toBe(true);
        media.set(UI_SHORT_SCREEN_QUERY, true);
        fixture.detectChanges();
        expect(el.querySelector('.panel')!.classList.contains('compact')).toBe(true);
    });

    it('emits back on Escape inside the pane, and keeps it from the document', () => {
        const { fixture, el } = render();
        const reachedDocument = vi.fn();
        document.addEventListener('keydown', reachedDocument);
        const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        el.querySelector('button.action')!.dispatchEvent(event);
        document.removeEventListener('keydown', reachedDocument);
        expect(event.defaultPrevented).toBe(true);
        expect(reachedDocument).not.toHaveBeenCalled();
        expect(fixture.componentInstance.back).toHaveBeenCalledTimes(1);
    });
});
