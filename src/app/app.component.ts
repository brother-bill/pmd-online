import { ChangeDetectionStrategy, Component, ViewChild } from '@angular/core';
import { RouterModule } from '@angular/router';
import { CommonModule } from '@angular/common';
import { PhaserGameComponent } from './core/components/phaser-game/phaser-game.component';
import { TranslationInitService } from './core/services/translation/translation-init/translation-init.service';

@Component({
    standalone: true,
    imports: [CommonModule, RouterModule, PhaserGameComponent],
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrl: './app.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
    title = 'pmd-online';
    constructor(private translationInitService: TranslationInitService) {
        this.translationInitService.loadDefaultTranslation();
    }

    @ViewChild(PhaserGameComponent) phaserRef!: PhaserGameComponent;
}
