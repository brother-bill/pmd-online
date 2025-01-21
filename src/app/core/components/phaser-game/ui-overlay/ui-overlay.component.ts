import { ChangeDetectionStrategy, Component, OnDestroy } from '@angular/core';
import Phaser from 'phaser';
import { CommonModule } from '@angular/common';
import { MainMenuUiOverlayComponent } from '../../../../feature/main-menu/main-menu-ui-overlay/main-menu-ui-overlay.component';
import { SceneService } from '../../../services/scene/scene.service';
import { Observable, Subject } from 'rxjs';

@Component({
    selector: 'app-ui-overlay',
    templateUrl: './ui-overlay.component.html',
    styleUrls: ['./ui-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule, MainMenuUiOverlayComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UIOverlayComponent implements OnDestroy {
    currentScene$: Observable<Phaser.Scene | undefined>;
    private readonly destroy$ = new Subject<void>();

    constructor(private sceneService: SceneService) {
        this.currentScene$ = this.sceneService.getSceneChanges();
    }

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
