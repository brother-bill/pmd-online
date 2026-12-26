import { Component, ElementRef, afterNextRender, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeDialogService } from '../../../../../testing/fakes/dialog';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { FullViewComponent } from './full-view.component';

/**
 * Where focus lands as a full view opens. The rest of the chrome is pinned by
 * the surfaces that wear it (`pond-overlay.component.spec.ts`,
 * `home-3d-overlay.component.spec.ts`).
 */

/** Content that takes focus as it renders, as the pond's lake does with its Cast button. */
@Component({ selector: 'app-taking-content', template: `<button type="button" class="cast">Cast</button>` })
class TakingContent {
    constructor() {
        const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
        afterNextRender(() => host.querySelector<HTMLElement>('.cast')!.focus());
    }
}

/** Its code is already here, so it is built with the view, its hook ahead of the view's own. */
@Component({
    imports: [FullViewComponent, TakingContent],
    template: `<app-taking-content /><app-full-view labelledBy="title"><h2 id="title">Pond</h2></app-full-view>`,
})
class Host {}

describe('FullViewComponent — focus as it opens', () => {
    afterEach(() => TestBed.resetTestingModule());

    function open() {
        TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: fakeDialogService() }] });
    }

    it('takes focus on the surface, so a reader hears its name', () => {
        open();
        const fixture = TestBed.createComponent(FullViewComponent);
        fixture.componentRef.setInput('labelledBy', 'title');
        fixture.detectChanges();
        expect(document.activeElement).toBe(fixture.componentInstance.element);
    });

    it('leaves focus on content that took it first (the pond, from the second visit on)', () => {
        open();
        const fixture = TestBed.createComponent(Host);
        // The content projected where the lake is: inside the surface.
        const root = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.full-view');
        expect(root).not.toBeNull();
        root!.append((fixture.nativeElement as HTMLElement).querySelector('app-taking-content')!);
        fixture.detectChanges();
        expect(document.activeElement?.className).toBe('cast');
    });
});
