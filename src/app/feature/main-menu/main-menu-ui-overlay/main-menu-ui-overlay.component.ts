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

@Component({
    selector: 'app-main-menu-ui-overlay',
    templateUrl: 'main-menu-ui-overlay.component.html',
    styleUrls: ['./main-menu-ui-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainMenuUiOverlayComponent implements OnInit, OnDestroy {
    constructor(private sceneService: SceneService) {}

    ngOnInit() {}

    ngOnDestroy() {}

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
