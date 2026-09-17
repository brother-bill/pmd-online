import { InputDeviceService } from './core/services/input/input-device.service';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from './core/services/asset.service';
import { TestApiService } from './core/services/test-api/test-api.service';
import { HomeVisitStore } from './core/services/home/home-visit.store';

@Component({
    imports: [RouterModule],
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrl: './app.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
    private trans = inject(TranslationService);
    private assetService = inject(AssetService);
    private testApi = inject(TestApiService);
    private homeVisits = inject(HomeVisitStore);

    title = 'pmd-online';

    constructor() {
        inject(InputDeviceService).start();
        this.trans.init();
        // Dev-only e2e hook (doc 11 §1); no-op in production builds
        this.testApi.install();
        // Live home visits (doc 22 §6.1) are hosted app-wide, not by the
        // plot scene: a teammate can walk onto my plot while I am standing
        // in the square, and they should still get the door opened.
        this.homeVisits.installHost();
    }
}
