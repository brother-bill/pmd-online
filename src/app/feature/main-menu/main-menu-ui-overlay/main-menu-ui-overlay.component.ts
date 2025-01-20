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

@Component({
    selector: 'app-main-menu-ui-overlay',
    templateUrl: 'main-menu-ui-overlay.component.html',
    styleUrls: ['./main-menu-ui-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainMenuUiOverlayComponent implements OnInit, OnDestroy {
    selectedIndex = 0;
    gamepadConnected = new BehaviorSubject(false);
    options = [
        { label: 'New Game', action: () => this.changeScene() },
        { label: 'Continue', action: () => this.changeScene() },
        { label: 'Settings', action: () => this.changeScene() },
    ];

    // Add destroy$ for cleanup
    private destroy$ = new Subject<void>();

    constructor(
        private sceneService: SceneService,
        private cdr: ChangeDetectorRef,
    ) {}

    ngOnInit() {
        const scene = this.sceneService.getCurrentScene();
        if (scene instanceof MainMenuScene) {
            const inputManager = scene.getInputManager();

            // Handle input with throttling
            inputManager
                .getUIState()
                .pipe(takeUntil(this.destroy$))
                .subscribe(state => {
                    if (state.menuNavigation.up && this.selectedIndex > 0) {
                        this.selectedIndex--;
                    }
                    if (
                        state.menuNavigation.down &&
                        this.selectedIndex < this.options.length - 1
                    ) {
                        this.selectedIndex++;
                    }
                    if (state.menuNavigation.select) {
                        this.onSelect(this.selectedIndex);
                    }
                    console.log('UI state:', state);
                    this.cdr.markForCheck();
                });
        }
    }

    onSelect(index: number) {
        this.options[index].action();
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }

    changeScene() {
        const scene = this.sceneService.getCurrentScene();
        if (
            scene instanceof MainMenuScene ||
            scene instanceof PersonalityQuizScene ||
            scene instanceof HubWorldScene ||
            scene instanceof DungeonScene
        ) {
            scene.changeScene();
        }
    }
}
