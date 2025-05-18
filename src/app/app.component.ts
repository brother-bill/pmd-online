import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from './core/services/asset.service';

@Component({
    imports: [RouterModule],
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrl: './app.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
    title = 'pmd-online';

    constructor(
        private trans: TranslationService,
        private assetService: AssetService,
    ) {
        this.trans.init();
        document.documentElement.style.setProperty(
            '--asset-base-url',
            this.assetService.getBaseUrl(),
        );
    }
}
