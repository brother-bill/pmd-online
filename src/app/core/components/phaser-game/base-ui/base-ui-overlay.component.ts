import { TutorialSkipComponent } from '../../../../shared/components/overlays/tutorial-skip/tutorial-skip.component';
import type { AfterViewInit, OnDestroy } from '@angular/core';
import { ElementRef } from '@angular/core';
import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { Subject } from 'rxjs';
import { SceneService } from '../../../services/scene/scene.service';
import { Scenes } from '../../../../shared/enums/scenes';
import { CommonModule } from '@angular/common';
import { MainMenuOverlayComponent } from '../../../../shared/components/overlays/main-menu-overlay/main-menu-overlay.component';
import { PersonalityQuizOverlayComponent } from '../../../../shared/components/overlays/personality-quiz-overlay/personality-quiz-overlay.component';
import { DungeonHudOverlayComponent } from '../../../../shared/components/overlays/dungeon-hud-overlay/dungeon-hud-overlay.component';
import { HubMenuComponent } from '../../../../shared/components/overlays/hub-menu/hub-menu.component';
import { RhythmOverlayComponent } from '../../../../shared/components/overlays/rhythm/rhythm-overlay.component';
import { RestaurantHudComponent } from '../../../../shared/components/overlays/restaurant/hud/restaurant-hud.component';
import { RestaurantPlanningDockComponent } from '../../../../shared/components/overlays/restaurant/planning/restaurant-planning-dock.component';
import { ColosseumHudComponent } from '../../../../shared/components/overlays/colosseum/colosseum-hud.component';
import { ColosseumPlacementComponent } from '../../../../shared/components/overlays/colosseum-placement/colosseum-placement.component';
import { DebugMenuComponent } from '../../../../shared/components/overlays/debug-menu/debug-menu.component';
import { HomeEditorComponent } from '../../../../shared/components/overlays/home-editor/home-editor.component';
import { HubClockComponent } from '../../../../shared/components/overlays/hub-clock/hub-clock.component';
import { HubOnlineBadgeComponent } from '../../../../shared/components/overlays/hub-online-badge/hub-online-badge.component';
import { WorldMapOverlayComponent } from '../../../../shared/components/overlays/world-map/world-map-overlay.component';
import { UI_SCALE_VARS, computeUiScaleVars } from '../../../../shared/config/ui-scale.config';
import { UiSettingsService } from '../../../services/ui-settings/ui-settings.service';
import { SceneLoadingCurtainComponent } from '../../../../shared/components/overlays/scene-loading/scene-loading-curtain.component';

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
        RhythmOverlayComponent,
        RestaurantHudComponent,
        RestaurantPlanningDockComponent,
        ColosseumHudComponent,
        ColosseumPlacementComponent,
        DebugMenuComponent,
        HomeEditorComponent,
        WorldMapOverlayComponent,
        TutorialSkipComponent,
        HubClockComponent,
        HubOnlineBadgeComponent,
        SceneLoadingCurtainComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BaseUiOverlayComponent implements AfterViewInit, OnDestroy {
    private elementRef = inject(ElementRef);
    private readonly uiSettings = inject(UiSettingsService);

    // Expose Scenes to the template
    protected readonly Scenes = Scenes;

    protected readonly currentScene = inject(SceneService).currentScene;

    /** The café scene is up — the trigger that first fetches its HUD and planning dock. */
    protected readonly inCafe = computed(() => this.currentScene()?.scene?.key === Scenes.Restaurant);
    protected readonly inColosseum = computed(() => this.currentScene()?.scene?.key === Scenes.Colosseum);

    private destroy$ = new Subject<void>();
    private resizeObserver!: ResizeObserver;

    /** Last measured container, so a preference change can republish. */
    private containerWidth = 0;
    private containerHeight = 0;

    constructor() {
        // The player's magnification preference applies LIVE: the setting is
        // changed from a dialog that is itself zoomed by what this publishes,
        // so it has to be republished on the signal rather than on the next
        // resize (which may never come).
        effect(() => {
            this.uiSettings.scale();
            if (this.containerWidth > 0) this.publish();
        });
    }

    ngAfterViewInit() {
        this.resizeObserver = new ResizeObserver(entries => {
            for (const entry of entries) {
                this.containerWidth = entry.contentRect.width;
                this.containerHeight = entry.contentRect.height;
                this.publish();
            }
        });
        this.resizeObserver.observe(this.elementRef.nativeElement);
    }

    /**
     * Push the model onto `:root`.
     *
     * One model, one floor, one place it is computed — see
     * shared/config/ui-scale.config.ts. Both magnification chains (this
     * overlay's transform + --ui-font-scale, and the CDK panes' zoom) read
     * the properties it returns, so they cannot disagree about how big "3x"
     * is, and the player's preference is folded in there rather than here so
     * that it reaches both of them by construction.
     */
    private publish(): void {
        const vars = computeUiScaleVars(
            this.containerWidth,
            this.containerHeight,
            this.uiSettings.scale(),
        );
        // Set on :root, not on the wrapper: dialogs portal out to the
        // body-level CDK overlay container and would never see them on a
        // descendant of this component.
        const root = document.documentElement;
        for (const name of UI_SCALE_VARS) {
            root.style.setProperty(name, vars[name]);
        }
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
        if (this.resizeObserver) {
            this.resizeObserver.disconnect();
        }
        const root = document.documentElement;
        for (const name of UI_SCALE_VARS) {
            root.style.removeProperty(name);
        }
    }
}
