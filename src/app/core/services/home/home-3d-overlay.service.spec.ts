import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { Home3dOverlayService, type Home3dSceneFacts } from './home-3d-overlay.service';
import { HomeRendererPreferenceService } from './home-renderer-preference.service';

describe('Home3dOverlayService visit-owned yard facts', () => {
    it('preserves exact mounted facts and ignores an old visit detaching after replacement', () => {
        TestBed.configureTestingModule({ providers: [Home3dOverlayService,
            { provide: HomeRendererPreferenceService, useValue: { setRenderer: vi.fn() } },
        ] });
        const overlay = TestBed.inject(Home3dOverlayService);
        const supports = Object.freeze([{ at: { x: 0, y: 0, w: 8, h: 24 }, source: { x: 0, y: 0, w: 8, h: 24 } }]);
        const old: Home3dSceneFacts = { style: 'house', residents: [], yard: { ground: null, house: null, supports } };
        const next: Home3dSceneFacts = { style: 'house', residents: [], yard: { ground: null, house: null, supports: [] } };
        const detach = overlay.attachScene({ room: () => undefined, facts: () => old, frame: () => null });
        expect(overlay.sceneFacts()?.yard?.supports).toBe(supports);
        overlay.attachScene({ room: () => undefined, facts: () => next, frame: () => null });
        detach(); expect(overlay.sceneFacts()).toBe(next);
        expect(overlay.sceneFacts()?.yard?.supports).toEqual([]);
    });
});
