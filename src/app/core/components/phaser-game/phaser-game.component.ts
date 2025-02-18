import Phaser from 'phaser';
import {
    ChangeDetectionStrategy,
    Component,
    isDevMode,
    OnInit,
} from '@angular/core';
import { BootScene } from '@core/components/phaser-game/scenes';
import { PreloaderScene } from '@core/components/phaser-game/scenes';
import { CommonModule } from '@angular/common';
import { BaseUiOverlayComponent } from '@core/components/phaser-game/base-ui/base-ui-overlay.component';
import { SceneService } from '@core/services/scene/scene.service';
import { combineLatest, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { TranslationInitService } from '@core/services/translation/translation-init/translation-init.service';
import { UiOverlayAssetLoaderService } from '@core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { MainMenuScene } from '@core/components/phaser-game/scenes';
import { InjectableService } from '@core/services/injectable/injectable.service';

@Component({
    selector: 'app-phaser-game',
    templateUrl: 'phaser-game.component.html',
    styleUrls: ['./phaser-game.component.scss'],
    standalone: true,
    imports: [CommonModule, BaseUiOverlayComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhaserGameComponent implements OnInit {
    //  https://newdocs.phaser.io/docs/3.70.0/Phaser.Types.Core.GameConfig
    private config: Phaser.Types.Core.GameConfig = {
        parent: 'game-container',
        type: Phaser.AUTO, // todo detect WebGL vs Canvas
        // never add zoom to this config. set it on camera in runtime
        scale: {
            width: 1920,
            height: 1080,
            mode: Phaser.Scale.FIT,
        },
        physics: {
            default: 'arcade',
            arcade: {
                gravity: { y: 0, x: 0 },
                debug: isDevMode(),
            },
        },
        input: {
            gamepad: true,
            keyboard: true,
            mouse: true,
            touch: true,
            activePointers: 1,
        },
        backgroundColor: '#000000',
        render: {
            antialias: false,
            pixelArt: true,
            roundPixels: true,
        },
    };
    private game?: Phaser.Game;

    uiOverlayReady$: Observable<boolean>;

    constructor(
        private injectableService: InjectableService,
        private sceneService: SceneService,
        private translationInitService: TranslationInitService,
        private uiOverlayAssetLoaderService: UiOverlayAssetLoaderService,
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
        const preloader = new PreloaderScene(
            this.injectableService.createInjectableClass(MainMenuScene),
        );
        this.config.scene = new BootScene(preloader);
        this.game = new Phaser.Game({ ...this.config });
        // setTimeout(() => {
        //     this.game?.destroy(true);
        // }, 30000);
    }
}
