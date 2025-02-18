import { ChangeDetectionStrategy, Component, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Observable, Subject } from 'rxjs';
import { UiOverlayAssetLoaderService } from '@core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { map } from 'rxjs/operators';

import { Scenes } from '@shared/enums/scenes';

import { MenuOverlayComponent } from '@shared/components/menu/menu-overlay/menu-overlay.component';

@Component({
    selector: 'app-main-menu-overlay',
    templateUrl: 'main-menu-overlay.component.html',
    styleUrls: ['./main-menu-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule, MenuOverlayComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainMenuOverlayComponent implements OnDestroy {
    private destroy$ = new Subject<void>();
    borderStyle$: Observable<string | null>;

    constructor(
        private uiOverlayAssetLoaderService: UiOverlayAssetLoaderService,
    ) {
        this.borderStyle$ = this.uiOverlayAssetLoaderService.borderState$.pipe(
            map(state => state.style),
        );
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }

    protected readonly Scenes = Scenes;
}
