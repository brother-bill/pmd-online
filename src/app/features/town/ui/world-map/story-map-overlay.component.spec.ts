import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AssetService } from '../../../../core/services/asset.service';
import { WORLD_MAP_ART } from '../../../../shared/config/town/world-map.config';
import { setReducedMotionOverride } from '../../../../shared/lib/motion/reduced-motion';
import { enInstant } from '../../../../../testing/en-pack';
import { STORY_MAP_VIEWS } from '../../lib/story-map/story-map-views';
import { StoryMapService } from '../../services/story-map.service';
import { WorldMapArtService } from '../../services/world-map-art.service';
import { StoryMapOverlayComponent } from './story-map-overlay.component';

/**
 * A cutscene's map on screen (owner playtest 2026-11-29): nothing until a
 * scene shows a view, then the parchment with the world map's painting and
 * the view's marks, its words announced; a hide fades it out, at once under
 * reduced motion. The map never takes focus or input: the story box above
 * it is what the keyboard, the pad and a tap advance.
 */

const BACKDROP = 'https://cdn.test/feature/world-map/backdrop.png';

describe('StoryMapOverlayComponent', () => {
    let fixture: ComponentFixture<StoryMapOverlayComponent>;
    let maps: StoryMapService;
    const ensureLoaded = vi.fn();

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
                {
                    provide: WorldMapArtService,
                    useValue: { ensureLoaded, url: (path: string) => (path === WORLD_MAP_ART.backdrop ? BACKDROP : null) },
                },
            ],
        });
        maps = TestBed.inject(StoryMapService);
        fixture = TestBed.createComponent(StoryMapOverlayComponent);
        fixture.detectChanges();
    });

    afterEach(() => {
        setReducedMotionOverride(undefined);
        vi.useRealTimers();
        TestBed.resetTestingModule();
        ensureLoaded.mockClear();
    });

    const host = () => fixture.nativeElement as HTMLElement;
    const frame = () => host().querySelector<HTMLElement>('[data-story-map]');
    const summary = () => host().querySelector('[data-story-map-summary]')!.textContent!.trim();
    function render(): void {
        TestBed.flushEffects();
        fixture.detectChanges();
    }

    it('renders nothing until a scene shows a map, and its summary line is already there to announce it', () => {
        expect(frame()).toBeNull();
        expect(host().querySelector('[data-story-map-summary]')?.getAttribute('aria-live')).toBe('polite');
        expect(summary()).toBe('');
    });

    it("draws Alakazam's map with the painting, the gray spreading, the flag on the town, and says so", () => {
        maps.show(STORY_MAP_VIEWS.act2Quiet);
        render();
        expect(frame()?.dataset['storyMap']).toBe('act2-quiet');
        // The art is decoration: the words are the summary's.
        expect(frame()?.getAttribute('aria-hidden')).toBe('true');
        expect(frame()?.querySelector<HTMLImageElement>('.backdrop')?.src).toBe(BACKDROP);
        expect(ensureLoaded).toHaveBeenCalled();
        expect(frame()?.querySelector('.title-plate')?.textContent?.trim()).toBe("Alakazam's map");
        const gray = [...frame()!.querySelectorAll<HTMLElement>('[data-gray]')].map(el => el.dataset['gray']);
        expect(gray).toContain('spread:the-northern-reach');
        expect(gray).not.toContain('spread:the-hometown-wilds');
        expect(frame()?.querySelector('[data-pin="here:square"]')).not.toBeNull();
        expect(summary()).toContain("Alakazam's map, shown on screen.");
        expect(summary()).toContain('You are here: your town.');
        expect(summary()).toContain('The gray spreads over');
        expect(summary()).toContain('The Northern Reach');
    });

    it('swaps one view for the next in place: the coastline pulls its gray back', () => {
        maps.show(STORY_MAP_VIEWS.act2Quiet);
        render();
        const first = frame();
        maps.show(STORY_MAP_VIEWS.act2Coastline);
        render();
        expect(frame()).toBe(first);
        expect(frame()?.dataset['storyMap']).toBe('act2-coastline');
        expect(frame()?.querySelector('[data-gray="recede:the-sealed-coast"]')).not.toBeNull();
        expect(frame()?.querySelector('[data-highlight="the-sealed-coast"]')).not.toBeNull();
        expect(summary()).toContain('The gray pulls back from The Sealed Coast.');
    });

    it('draws the route and a regional close-up from the region map’s own painting', () => {
        maps.show(STORY_MAP_VIEWS.act2Spine);
        render();
        expect(frame()?.querySelector('[data-route]')?.getAttribute('d')).toMatch(/^M /);
        const closeUp = frame()?.querySelector<HTMLElement>('[data-close-up]');
        expect(closeUp?.dataset['closeUp']).toBe('the-spine-of-the-sky');
        expect(closeUp?.querySelector('img')?.getAttribute('src')).toBe('https://cdn.test/feature/region/skyreach.png');
        expect(closeUp?.querySelector('figcaption')?.textContent?.trim()).toBe('The Spine of the Sky');
        expect(summary()).toContain('A road is drawn from your town to The Spine of the Sky.');
    });

    it('drops a close-up whose painting fails, and keeps the map', () => {
        maps.show(STORY_MAP_VIEWS.act3Halfturn);
        render();
        frame()!.querySelector('[data-close-up] img')!.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(frame()?.querySelector('[data-close-up]')).toBeNull();
        expect(frame()).not.toBeNull();
    });

    it('fades out on a hide, and goes at once under reduced motion', () => {
        vi.useFakeTimers();
        maps.show(STORY_MAP_VIEWS.act3BlankCorner);
        render();
        expect(frame()?.querySelector('[data-pin="unknown:the-worlds-edge"]')?.textContent?.trim()).toBe('?');
        maps.hide();
        render();
        expect(frame()?.classList.contains('leaving')).toBe(true);
        // Not announced again on the way out.
        expect(summary()).toBe('');
        vi.advanceTimersByTime(400);
        fixture.detectChanges();
        expect(frame()).toBeNull();

        setReducedMotionOverride(true);
        maps.show(STORY_MAP_VIEWS.act3BlankCorner);
        render();
        expect(host().classList.contains('still')).toBe(true);
        maps.hide();
        render();
        expect(frame()).toBeNull();
    });

    it('a show during the fade brings the map straight back', () => {
        vi.useFakeTimers();
        maps.show(STORY_MAP_VIEWS.act4MapRoad);
        render();
        maps.hide();
        render();
        maps.show(STORY_MAP_VIEWS.act4GateRoad);
        render();
        vi.advanceTimersByTime(400);
        fixture.detectChanges();
        expect(frame()?.dataset['storyMap']).toBe('act4-gate-road');
        expect(frame()?.classList.contains('leaving')).toBe(false);
    });

    it('holds nothing focusable: focus and input stay with the story box', () => {
        maps.show(STORY_MAP_VIEWS.act4FirstDoor);
        render();
        expect(host().querySelectorAll('button, a[href], input, [tabindex]').length).toBe(0);
    });
});
