import Phaser from 'phaser';
import {
    ChangeDetectionStrategy,
    Component,
    OnDestroy,
    OnInit,
} from '@angular/core';
import { Boot } from './scenes/boot';
import { Preloader } from './scenes/preloader';
import { CommonModule } from '@angular/common';
import { UIOverlayComponent } from './ui-overlay/ui-overlay.component';
import { SceneService } from '../../services/scene/scene.service';
import { combineLatest, Observable, tap } from 'rxjs';
import { map } from 'rxjs/operators';
import { TranslationInitService } from '../../services/translation/translation-init/translation-init.service';
import { UiOverlayAssetLoaderService } from '../../services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { SceneFactoryService } from '../../services/scene/scene-factory.service';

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
        ],
    };

    game?: Phaser.Game;
    uiOverlayReady$: Observable<boolean>;

    constructor(
        private sceneFactoryService: SceneFactoryService,
        private sceneService: SceneService,
        private translationInitService: TranslationInitService,
        private uiOverlayAssetLoaderService: UiOverlayAssetLoaderService,
    ) {
        this.sceneService.startListening();

        this.uiOverlayAssetLoaderService.loadFont();
        this.uiOverlayAssetLoaderService.loadBorderImage(
            '/assets/ui/menu-border/MenuBorder-0.png',
        );
        this.translationInitService.loadDefaultTranslation();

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
        this.game.scene.add(
            'MainMenu',
            this.sceneFactoryService.createMainMenuScene(),
        );
        this.game.scene.add(
            'PersonalityQuizScene',
            this.sceneFactoryService.createPersonalityQuizScene(),
        );
        this.game.scene.add(
            'HubWorldScene',
            this.sceneFactoryService.createHubWorldScene(),
        );
        this.game.scene.add(
            'DungeonScene',
            this.sceneFactoryService.createDungeonScene(),
        );
    }

    ngOnDestroy() {
        this.game?.destroy(true);
        this.sceneService.stopListening();
    }
}
