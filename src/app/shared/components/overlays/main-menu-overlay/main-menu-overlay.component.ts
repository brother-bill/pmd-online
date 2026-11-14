import type { OnDestroy } from '@angular/core';
import { inject } from '@angular/core';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { Observable } from 'rxjs';
import { Subject } from 'rxjs';
import { UiOverlayAssetLoaderService } from '../../../../core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { map } from 'rxjs/operators';
import { TranslationService } from '@singularity/ngx-utils';
import { BuildVersionService } from '../../../../core/services/build-version/build-version.service';

import { Scenes } from '../../../enums/scenes';

import { MenuOverlayComponent } from '../../menu/menu-overlay/menu-overlay.component';
import { DevToolsCornerComponent } from './dev-tools-corner.component';

@Component({
    selector: 'app-main-menu-overlay',
    templateUrl: 'main-menu-overlay.component.html',
    styleUrls: ['./main-menu-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule, MenuOverlayComponent, DevToolsCornerComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainMenuOverlayComponent implements OnDestroy {
    private uiOverlayAssetLoaderService = inject(UiOverlayAssetLoaderService);
    private readonly trans = inject(TranslationService);
    /** The corner label. Loaded at boot (app.config.ts); 'dev' until then. */
    protected readonly buildVersion = inject(BuildVersionService);

    private destroy$ = new Subject<void>();
    borderStyle$: Observable<string | null>;

    constructor() {
        this.borderStyle$ = this.uiOverlayAssetLoaderService.borderState$.pipe(
            map(state => state.style),
        );
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }

    protected readonly Scenes = Scenes;

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
