import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { WaresPlainListComponent } from './wares-plain-list.component';
import { WaresSale } from './wares-sale';

/**
 * Sudowoodo's quick shop: today's furniture on the plain list the shop has
 * for when it is slow, in a window of its own. The rows are read from the
 * list the server sells by, so no room and no file of the packs is asked
 * for; they are sold by the shop's own `WaresSale`.
 */
@Component({
    selector: 'app-wares-quick-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [WaresSale],
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, WaresPlainListComponent],
    template: `
        <app-pmd-dialog-frame [label]="text('menu.quick')" [pinFooter]="true">
            <!-- The keys start on the name, on nothing that buys. -->
            <h2 class="title" pmdDialogHeader tabindex="-1" cdkFocusInitial data-lib-focus-target>{{ text('menu.quick') }}</h2>
            <p class="sub" pmdDialogHeader>{{ text('shelf.today') }}</p>
            @if (sale.named().length) {
                <app-wares-plain-list [alone]="true" [rows]="sale.named()" (bought)="sale.sell($event)" />
            } @else {
                <p class="note" role="status" data-testid="quick-state">{{ text(failed() ? 'counterFailed' : 'counterComing') }}</p>
                @if (failed()) {
                    <button type="button" libGameBtn data-testid="quick-retry" (click)="read()">{{ text('retry') }}</button>
                }
            }
            <div pmdDialogFooter class="till">
                <p class="notice" role="status" data-testid="quick-notice" [class.failed]="sale.failed()">{{ sale.notice() }}</p>
                <p class="purse" data-testid="quick-purse">{{ sale.purse() }}</p>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host { display: block; }
            app-pmd-dialog-frame { width: 460px; font-size: max(var(--ui-text-floor, 0px), 12px); line-height: 1.35; }
            p { margin: 0; }
            h2 { padding: 0; }
            .sub { padding-top: var(--ui-space-1); }
            .till { display: flex; flex-direction: column; gap: var(--ui-space-1); }
            .notice { color: var(--pmd-ok); }
            .notice:empty { display: none; }
            .notice.failed { color: var(--pmd-warn); }
            .purse { color: var(--pmd-gold); }
        `,
    ],
})
export class WaresQuickDialogComponent {
    protected readonly sale = inject(WaresSale);
    private readonly translations = inject(TranslationService);
    /** The list did not come. */
    protected readonly failed = signal(false);

    constructor() {
        this.sale.start();
        void this.read();
    }

    protected async read(): Promise<void> {
        this.failed.set(false);
        this.failed.set(!(await this.sale.readNames()));
    }

    protected text(key: 'menu.quick' | 'shelf.today' | 'counterFailed' | 'counterComing' | 'retry'): string {
        return this.translations.instant(`packRooms.wares.${key}`) as string;
    }
}
