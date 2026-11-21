import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { TranslateService } from '@ngx-translate/core';
import { PmdItemShelfComponent } from './item-shelf.component';
import type { ItemShelfDetail } from './item-shelf.component';
import { FakeMediaMatcher } from '../../../../testing/fake-media-matcher';
import { PORTRAIT_DETAIL_QUERY } from '../hover-detail/pmd-pointer-media.service';
import { UI_SHORT_SCREEN_QUERY } from '../../config/ui-scale.config';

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
            <app-pmd-item-shelf [detail]="detail()" [shortcutAction]="action()" (back)="back()">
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
        // The moves, then the key hint after them.
        const actions = panel.querySelector('.panel-actions')!;
        expect(actions.querySelector('button.action')).not.toBeNull();
        expect(actions.lastElementChild!.classList.contains('panel-hint')).toBe(true);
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
