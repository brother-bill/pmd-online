import Phaser from 'phaser';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { Boot } from './scenes/boot';
import { Preloader } from './scenes/preloader';
import { PersonalityQuiz } from './scenes/personality-quiz';
import { DungeonScene } from './scenes/dungeon/dungeon-scene';
import { HubWorld } from './scenes/hub-world';

import { UserService } from '../../services/user/user.service';
import { MainMenu } from './scenes/main-menu';
import { CommonModule } from '@angular/common';
import { UIOverlayComponent } from './ui-overlay/ui-overlay.component';

@Component({
    selector: 'app-phaser-game',
    templateUrl: 'phaser-game.component.html',
    styleUrls: ['./phaser-game.component.scss'],
    standalone: true,
    imports: [CommonModule, UIOverlayComponent],
})
export class PhaserGameComponent implements OnInit, OnDestroy {
    //  Find out more information about the Game Config at:
    //  https://newdocs.phaser.io/docs/3.70.0/Phaser.Types.Core.GameConfig
    config: Phaser.Types.Core.GameConfig = {
        type: Phaser.AUTO, // todo detect WebGL vs Canvas
        scale: {
            width: 1920,
            height: 1080,
            mode: Phaser.Scale.FIT,
            // zoom: 4,
        },
        physics: {
            default: 'arcade',
            arcade: {
                gravity: { y: 0, x: 0 },
                debug: true,
            },
        },
        backgroundColor: '#000000',
        scene: [
            Boot,
            Preloader, // -> MainMenu
            PersonalityQuiz,
            HubWorld,
            DungeonScene,
        ],
        render: {
            pixelArt: true,
            roundPixels: true,
        },
        parent: 'game-container',
    };
    game?: Phaser.Game;

    constructor(private userService: UserService) {}

    ngOnInit() {
        this.game = new Phaser.Game({ ...this.config });
        const mainMenuScene = new MainMenu(this.userService);
        this.game.scene.add('MainMenu', mainMenuScene);
    }

    ngOnDestroy() {
        this.game?.destroy(true);
    }
}
