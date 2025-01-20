import {
    ChangeDetectionStrategy,
    Component,
    OnDestroy,
    OnInit,
} from '@angular/core';
import Phaser from 'phaser';
import { CommonModule } from '@angular/common';
import { MainMenu } from '../../../core/components/phaser-game/scenes/main-menu';
import { SceneService } from '../../../core/services/scene/scene.service';
import { PersonalityQuiz } from '../../../core/components/phaser-game/scenes/personality-quiz';
import { HubWorld } from '../../../core/components/phaser-game/scenes/hub-world';
import { DungeonScene } from '../../../core/components/phaser-game/scenes/dungeon/dungeon-scene';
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
    private lastInputTime = 0;
    private readonly INPUT_DELAY = 200; // ms between inputs

    // Add destroy$ for cleanup
    private destroy$ = new Subject<void>();

    constructor(private sceneService: SceneService) {}

    ngOnInit() {
        const scene = this.sceneService.getCurrentScene();
        if (scene instanceof MainMenu) {
            const inputManager = scene.getInputManager();

            // Check gamepad connection status less frequently
            interval(1000)
                .pipe(
                    takeUntil(this.destroy$),
                    map(() => inputManager.isGamepadAvailable()),
                )
                .subscribe(available => {
                    this.gamepadConnected.next(available);
                });

            // Handle input with throttling
            inputManager
                .getUIState()
                .pipe(
                    takeUntil(this.destroy$),
                    filter(() => {
                        const now = Date.now();
                        if (now - this.lastInputTime >= this.INPUT_DELAY) {
                            this.lastInputTime = now;
                            return true;
                        }
                        return false;
                    }),
                )
                .subscribe(state => {
                    let stateChanged = false;

                    if (state.menuNavigation.up && this.selectedIndex > 0) {
                        this.selectedIndex--;
                        stateChanged = true;
                    }
                    if (
                        state.menuNavigation.down &&
                        this.selectedIndex < this.options.length - 1
                    ) {
                        this.selectedIndex++;
                        stateChanged = true;
                    }
                    if (state.menuNavigation.select) {
                        this.onSelect(this.selectedIndex);
                        stateChanged = true;
                    }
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
            scene instanceof MainMenu ||
            scene instanceof PersonalityQuiz ||
            scene instanceof HubWorld ||
            scene instanceof DungeonScene
        ) {
            scene.changeScene();
        }
    }
}
