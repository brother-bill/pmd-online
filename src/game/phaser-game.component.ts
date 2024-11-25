import { Component, OnDestroy, OnInit } from '@angular/core';

import Phaser from 'phaser';

import { EventBus } from './EventBus';
import StartGame from './main';

@Component({
    selector: 'app-phaser-game',
    template: '<div id="game-container"></div>',
    styleUrls: ['./phaser-game.component.scss'],
    standalone: true,
})
export class PhaserGameComponent implements OnInit, OnDestroy {
    scene!: Phaser.Scene;
    game!: Phaser.Game;

    sceneCallback!: (scene: Phaser.Scene) => void;

    ngOnInit() {
        this.game = StartGame('game-container');

        EventBus.on('current-scene-ready', (scene: Phaser.Scene) => {
            this.scene = scene;

            if (this.sceneCallback) {
                this.sceneCallback(scene);
            }
        });
    }

    // Component unmounted
    ngOnDestroy() {
        if (this.game) {
            this.game.destroy(true);
        }
    }
}
