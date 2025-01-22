import Phaser from 'phaser';
import {
    ChangeDetectionStrategy,
    Component,
    OnDestroy,
    OnInit,
} from '@angular/core';
import { Boot } from './scenes/boot';
import { Preloader } from './scenes/preloader';
import { PersonalityQuizScene } from '../../../feature/personality-quiz/personality-quiz-scene';
import { DungeonScene } from '../../../feature/dungeon/dungeon-scene';
import { HubWorldScene } from '../../../feature/hub-world/hub-world-scene';

import { UserService } from '../../services/user/user.service';
import { MainMenuScene } from '../../../feature/main-menu/main-menu-scene';
import { CommonModule } from '@angular/common';
import { UIOverlayComponent } from './ui-overlay/ui-overlay.component';
import { SceneService } from '../../services/scene/scene.service';
import { combineLatest, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { FontLoaderService } from '../../services/font-loader/font-loader.service';
import { DialogService } from '../../services/dialog/dialog.service';
import { TranslationInitService } from '../../services/translation/translation-init/translation-init.service';

@Component({
    selector: 'app-phaser-game',
    templateUrl: 'phaser-game.component.html',
    styleUrls: ['./phaser-game.component.scss'],
    standalone: true,
    imports: [CommonModule, UIOverlayComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhaserGameComponent implements OnInit, OnDestroy {
    //  Find out more information about the Game Config at:
    //  https://newdocs.phaser.io/docs/3.70.0/Phaser.Types.Core.GameConfig
    config: Phaser.Types.Core.GameConfig = {
        parent: 'game-container',
        type: Phaser.AUTO, // todo detect WebGL vs Canvas
        scale: {
            width: 1920,
            height: 1080,
            mode: Phaser.Scale.FIT,
        },
        physics: {
            default: 'arcade',
            arcade: {
                gravity: { y: 0, x: 0 },
                debug: true,
            },
        },
        input: {
            gamepad: true,
        },
        backgroundColor: '#000000',
        render: {
            pixelArt: true,
            roundPixels: true,
        },
        scene: [
            Boot,
            Preloader, // -> MainMenu
            PersonalityQuizScene,
            HubWorldScene,
            // DungeonScene,
        ],
    };

    game?: Phaser.Game;
    uiOverlayReady$: Observable<boolean>;

    constructor(
        private userService: UserService,
        private sceneService: SceneService,
        private translationInitService: TranslationInitService,
        private fontLoaderService: FontLoaderService,
        private dialogService: DialogService,
    ) {
        this.fontLoaderService.loadFont();
        this.translationInitService.loadDefaultTranslation();

        this.uiOverlayReady$ = combineLatest([
            this.sceneService.getSceneChanges().pipe(map(scene => !!scene)),
            this.fontLoaderService.loaded$,
            this.translationInitService.loaded$,
        ]).pipe(
            map(
                ([sceneReady, fontReady, translationReady]) =>
                    sceneReady && fontReady && translationReady,
            ),
        );
    }

    ngOnInit() {
        const mainMenuScene = new MainMenuScene(this.userService);
        const dungeonScene = new DungeonScene(this.dialogService);
        this.game = new Phaser.Game({ ...this.config });
        this.game.scene.add('MainMenu', mainMenuScene);
        this.game.scene.add('DungeonScene', dungeonScene);
    }

    ngOnDestroy() {
        this.game?.destroy(true);
        this.sceneService.stopListening();
    }
}
