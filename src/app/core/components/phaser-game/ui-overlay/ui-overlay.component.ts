import {
    Component,
    ElementRef,
    OnDestroy,
    OnInit,
    ViewChild,
} from '@angular/core';

import Phaser from 'phaser';

import { CommonModule } from '@angular/common';
import { DialogService } from '../../../services/dialog/dialog.service';
import { AppEvents, EventBus } from '../../../services/event-bus/EventBus';
import { MainMenu } from '../scenes/main-menu';
import { DialogDungeonGeneratorComponent } from '../../../../feature/dungeon/dialog-dungeon-generator/dialog-dungeon-generator.component';

@Component({
    selector: 'app-ui-overlay',
    templateUrl: './ui-overlay.component.html',
    styleUrls: ['./ui-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule],
})
export class UIOverlayComponent implements OnInit, OnDestroy {
    scene?: Phaser.Scene;

    constructor(private dialogService: DialogService) {}

    ngOnInit() {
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
        });
    }

    ngOnDestroy() {}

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

    changeScene() {
        if (this.scene) {
            const scene = this.scene as MainMenu;
            scene.changeScene();
        }
    }
}
