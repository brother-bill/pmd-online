import { afterEach, describe, expect, it } from 'vitest';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakeMediaMatcher } from '../../../../testing/fake-media-matcher';
import { UI_PHONE_LAYOUT_QUERY } from '../../../shared/config/ui-scale.config';
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system';
import { DungeonHudOverlayComponent } from '../../../shared/components/overlays/dungeon-hud-overlay/dungeon-hud-overlay.component';
import { PhoneLayoutService } from './phone-layout.service';
import { TranslationService } from '@singularity/ngx-utils';

/**
 * Owner playtest 2026-10-07, a 480x320 phone on the Bidoof scene: the HUD's
 * corners covered half the canvas's height and the story box most of the
 * rest. A phone folds the corners while a scene is scripted; anywhere else
 * they stay, and they come back the moment the scene ends.
 */
describe('PhoneLayoutService', () => {
    function setup(phone: boolean) {
        const media = new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: phone });
        // The HUD overlay speaks through TranslationService (doc 69 §6.1)
        TestBed.configureTestingModule({
            providers: [media.provider(), { provide: TranslationService, useValue: { instant: (key: string) => key } }],
        });
        const store = TestBed.inject(DungeonTurnStore);
        return { media, store, layout: TestBed.inject(PhoneLayoutService) };
    }

    afterEach(() => TestBed.resetTestingModule());

    it('folds the HUD on a phone, on a floor, while a scene is scripted — and only then', () => {
        const { media, store, layout } = setup(true);
        expect(layout.phone()).toBe(true);
        expect(layout.hudFolded()).toBe(false);

        store.startDungeon();
        expect(layout.hudFolded()).toBe(false);
        store.setCutsceneActive(true);
        expect(layout.hudFolded()).toBe(true);

        // A phone turned into a tablet's size mid-scene gets its HUD back.
        media.set(UI_PHONE_LAYOUT_QUERY, false);
        expect(layout.hudFolded()).toBe(false);
        media.set(UI_PHONE_LAYOUT_QUERY, true);

        store.setCutsceneActive(false);
        expect(layout.hudFolded()).toBe(false);
    });

    it('never folds it off a phone', () => {
        const { store, layout } = setup(false);
        store.startDungeon();
        store.setCutsceneActive(true);
        expect(layout.hudFolded()).toBe(false);
    });

    it('is what the HUD overlay folds its bottom bar (the leader), map and team rail on', () => {
        TestBed.overrideComponent(DungeonHudOverlayComponent, {
            set: { imports: [], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
        });
        const { store } = setup(true);
        const fixture = TestBed.createComponent(DungeonHudOverlayComponent);
        store.startDungeon();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const folded = () =>
            ['.bar-slot', '.map-slot', '.party-region'].map(sel =>
                host.querySelector(sel)!.classList.contains('folded'),
            );
        expect(folded()).toEqual([false, false, false]);

        store.setCutsceneActive(true);
        fixture.detectChanges();
        expect(folded()).toEqual([true, true, true]);

        store.setCutsceneActive(false);
        fixture.detectChanges();
        expect(folded()).toEqual([false, false, false]);
    });
});
