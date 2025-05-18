import {
    Component,
    ChangeDetectionStrategy,
    OnInit,
    Renderer2,
    ElementRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { CdkMenuModule } from '@angular/cdk/menu';
import { Observable, combineLatest } from 'rxjs';
import { map, tap } from 'rxjs/operators';
import { MenuControllerService } from '../../../../core/services/menu/menu-controller.service';
import { UiOverlayAssetLoaderService } from '../../../../core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { LoggerService } from '../../../../core/services/logger/logger.service';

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
export class MenuOverlayComponent implements OnInit {
    currentDescription$: Observable<string>;
    borderStyle$: Observable<string | null>;

    constructor(
        public menuController: MenuControllerService,
        private uiOverlayAssetLoaderService: UiOverlayAssetLoaderService,
        private sceneService: SceneService,
        private logger: LoggerService,
        private renderer: Renderer2,
        private elementRef: ElementRef,
    ) {
        this.borderStyle$ = this.uiOverlayAssetLoaderService.borderState$.pipe(
            map(state => state.style),
        );

        // Subscribe to cursor state changes and update CSS variable
        this.uiOverlayAssetLoaderService.cursorState$
            .pipe(
                tap(state => {
                    if (state.status === 'loaded' && state.url) {
                        // Set the CSS variable for the cursor
                        document.documentElement.style.setProperty(
                            '--cursor-image-url',
                            `url('${state.url}')`,
                        );
                    }
                }),
            )
            .subscribe();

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

    ngOnInit(): void {
        // Load the cursor image at component initialization
        this.uiOverlayAssetLoaderService.loadCursorImage('ui/Cursor.png');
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
