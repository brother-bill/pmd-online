import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { enInstant } from '../../../../../testing/en-pack';
import { setReducedMotionOverride } from '../../../../shared/lib/motion/reduced-motion';
import { loadPmdDex } from '../../../../shared/lib/pokemon-data/pmd-generations';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { stashLabelRows } from '../../lib/stash-labels/stash-labels';
import { StashLabelsService } from '../../services/stash-labels.service';
import { StashLabelsOverlayComponent } from './stash-labels-overlay.component';

/**
 * Nib's stash labels on screen (doc 70 §14 item 7): nothing until a scene
 * shows them, then a list under its heading, each item a face and the
 * label's words (the words are the item's name, never the art alone), the
 * one being read marked current; a hide fades the panel out, at once under
 * reduced motion. Nothing in it takes focus or input.
 */

describe('StashLabelsOverlayComponent', () => {
    let fixture: ComponentFixture<StashLabelsOverlayComponent>;
    let stash: StashLabelsService;
    const portraits = {
        getManifest: vi.fn(async () => ({ variants: new Proxy({}, { get: () => ({ traits: ['Normal'] }) }) })),
        preloadTraits: vi.fn(async () => undefined),
        buildImageUrl: vi.fn(() => 'https://cdn.test/portrait.png'),
    };

    // The portrait lookups wait on the dex, a lazy chunk: loaded here, so no
    // test leaves that import in flight at the file's end.
    beforeAll(async () => {
        await loadPmdDex();
    });

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: PortraitLoaderService, useValue: portraits },
            ],
        });
        stash = TestBed.inject(StashLabelsService);
        fixture = TestBed.createComponent(StashLabelsOverlayComponent);
        fixture.detectChanges();
    });

    afterEach(() => {
        setReducedMotionOverride(undefined);
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    const host = () => fixture.nativeElement as HTMLElement;
    const panel = () => host().querySelector<HTMLElement>('[data-stash-labels]');
    const items = () => [...host().querySelectorAll<HTMLElement>('[role="listitem"]')];
    function render(): void {
        TestBed.flushEffects();
        fixture.detectChanges();
    }
    const rows = () => stashLabelRows({ species: 'Eevee', name: 'Pip' });

    it('renders nothing until a scene shows the labels', () => {
        expect(panel()).toBeNull();
        expect(host().textContent?.trim()).toBe('');
    });

    it('lists every label under its heading, the label in the words a screen reader reads, the faces decoration', () => {
        stash.show(rows());
        render();
        const list = host().querySelector('[role="list"]')!;
        expect(list).not.toBeNull();
        const heading = host().querySelector(`#${panel()!.getAttribute('aria-labelledby')}`);
        expect(heading?.textContent?.trim()).toBe('The stash');
        expect(items().map(item => item.querySelector('.label')?.textContent?.trim())).toEqual([
            "LATIAS. HER BROTHER'S. KEEP DRY.",
            "WHISCASH. A SHELL WITH AN M ON IT. (he'll want it.)",
            'THE OLD DEAR ON CANAL STREET. HER MUSIC BOX. (sorry.)',
            'Pip. DO NOT TOUCH. (sableye this means you)',
        ]);
        for (const item of items()) {
            expect(item.querySelector('.face')?.getAttribute('aria-hidden')).toBe('true');
            expect(item.textContent?.trim().length).toBeGreaterThan(0);
        }
        // Nothing to press or focus: the story box is what advances.
        expect(host().querySelector('button, a, input, [tabindex]')).toBeNull();
        expect(items().some(item => item.hasAttribute('aria-current'))).toBe(false);
    });

    it('shows a face for each row with a portrait, and none for the old dear on Canal Street', async () => {
        stash.show(rows());
        render();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host().querySelectorAll('.face img')).toHaveLength(3);
        });
        const faces = items().map(item => item.querySelector('.face img'));
        expect(faces[2]).toBeNull();
        expect(faces[0]?.getAttribute('src')).toBe('https://cdn.test/portrait.png');
        expect(faces[0]?.getAttribute('alt')).toBe('');
    });

    it('marks the label being read as current, and moves the mark as the next is read', () => {
        stash.show(rows());
        stash.highlight(1);
        render();
        expect(items().map(item => item.getAttribute('aria-current'))).toEqual([null, 'true', null, null]);
        expect(items()[1].classList).toContain('reading');
        stash.highlight(3);
        render();
        expect(items().map(item => item.getAttribute('aria-current'))).toEqual([null, null, null, 'true']);
    });

    it('fades out on hide, and is gone after the fade', () => {
        vi.useFakeTimers();
        setReducedMotionOverride(false);
        stash.show(rows());
        render();
        stash.hide();
        render();
        expect(panel()?.classList).toContain('leaving');
        vi.advanceTimersByTime(300);
        fixture.detectChanges();
        expect(panel()).toBeNull();
    });

    it('under reduced motion comes and goes at once, with nothing moving', () => {
        setReducedMotionOverride(true);
        stash.show(rows());
        render();
        expect(host().classList).toContain('still');
        stash.hide();
        render();
        expect(panel()).toBeNull();
    });
});
