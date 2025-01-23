import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    OnDestroy,
    OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Observable, Subject } from 'rxjs';
import { TranslocoPipe } from '@jsverse/transloco';
import { UiOverlayAssetLoaderService } from '../../../core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { map, takeUntil } from 'rxjs/operators';
import { MenuController } from '../../../core/services/input/input-manager/menu-controller';

@Component({
    selector: 'app-main-menu-ui-overlay',
    templateUrl: 'main-menu-ui-overlay.component.html',
    styleUrls: ['./main-menu-ui-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule, TranslocoPipe],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainMenuUiOverlayComponent implements OnInit, OnDestroy {
    private destroy$ = new Subject<void>();
    menuItems = ['New Game', 'Continue', 'Settings'];
    selectedIndex = 0;
    borderStyle$: Observable<string | null>;

    constructor(
        private cdr: ChangeDetectorRef,
        private uiOverlayAssetLoaderService: UiOverlayAssetLoaderService,
        private menuController: MenuController,
    ) {
        this.borderStyle$ = this.uiOverlayAssetLoaderService.borderState$.pipe(
            map(state => state.style),
        );
    }

    ngOnInit() {
        // Listen for menu selection changes from the scene
        this.menuController
            .getCurrentIndex()
            .pipe(takeUntil(this.destroy$))
            .subscribe(index => {
                this.selectedIndex = index;
                this.cdr.markForCheck();
            });
    }

    onItemClick(index: number) {
        this.menuController.select(index);
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }

    // changeScene() {
    //     const scene = this.sceneService.getCurrentScene();
    //     if (
    //         scene instanceof MainMenuScene ||
    //         scene instanceof PersonalityQuizScene ||
    //         scene instanceof HubWorldScene ||
    //         scene instanceof DungeonScene
    //     ) {
    //         scene.changeScene();
    //     }
    // }
}
