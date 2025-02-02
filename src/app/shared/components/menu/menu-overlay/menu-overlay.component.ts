import { Component, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CdkMenuModule } from '@angular/cdk/menu';
import { Observable, combineLatest } from 'rxjs';
import { map } from 'rxjs/operators';
import { MenuControllerService } from '@core/services/input/menu/menu-controller.service';
import { UiOverlayAssetLoaderService } from '@core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { SceneService } from '@core/services/scene/scene.service';
import { Scenes } from '@shared/enums/scenes';
import { PersonalityQuizScene } from '@core/components/phaser-game/scenes/personality-quiz-scene';
import { LoggerService } from '@core/services/logger/logger.service';

@Component({
    selector: 'app-menu-overlay',
    standalone: true,
    imports: [CommonModule, CdkMenuModule],
    template: `
        <div
            class="menu-container"
            [style.border-image]="borderStyle$ | async"
            cdkMenu
            role="menu">
            <button
                *ngFor="
                    let item of menuController.currentMenu$ | async;
                    let i = index
                "
                cdkMenuItem
                [class.selected]="i === (menuController.selectedIndex$ | async)"
                (mouseenter)="onItemHover(i)"
                (click)="onItemClick(i)">
                {{ item.label }}
            </button>
        </div>
        <div
            class="menu-description"
            [style.border-image]="borderStyle$ | async">
            {{ currentDescription$ | async }}
        </div>
    `,
    styleUrls: ['./menu-overlay.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MenuOverlayComponent {
    currentDescription$: Observable<string>;
    borderStyle$: Observable<string | null>;

    constructor(
        public menuController: MenuControllerService,
        private uiOverlayAssetLoaderService: UiOverlayAssetLoaderService,
        private sceneService: SceneService,
        private logger: LoggerService,
    ) {
        this.borderStyle$ = this.uiOverlayAssetLoaderService.borderState$.pipe(
            map(state => state.style),
        );
        this.currentDescription$ = combineLatest([
            this.menuController.currentMenu$,
            this.menuController.selectedIndex$,
        ]).pipe(
            map(([menu, index]) => {
                const item = menu[index];
                return item && item.description ? item.description : '';
            }),
        );
    }

    onItemHover(index: number): void {
        // Delegate hover to the service so that selected index is updated
        this.menuController.setSelectedIndex(index);
        this.sceneService
            .getCurrentScene()
            ?.sound.play('menuSelect', { volume: 0.1 });
    }

    onItemClick(index: number): void {
        this.menuController.setSelectedIndex(index);
        this.menuController.selectCurrent();
    }
}
