import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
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
    private trans = inject(TranslationService);
    private assetService = inject(AssetService);

    title = 'pmd-online';

    constructor() {
        this.trans.init();
    }
}
