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
                const containerWidth = entry.contentRect.width;
                const containerHeight = entry.contentRect.height;
                // Compute scale factors based on design dimensions (1920 x 1080)
                const scaleX = containerWidth / 1920;
                const scaleY = containerHeight / 1080;
                // To ensure the overlay never overflows, choose the smaller factor.
                const scale = Math.min(scaleX, scaleY);
                console.info('Container:', containerWidth, containerHeight, 'Scale:', scale);
                (this.elementRef.nativeElement as HTMLElement).style.setProperty(
                    '--ui-scale',
                    scale.toString(),
                );

                // For example, if the overall scale is above 1 (large screen),
                // apply an extra multiplier to fonts. Adjust the factor as needed.
                const fontMultiplier = scale > 1 ? scale : scale;
                (this.elementRef.nativeElement as HTMLElement).style.setProperty(
                    '--ui-font-scale',
                    fontMultiplier.toString(),
                );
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
    }
}
