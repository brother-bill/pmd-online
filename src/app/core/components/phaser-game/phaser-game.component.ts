import Phaser from 'phaser';
import {
    ChangeDetectionStrategy,
    Component,
    Injector,
    OnDestroy,
    OnInit,
    runInInjectionContext,
} from '@angular/core';
import { Boot } from './scenes/boot';
import { Preloader } from './scenes/preloader';
import { CommonModule } from '@angular/common';
import { UIOverlayComponent } from './ui-overlay/ui-overlay.component';
import { SceneService } from '../../services/scene/scene.service';
import { combineLatest, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { TranslationInitService } from '../../services/translation/translation-init/translation-init.service';
import { UiOverlayAssetLoaderService } from '../../services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { MainMenuScene } from '../../../feature/main-menu/main-menu-scene';
import { PersonalityQuizScene } from '../../../feature/personality-quiz/personality-quiz-scene';
import { DungeonScene } from '../../../feature/dungeon/dungeon-scene';
import { HubWorldScene } from '../../../feature/hub-world/hub-world-scene';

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
        scene: Boot,
    };

    game!: Phaser.Game;
    uiOverlayReady$: Observable<boolean>;

    constructor(
        private sceneService: SceneService,
        private translationInitService: TranslationInitService,
        private uiOverlayAssetLoaderService: UiOverlayAssetLoaderService,
        private injector: Injector,
    ) {
        this.uiOverlayAssetLoaderService.loadFont();
        this.uiOverlayAssetLoaderService.loadBorderImage(
            '/assets/ui/menu-border/MenuBorder-0.png',
        );

        this.uiOverlayReady$ = combineLatest([
            this.sceneService.getSceneChanges().pipe(map(scene => !!scene)),
            this.translationInitService.loaded$,
            this.uiOverlayAssetLoaderService.fontLoaded$,
            this.uiOverlayAssetLoaderService.borderState$.pipe(
                map(s => s.status !== 'loading'), // "true" once attempt is done
            ),
        ]).pipe(
            map(
                ([sceneReady, fontReady, translationReady, borderReady]) =>
                    sceneReady && fontReady && translationReady && borderReady,
            ),
        );
    }

    ngOnInit() {
        this.game = new Phaser.Game({ ...this.config });

        // todo manage list of these scenes in a more dynamic way - types for scene names (injection tokens?)
        runInInjectionContext(this.injector, () => {
            this.game.scene.add('Preloader', new Preloader());
            this.game.scene.add('MainMenu', new MainMenuScene());
            this.game.scene.add('PersonalityQuiz', new PersonalityQuizScene());
            this.game.scene.add('HubWorld', new HubWorldScene());
            this.game.scene.add('Dungeon', new DungeonScene());
        });
    }

    ngOnDestroy() {
        this.game?.destroy(true);
    }
}
