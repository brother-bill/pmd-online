import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { NEVER } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { AppEvents, EventBus } from '../../../../shared/events';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import type { LevelUpSummary } from '../../../../shared/types/level-up';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { HudAnnouncerService } from '../hud/hud-announcer.service';
import type { HudBox } from '../hud/hud-fit';
import { LEVEL_UP_TIMING, LevelUpPanelComponent } from './level-up-panel.component';

const line = { from: 10, to: 12 };
const summary = (id: string, toLevel = 6): LevelUpSummary => ({
    id,
    name: id,
    species: 'Pikachu',
    shiny: false,
    fromLevel: 5,
    toLevel,
    stats: { hp: line, atk: line, def: line, spAtk: line, spDef: line, speed: line },
});

/** Where the panel stands, and that a phone or a short picture changes only that. */
describe('LevelUpPanelComponent', () => {
    const phone = signal(false);
    const box = signal<HudBox | null>(null);
    const dialogOpen = signal(false);
    const announce = vi.fn();
    const playAsset = vi.fn();

    beforeEach(() => {
        vi.useFakeTimers();
        phone.set(false);
        box.set({ width: 1920, height: 1080 });
        dialogOpen.set(false);
        announce.mockClear();
        playAsset.mockClear();
        TestBed.configureTestingModule({
            imports: [LevelUpPanelComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: BattleSfxService, useValue: { playAsset } },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
                { provide: LibGamepadService, useValue: { buttonEvents: () => NEVER } },
                { provide: UiSettingsService, useValue: { reduceMotion: signal(false) } },
                { provide: HudAnnouncerService, useValue: { announce } },
                { provide: DungeonTurnStore, useValue: { setLevelUpDismissible: vi.fn() } },
                { provide: DialogService, useValue: { hasOpenDialogs: dialogOpen } },
                { provide: PhoneLayoutService, useValue: { phone, box } },
                { provide: PortraitLoaderService, useValue: {} },
            ],
        });
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    function setUp() {
        const fixture = TestBed.createComponent(LevelUpPanelComponent);
        fixture.detectChanges();
        const raise = (up: LevelUpSummary) => {
            EventBus.emit(AppEvents.LEVEL_UP, up);
            fixture.detectChanges();
        };
        const pass = (ms: number) => {
            vi.advanceTimersByTime(ms);
            fixture.detectChanges();
        };
        const inPlace = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.stage');
        const onScreen = () => document.querySelector<HTMLElement>('.pmd-band-sheet-pane .stage.sheet');
        return { fixture, raise, pass, inPlace, onScreen };
    }
    const INTRO = LEVEL_UP_TIMING.firstRowMs + LEVEL_UP_TIMING.rowStaggerMs * 5 + LEVEL_UP_TIMING.rowFadeMs;
    const WHOLE = INTRO + LEVEL_UP_TIMING.holdMs + LEVEL_UP_TIMING.outMs;

    it('stands in the picture on a computer whose picture holds it', () => {
        const { raise, inPlace, onScreen } = setUp();
        raise(summary('Pikachu'));
        expect(inPlace()?.querySelectorAll('.row').length).toBe(6);
        expect(onScreen()).toBeNull();
    });

    it('stands over the whole screen on a phone, and where the picture is too short', () => {
        const { fixture, raise, inPlace, onScreen } = setUp();
        phone.set(true);
        raise(summary('Pikachu'));
        expect(inPlace()).toBeNull();
        expect(onScreen()?.querySelectorAll('.row').length).toBe(6);
        expect(onScreen()?.getAttribute('aria-hidden')).toBe('true');

        phone.set(false);
        fixture.detectChanges();
        expect(onScreen()).toBeNull();
        box.set({ width: 960, height: 540 });
        fixture.detectChanges();
        expect(onScreen()).not.toBeNull();
    });

    it('leaves no pane behind, and shows the queue one at a time', () => {
        const { raise, pass, onScreen } = setUp();
        phone.set(true);
        raise(summary('Pikachu'));
        raise(summary('Charmander'));
        expect(onScreen()?.querySelector('.name')?.textContent).toBe('Pikachu');
        pass(WHOLE);
        expect(document.querySelectorAll('.pmd-band-sheet-pane').length).toBe(1);
        expect(onScreen()?.querySelector('.name')?.textContent).toBe('Charmander');
        pass(WHOLE);
        expect(document.querySelector('.pmd-band-sheet-pane')).toBeNull();
    });

    it('turning the phone neither says nor sounds it again, nor plays the intro again once it is over', () => {
        const { fixture, raise, pass, inPlace, onScreen } = setUp();
        phone.set(true);
        raise(summary('Pikachu'));
        pass(INTRO);
        expect(onScreen()?.classList).not.toContain('settled');
        phone.set(false);
        fixture.detectChanges();
        expect(inPlace()?.classList).toContain('settled');
        expect(announce).toHaveBeenCalledTimes(1);
        expect(playAsset).toHaveBeenCalledTimes(1);
        // The hold it had left, no more.
        pass(LEVEL_UP_TIMING.holdMs + LEVEL_UP_TIMING.outMs);
        expect(inPlace()).toBeNull();
    });

    it('goes away for any press after the intro, and for none before', () => {
        const { raise, pass, onScreen } = setUp();
        phone.set(true);
        raise(summary('Pikachu'));
        document.dispatchEvent(new Event('pointerdown'));
        pass(INTRO);
        expect(onScreen()).not.toBeNull();
        document.dispatchEvent(new Event('pointerdown'));
        pass(LEVEL_UP_TIMING.outMs);
        expect(onScreen()).toBeNull();
    });

    it('goes away for a left click while the right button is held, which has no pointerdown', () => {
        const { raise, pass, onScreen } = setUp();
        phone.set(true);
        raise(summary('Pikachu'));
        pass(INTRO);
        document.dispatchEvent(new MouseEvent('mousedown', { button: 0, buttons: 1 }));
        pass(LEVEL_UP_TIMING.outMs);
        expect(onScreen()).not.toBeNull();
        document.dispatchEvent(new MouseEvent('mousedown', { button: 0, buttons: 3 }));
        pass(LEVEL_UP_TIMING.outMs);
        expect(onScreen()).toBeNull();
    });

    it('is never over a dialog', () => {
        const { fixture, raise, onScreen } = setUp();
        phone.set(true);
        raise(summary('Pikachu'));
        expect(onScreen()?.classList).not.toContain('under');
        dialogOpen.set(true);
        fixture.detectChanges();
        expect(onScreen()?.classList).toContain('under');
    });
});
