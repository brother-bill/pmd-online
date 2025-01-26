import { ChangeDetectionStrategy, Component, OnDestroy } from '@angular/core';
import Phaser from 'phaser';
import { CommonModule } from '@angular/common';
import { MainMenuUiOverlayComponent } from '@core/components/phaser-game/ui-overlays/main-menu-ui-overlay/main-menu-ui-overlay.component';
import { SceneService } from '@core/services/scene/scene.service';
import { Observable, Subject } from 'rxjs';
import { Scenes } from '@shared/enums/scenes';

@Component({
    selector: 'app-ui-overlay',
    templateUrl: './base-ui-overlay.component.html',
    styleUrls: ['./base-ui-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule, MainMenuUiOverlayComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BaseUiOverlayComponent implements OnDestroy {
    currentScene$: Observable<Phaser.Scene | undefined>;
    private readonly destroy$ = new Subject<void>();

    constructor(private sceneService: SceneService) {
        this.currentScene$ = this.sceneService.getSceneChanges();
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }

    protected readonly Scenes = Scenes;
}
