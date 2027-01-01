import { inject } from '@angular/core';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { BuildVersionService } from '../../../../core/services/build-version/build-version.service';
import { injectText } from '../../../../core/services/i18n/inject-text';

import { Scenes } from '../../../enums/scenes';

import { MenuOverlayComponent } from '../../menu/menu-overlay/menu-overlay.component';

@Component({
    selector: 'app-main-menu-overlay',
    templateUrl: 'main-menu-overlay.component.html',
    styleUrls: ['./main-menu-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule, MenuOverlayComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainMenuOverlayComponent {
    protected readonly t = injectText();
    /** The corner label. Loaded at boot (app.config.ts); 'dev' until then. */
    protected readonly buildVersion = inject(BuildVersionService);

    protected readonly Scenes = Scenes;
}
