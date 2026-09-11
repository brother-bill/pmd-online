import type { AfterViewInit, OnDestroy } from '@angular/core';
import { ElementRef } from '@angular/core';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Subject } from 'rxjs';
import { SceneService } from '../../../services/scene/scene.service';
import { Scenes } from '../../../../shared/enums/scenes';
import { CommonModule } from '@angular/common';
import { MainMenuOverlayComponent } from '../../../../shared/components/overlays/main-menu-overlay/main-menu-overlay.component';
import { PersonalityQuizOverlayComponent } from '../../../../shared/components/overlays/personality-quiz-overlay/personality-quiz-overlay.component';
import { DungeonHudOverlayComponent } from '../../../../shared/components/overlays/dungeon-hud-overlay/dungeon-hud-overlay.component';
import { HubMenuComponent } from '../../../../shared/components/overlays/hub-menu/hub-menu.component';
import { FishingOverlayComponent } from '../../../../shared/components/overlays/fishing/fishing-overlay.component';
import { DebugMenuComponent } from '../../../../shared/components/overlays/debug-menu/debug-menu.component';
import { HomeEditorComponent } from '../../../../shared/components/overlays/home-editor/home-editor.component';
import { TouchDeviceService } from '../../../services/touch-device/touch-device.service';

/**
 * Smallest --ui-scale the HUD may shrink to.
 *
 * Below this the design-space text (authored px x --ui-font-scale 3) stops
 * being readable: a portrait phone's raw fit scale is ~0.167, which renders
 * a 12px label at 6 real pixels. 0.42 puts it at ~15px. The design box is
 * sized to the container (--ui-box-w/h), so flooring the scale costs
 * on-screen area for the HUD rather than pushing it off the edge.
 */
const MIN_HUD_SCALE = 0.42;

@Component({
    selector: 'app-ui-overlay',
    templateUrl: './base-ui-overlay.component.html',
    styleUrls: ['./base-ui-overlay.component.scss'],
    standalone: true,
    imports: [
        CommonModule,
        MainMenuOverlayComponent,
        PersonalityQuizOverlayComponent,
        DungeonHudOverlayComponent,
        HubMenuComponent,
        FishingOverlayComponent,
        DebugMenuComponent,
        HomeEditorComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BaseUiOverlayComponent implements AfterViewInit, OnDestroy {
    private elementRef = inject(ElementRef);
    private readonly touchDevice = inject(TouchDeviceService);

    // Expose Scenes to the template
    protected readonly Scenes = Scenes;

    currentScene$ = inject(SceneService).getSceneChanges();

    private destroy$ = new Subject<void>();
    private resizeObserver!: ResizeObserver;

    ngAfterViewInit() {
        this.resizeObserver = new ResizeObserver(entries => {
            for (const entry of entries) {
                const containerWidth = entry.contentRect.width;
                const containerHeight = entry.contentRect.height;
                // Compute scale factors based on design dimensions (1920 x 1080)
                const scaleX = containerWidth / 1920;
                const scaleY = containerHeight / 1080;
                // To ensure the overlay never overflows, choose the smaller factor.
                const fitScale = Math.min(scaleX, scaleY);
                // ...but never shrink past legibility. HUD text is authored in
                // design px and multiplied by --ui-font-scale (3), so a 12px
                // label is 36 design px; at the raw fit scale of a portrait
                // phone (~0.167) that renders at SIX pixels. The floor is what
                // makes portrait readable — measured before this: status panel
                // 38x28, minimap 56x33, party sidebar 28x15.
                const scale = Math.max(fitScale, MIN_HUD_SCALE);
                // Set on :root so screen-space UI (CDK dialogs portaled to the
                // body-level overlay container) can scale too, not just this
                // overlay's descendants.
                const root = document.documentElement;
                root.style.setProperty('--ui-scale', scale.toString());
                // The design box is sized to the CONTAINER rather than pinned
                // at 1920x1080, so `right: 16px` lands on the real right edge
                // instead of the edge of a box that overflows the screen.
                // Where the fit scale already wins (every desktop, any 16:9
                // container) this computes to exactly 1920x1080 — unchanged.
                root.style.setProperty('--ui-box-w', `${containerWidth / scale}px`);
                root.style.setProperty('--ui-box-h', `${containerHeight / scale}px`);
                // CDK dialog panes zoom by 3x the canvas scale — the same
                // effective magnification as .overlay-wrapper (transform:
                // scale(--ui-scale) with its local --ui-font-scale: 3).
                // On touch devices the canvas-follow value drops below 1
                // (portrait phone ≈ 0.6) — dialogs rendered SMALLER than
                // authored and were unreadable. Floor the zoom there:
                // dialog text never shrinks below ~1.3x author size (WCAG
                // readability), while dvh/dvw caps (× zoom-inv) keep every
                // pane inside the visible viewport regardless of the floor.
                const zoom = this.touchDevice.isTouchDevice()
                    ? Math.max(scale * 3, 1.3)
                    : scale * 3;
                root.style.setProperty('--ui-dialog-zoom', zoom.toString());
                // Inside a zoomed pane vh/vw are multiplied by the zoom factor;
                // viewport-relative caps multiply by this to undo that.
                root.style.setProperty('--ui-dialog-zoom-inv', (1 / zoom).toString());
            }
        });
        this.resizeObserver.observe(this.elementRef.nativeElement);
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
        if (this.resizeObserver) {
            this.resizeObserver.disconnect();
        }
        const root = document.documentElement;
        root.style.removeProperty('--ui-scale');
        root.style.removeProperty('--ui-box-w');
        root.style.removeProperty('--ui-box-h');
        root.style.removeProperty('--ui-dialog-zoom');
        root.style.removeProperty('--ui-dialog-zoom-inv');
    }
}
