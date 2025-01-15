import {
    Component,
    ElementRef,
    OnDestroy,
    OnInit,
    ViewChild,
} from '@angular/core';

import Phaser from 'phaser';

import { AppEvents, EventBus } from './EventBus';
import StartGame from './main';
import { DialogService } from '../app/core/services/dialog/dialog.service';
import {
    DialogDungeonGeneratorComponent,
    DialogDungeonGeneratorData,
} from '../app/feature/dungeon/dialog-dungeon-generator/dialog-dungeon-generator.component';
import { UserService } from '../app/core/services/user/user.service';
import { MainMenu } from './scenes/main-menu';
import { CommonModule } from '@angular/common';

@Component({
    selector: 'app-phaser-game',
    template: `
        <div class="game-container">
            <div id="game-container"></div>
            <div class="ui-overlay">
                <div class="ui-buttons">
                    <button class="button" (click)="changeScene()">
                        Change Scene
                    </button>
                </div>
            </div>
        </div>
    `,
    styleUrls: ['./phaser-game.component.scss'],
    standalone: true,
    imports: [CommonModule],
})
export class PhaserGameComponent implements OnInit, OnDestroy {
    scene?: Phaser.Scene;
    game?: Phaser.Game;

    showPlayerStats = false;

    @ViewChild('playerStats') playerStats?: ElementRef;

    constructor(
        private dialogService: DialogService,
        private userService: UserService,
    ) {
        console.log('PhaserGameComponent constructor', this.userService.name);
    }

    ngOnInit() {
        this.game = StartGame('game-container');
        const mainMenuScene = new MainMenu(this.userService);
        this.game.scene.add('MainMenu', mainMenuScene);

        EventBus.on(AppEvents.CURRENT_SCENE_READY, scene => {
            this.scene = scene;
        });

        EventBus.on(AppEvents.OPEN_DUNGEON_DIALOG, data => {
            const dungeonGeneratorRef = this.dialogService.open(
                DialogDungeonGeneratorComponent,
                {
                    data,
                },
            );
            // dungeonGeneratorRef.closed.subscribe(() => {});
        });
    }

    // Method to align UI with game objects
    alignUIWithGameObject(
        uiElement: HTMLElement,
        gameObject: Phaser.GameObjects.Sprite | Phaser.GameObjects.Container,
    ) {
        if (!this.scene) return;

        const camera = this.scene.cameras.main;

        // Calculate screen coordinates from world position
        const screenPoint = {
            x: camera.scrollX + gameObject.x * camera.zoom,
            y: camera.scrollY + gameObject.y * camera.zoom,
        };

        // Apply the position to the UI element
        uiElement.style.left = `${screenPoint.x}px`;
        uiElement.style.top = `${screenPoint.y}px`;
    }

    public changeScene() {
        if (this.scene) {
            const scene = this.scene as MainMenu;
            scene.changeScene();
        }
    }

    ngOnDestroy() {
        this.game?.destroy(true);
    }
}
