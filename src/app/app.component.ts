import { AfterViewInit, Component, ViewChild } from '@angular/core';
import { RouterModule } from '@angular/router';
import { CommonModule } from '@angular/common';
import { PhaserGameComponent } from './core/components/phaser-game/phaser-game.component';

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

    ngAfterViewInit() {}
}
