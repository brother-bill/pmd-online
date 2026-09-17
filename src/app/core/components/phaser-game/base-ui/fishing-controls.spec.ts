import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { FishingOverlayComponent } from '../../../../shared/components/overlays/fishing/fishing-overlay.component';
import { Scenes } from '../../../../shared/enums/scenes';
import { DialogService } from '../../../services/dialog/dialog.service';
import { FishingService, type FishingUiPhase } from '../../../services/fishing/fishing.service';
import { InputDeviceService } from '../../../services/input/input-device.service';
import { SceneService } from '../../../services/scene/scene.service';
import { BaseUiOverlayComponent } from './base-ui-overlay.component';

// Keep the real scene-switch template and fishing controls. Other scene
// overlays are irrelevant here and bring their own game/save dependencies.
describe('fishing controls in the southern district', () => {
    const phase = signal<FishingUiPhase>('idle');
    const buttons = new Subject<{ action: string; type: string }>();
    const press = vi.fn();
    const end = vi.fn(() => phase.set('idle'));

    beforeEach(() => {
        phase.set('bite');
        press.mockClear();
        end.mockClear();
        vi.stubGlobal('ResizeObserver', class {
            observe() {}
            disconnect() {}
        });
        TestBed.configureTestingModule({
            providers: [
                { provide: SceneService, useValue: { getSceneChanges: () => new BehaviorSubject({ scene: { key: Scenes.DistrictSouth } }) } },
                { provide: FishingService, useValue: {
                    active: () => phase() !== 'idle', phase,
                    snapshot: () => ({ progress: 0, tension: 0, pulling: false }),
                    simpleReel: () => false, messages: () => [], press,
                    release: vi.fn(), end,
                } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: InputDeviceService, useValue: { choose: (keyboard: string) => keyboard } },
                { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
                { provide: LibGamepadService, useValue: {
                    registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => buttons,
                } },
            ],
        });
        TestBed.overrideComponent(BaseUiOverlayComponent, {
            set: { imports: [CommonModule, FishingOverlayComponent], schemas: [NO_ERRORS_SCHEMA] },
        });
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
    });

    it('renders the fishing controls where the pond actually lives and accepts the bite', () => {
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.fishing')).not.toBeNull();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
        expect(press).toHaveBeenCalledOnce();
        expect(fixture.nativeElement.querySelector('.mode-label')?.textContent).toContain('story.fishing.ui.active');
    });

    it('leaves native Space activation available on the focused cancel button', () => {
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        const leave = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
            .find(button => button.textContent?.includes('story.fishing.ui.leave'))!;
        leave.focus();
        const key = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
        leave.dispatchEvent(key);
        expect(document.activeElement).toBe(leave);
        expect(key.defaultPrevented).toBe(false);
        const keyup = new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true });
        leave.dispatchEvent(keyup);
        expect(keyup.defaultPrevented).toBe(false);
        expect(press).not.toHaveBeenCalled();
    });

    for (const state of ['starting', 'wait', 'bite', 'reel', 'landed', 'missed', 'escaped'] as const) {
        for (const input of ['Escape', 'B', 'button'] as const) {
            it(`can leave ${state} using ${input}`, () => {
                phase.set(state);
                const fixture = TestBed.createComponent(BaseUiOverlayComponent);
                fixture.detectChanges();
                if (input === 'Escape') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                else if (input === 'B') buttons.next({ action: 'fishingLeave', type: 'down' });
                else {
                    const leave = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
                        .find(button => button.textContent?.includes('story.fishing.ui.leave'));
                    expect(leave).toBeDefined();
                    leave!.click();
                }
                fixture.detectChanges();
                expect(end).toHaveBeenCalledOnce();
                expect(fixture.nativeElement.querySelector('.fishing')).toBeNull();
            });
        }
    }
});
