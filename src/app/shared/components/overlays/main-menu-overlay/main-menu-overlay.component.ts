import { inject } from '@angular/core';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import { BuildVersionService } from '../../../../core/services/build-version/build-version.service';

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
    private readonly trans = inject(TranslationService);
    /** The corner label. Loaded at boot (app.config.ts); 'dev' until then. */
    protected readonly buildVersion = inject(BuildVersionService);

    protected readonly Scenes = Scenes;

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
