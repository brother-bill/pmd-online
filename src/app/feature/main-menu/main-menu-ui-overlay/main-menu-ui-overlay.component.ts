import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    OnDestroy,
    OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { AppEvents, EventBus } from '../../../shared/events';
import { Observable, Subject } from 'rxjs';
import { TranslocoPipe } from '@jsverse/transloco';
import { UiOverlayAssetLoaderService } from '../../../core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { map } from 'rxjs/operators';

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
    ) {
        this.borderStyle$ = this.uiOverlayAssetLoaderService.borderState$.pipe(
            map(state => state.style),
        );
    }

    ngOnInit() {
        // Listen for menu selection changes from the scene
        EventBus.on(
            AppEvents.MENU_SELECTION_CHANGED,
            this.onSelectionChangedHandler,
        );
    }

    private onSelectionChangedHandler = (index: number) => {
        this.selectedIndex = index;
        this.cdr.markForCheck();
    };

    onItemClick(index: number) {
        console.log('index', index);
        this.selectedIndex = index;
        EventBus.emit(AppEvents.MENU_ITEM_SELECTED, index);
    }

    ngOnDestroy() {
        EventBus.off(
            AppEvents.MENU_SELECTION_CHANGED,
            this.onSelectionChangedHandler,
        );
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
