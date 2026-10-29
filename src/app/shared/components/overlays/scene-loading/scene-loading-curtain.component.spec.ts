import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { SceneLoadingCurtainComponent } from './scene-loading-curtain.component';
import { SceneLoadingService } from '../../../../core/services/scene/scene-loading.service';
import { CONNECTION_HEALTH } from '../../../../core/services/scene/connection-health';

/**
 * The curtain is never in the way (the revert of #1172: build-sites run
 * 40656350368 had 47 e2e failures, "click on colosseum-speed-3 blocked by
 * <div class='curtain covering'>"). Whatever state it is in, a click passes
 * through it to the scene under it; only the stall's own buttons take one.
 */
describe('SceneLoadingCurtainComponent', () => {
    let loading: SceneLoadingService;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        TestBed.configureTestingModule({
            imports: [SceneLoadingCurtainComponent],
            providers: [
                { provide: CONNECTION_HEALTH, useValue: signal('good') },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: LibGamepadService, useValue: {
                    registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject(),
                } },
            ],
        });
        loading = TestBed.inject(SceneLoadingService);
    });

    afterEach(() => {
        loading.clear();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    function render() {
        const fixture = TestBed.createComponent(SceneLoadingCurtainComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('takes no pointer input while covering, loading or lifting', () => {
        loading.begin('RestaurantScene', { title: { place: { key: 'story.loading.place.restaurant' } }, cover: true });
        const host = render();
        const curtain = host.querySelector<HTMLElement>('.curtain')!;
        expect(curtain.classList.contains('covering')).toBe(true);
        expect(getComputedStyle(curtain).pointerEvents).toBe('none');
        expect(getComputedStyle(host).pointerEvents).toBe('none');
    });

    it('only the stall buttons take a click', () => {
        loading.begin('ClubScene', { retry: vi.fn(), exit: vi.fn() });
        loading.fail('ClubScene');
        const host = render();
        const actions = host.querySelector<HTMLElement>('.actions')!;
        expect(getComputedStyle(host.querySelector<HTMLElement>('.curtain')!).pointerEvents).toBe('none');
        expect(getComputedStyle(actions).pointerEvents).toBe('auto');
        expect(actions.querySelectorAll('button')).toHaveLength(2);
    });

    it('renders nothing once the curtain is up', async () => {
        loading.begin('PlotScene');
        const arrived = loading.arrive('PlotScene');
        await vi.advanceTimersByTimeAsync(1_000);
        await arrived;
        expect(render().querySelector('.curtain')).toBeNull();
    });
});
