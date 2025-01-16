import { AfterViewInit, Component, ViewChild } from '@angular/core';
import { RouterModule } from '@angular/router';
import { CommonModule } from '@angular/common';
import { PhaserGameComponent } from '../game/phaser-game.component';
import { AppEvents, EventBus } from '../game/EventBus';
import { MainMenu } from '../game/scenes/main-menu';

@Component({
    standalone: true,
    imports: [CommonModule, RouterModule, PhaserGameComponent],
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrl: './app.component.scss',
})
export class AppComponent implements AfterViewInit {
    title = 'pmd-online';

    @ViewChild(PhaserGameComponent) phaserRef!: PhaserGameComponent;

    ngAfterViewInit() {
        // EventBus.on(AppEvents.CURRENT_SCENE_READY, (scene: Phaser.Scene) => {});
    }
}
