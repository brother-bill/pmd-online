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
}
