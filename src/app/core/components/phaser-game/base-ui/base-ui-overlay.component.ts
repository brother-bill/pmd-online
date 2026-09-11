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
import { UI_SCALE_VARS, computeUiScaleVars } from '../../../../shared/config/ui-scale.config';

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

    // Expose Scenes to the template
    protected readonly Scenes = Scenes;

    currentScene$ = inject(SceneService).getSceneChanges();

    private destroy$ = new Subject<void>();
    private resizeObserver!: ResizeObserver;

    ngAfterViewInit() {
        this.resizeObserver = new ResizeObserver(entries => {
            for (const entry of entries) {
                // One model, one floor, one place it is computed — see
                // shared/config/ui-scale.config.ts. Both magnification chains
                // (this overlay's transform + --ui-font-scale, and the CDK
                // panes' zoom) read the properties it returns, so they cannot
                // disagree about how big "3x" is.
                const vars = computeUiScaleVars(
                    entry.contentRect.width,
                    entry.contentRect.height,
                );
                // Set on :root, not on the wrapper: dialogs portal out to the
                // body-level CDK overlay container and would never see them
                // on a descendant of this component.
                const root = document.documentElement;
                for (const name of UI_SCALE_VARS) {
                    root.style.setProperty(name, vars[name]);
                }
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
        for (const name of UI_SCALE_VARS) {
            root.style.removeProperty(name);
        }
    }
}
