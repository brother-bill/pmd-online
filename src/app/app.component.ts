import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from './core/services/asset.service';
import { TestApiService } from './core/services/test-api/test-api.service';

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

    title = 'pmd-online';

    constructor() {
        this.trans.init();
        // Dev-only e2e hook (doc 11 §1); no-op in production builds
        this.testApi.install();
    }
}
