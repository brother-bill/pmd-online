import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { enInstant } from '../../../../../testing/en-pack';
import { CAMPAIGN_ROUTE, routeActStates } from '../../../story/lib/campaigns/campaign-route';
import { storyLayer } from './story-layer';
import { StoryRouteLayerComponent } from './story-route-layer.component';

/**
 * The story layer's art (doc 71 §15 items 3 and 20): Act 4's segment is the
 * road Alakazam drew, in the cutscene map's classes, and every other act is
 * the plain trail.
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);

function render(played: (beat: string) => boolean): HTMLElement {
    const fixture = TestBed.createComponent(StoryRouteLayerComponent);
    const view = storyLayer({
        t,
        route: CAMPAIGN_ROUTE,
        states: routeActStates(CAMPAIGN_ROUTE, played),
        isCleared: () => false,
        storyDungeons: new Set(),
        peers: [],
    });
    fixture.componentRef.setInput('view', view);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

describe('StoryRouteLayerComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it("draws an open Act 4 in Alakazam's hand, over its pale stroke, and Acts 1 to 3 as the trail", () => {
        const act4 = CAMPAIGN_ROUTE[3];
        const root = render(beat => beat !== act4.completionBeat);
        const hand = root.querySelector('path.hand-road');
        expect(hand?.getAttribute('data-hand')).toBe('4');
        expect(hand?.classList.contains('hand-current')).toBe(true);
        expect(hand?.classList.contains('segment')).toBe(false);
        expect(root.querySelectorAll('path.hand-road-under')).toHaveLength(1);
        expect(root.querySelectorAll('path.segment')).toHaveLength(3);
    });

    it('draws a locked Act 4 as the locked trail: the road is not on the map yet', () => {
        const root = render(() => false);
        expect(root.querySelector('path.hand-road')).toBeNull();
        expect(root.querySelectorAll('path.segment-locked').length).toBeGreaterThan(0);
    });
});
