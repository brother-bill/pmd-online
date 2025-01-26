import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    OnDestroy,
    OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Observable, Subject } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import { UiOverlayAssetLoaderService } from '@core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { map, takeUntil } from 'rxjs/operators';
import { MenuControllerService } from '@core/services/input/menu/menu-controller.service';

@Component({
    selector: 'app-personality-quiz-overlay',
    templateUrl: 'personality-quiz-overlay.component.html',
    styleUrls: ['./personality-quiz-overlay.component.scss'],
    standalone: true,
    imports: [CommonModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalityQuizOverlayComponent implements OnInit, OnDestroy {
    private destroy$ = new Subject<void>();
    menuItems = [];
    selectedIndex = 0;
    borderStyle$: Observable<string | null>;

    constructor(
        private cdr: ChangeDetectorRef,
        private uiOverlayAssetLoaderService: UiOverlayAssetLoaderService,
        private menuControllerService: MenuControllerService,
        private trans: TranslocoService,
    ) {
        this.menuItems = [
            this.trans.translate('common_play'),
            this.trans.translate('common_settings'),
        ];
        this.borderStyle$ = this.uiOverlayAssetLoaderService.borderState$.pipe(
            map(state => state.style),
        );
    }

    ngOnInit() {
        // Listen for menu selection changes from the scene
        this.menuControllerService
            .getCurrentIndex()
            .pipe(takeUntil(this.destroy$))
            .subscribe(index => {
                this.selectedIndex = index;
                this.cdr.markForCheck();
            });
    }

    onItemClick(index: number) {
        this.menuControllerService.select(index);
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }
}
