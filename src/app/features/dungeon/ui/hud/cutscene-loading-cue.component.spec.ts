import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../../shared/config/balance.config';
import { CutsceneLoadingCueService } from '../../../../core/services/scene/cutscene-loading-cue.service';
import { CutsceneLoadingCueComponent } from './cutscene-loading-cue.component';
import { HudAnnouncerService } from './hud-announcer.service';

describe('CutsceneLoadingCueComponent', () => {
    let cue: CutsceneLoadingCueService;
    let announce: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.useFakeTimers();
        announce = vi.fn();
        TestBed.configureTestingModule({
            imports: [CutsceneLoadingCueComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: HudAnnouncerService, useValue: { announce } },
            ],
        });
        cue = TestBed.inject(CutsceneLoadingCueService);
    });

    afterEach(() => {
        cue.clear();
        vi.useRealTimers();
    });

    it('appears past the threshold with the spinner, is announced once, and is gone when the scene speaks', async () => {
        const fixture = TestBed.createComponent(CutsceneLoadingCueComponent);
        const host = fixture.nativeElement as HTMLElement;
        void cue.track(new Promise(() => undefined));
        fixture.detectChanges();
        expect(host.querySelector('.cue')).toBeNull();

        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneAssets.cueAfterMs);
        fixture.detectChanges();
        const panel = host.querySelector<HTMLElement>('.cue');
        expect(panel?.textContent?.trim()).toBe('dungeon.hud.cutscene_loading');
        expect(panel?.querySelector('lib-spinner')).not.toBeNull();
        // The panel is for the eye; the HUD's live region says it, once.
        expect(panel?.getAttribute('aria-hidden')).toBe('true');
        expect(announce).toHaveBeenCalledExactlyOnceWith('dungeon.hud.cutscene_loading');
        expect(getComputedStyle(host).pointerEvents).toBe('none');

        cue.clear();
        fixture.detectChanges();
        expect(host.querySelector('.cue')).toBeNull();
        expect(announce).toHaveBeenCalledOnce();
    });
});
