import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnDestroy,
    OnInit,
    ViewChild,
} from '@angular/core';

import Phaser from 'phaser';

import { CommonModule } from '@angular/common';
import { DialogService } from '../../../services/dialog/dialog.service';
import { AppEvents, EventBus } from '../../../../shared/events';
import { MainMenuScene } from '../../../../feature/main-menu/main-menu-scene';
import { DialogDungeonGeneratorComponent } from '../../../../feature/dungeon/ui/dialog-dungeon-generator/dialog-dungeon-generator.component';
import { MainMenuUiOverlayComponent } from '../../../../feature/main-menu/main-menu-ui-overlay/main-menu-ui-overlay.component';
import { SceneService } from '../../../services/scene/scene.service';
import { combineLatest, Observable, Subject } from 'rxjs';
import { map } from 'rxjs/operators';
import { FontLoaderService } from '../../../services/font-loader/font-loader.service';

@Component({
    selector: 'app-ui-overlay',
    templateUrl: './ui-overlay.component.html',
    styleUrls: ['./ui-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule, MainMenuUiOverlayComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UIOverlayComponent implements OnInit, OnDestroy {
    currentScene$: Observable<Phaser.Scene | undefined>;
    private readonly destroy$ = new Subject<void>();

    constructor(private sceneService: SceneService) {
        this.currentScene$ = this.sceneService.getSceneChanges();
    }

    ngOnInit() {}

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }

    // Method to align UI with game objects
    alignUIWithGameObject(
        uiElement: HTMLElement,
        gameObject: Phaser.GameObjects.Sprite | Phaser.GameObjects.Container,
    ) {
        const scene = this.sceneService.getCurrentScene();
        if (!scene) return;

        const camera = scene.cameras.main;
        const screenPoint = {
            x: camera.scrollX + gameObject.x * camera.zoom,
            y: camera.scrollY + gameObject.y * camera.zoom,
        };
        uiElement.style.left = `${screenPoint.x}px`;
        uiElement.style.top = `${screenPoint.y}px`;
    }
}
