import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    OnDestroy,
    OnInit,
} from '@angular/core';
import Phaser from 'phaser';
import { CommonModule } from '@angular/common';
import { MainMenuScene } from '../main-menu-scene';
import { SceneService } from '../../../core/services/scene/scene.service';
import { PersonalityQuizScene } from '../../personality-quiz/personality-quiz-scene';
import { HubWorldScene } from '../../hub-world/hub-world-scene';
import { DungeonScene } from '../../dungeon/dungeon-scene';
import { BehaviorSubject, interval, Subject } from 'rxjs';
import { filter, map, takeUntil } from 'rxjs/operators';
import { AppEvents, EventBus } from '../../../shared/events';

@Component({
    selector: 'app-main-menu-ui-overlay',
    templateUrl: 'main-menu-ui-overlay.component.html',
    styleUrls: ['./main-menu-ui-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainMenuUiOverlayComponent implements OnInit, OnDestroy {
    private destroy$ = new Subject<void>();
    menuItems = ['New Game', 'Continue', 'Settings'];
    selectedIndex = 0;

    constructor(private cdr: ChangeDetectorRef) {}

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
