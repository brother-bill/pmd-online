import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { LibIconComponent, type LibIconName } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { GuildNightActivity } from '@singularity/pmd-contracts';
import { HudIconComponent, type HudIconName } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { NIGHT_ACTIVITY_KEYS } from '../../../lib/guild-night/guild-night-keys';

const ICONS: Readonly<Record<GuildNightActivity, { readonly hud: HudIconName } | { readonly lib: LibIconName }>> = {
    raid: { hud: 'combat' },
    cafe: { lib: 'restaurant' },
    fishing: { hud: 'fish' },
    colosseum: { lib: 'account_balance' },
    'home-visit': { lib: 'home' },
};

/** What a guild does on its night: a sign and its words, never the sign alone. */
@Component({
    selector: 'app-guild-night-activity',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibIconComponent],
    template: `
        @if (hud(); as name) {
        <app-hud-icon class="sign" [name]="name" />
        } @else if (lib(); as name) {
        <lib-icon class="sign" [name]="name" />
        }
        <span>{{ words() }}</span>
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                align-items: center;
                gap: 0.45em;
            }

            .sign {
                --hud-icon-size: 1.3em;
                flex: none;
                width: 1.3em;
                height: 1.3em;
                font-size: inherit;
            }
        `,
    ],
})
export class GuildNightActivityComponent {
    readonly activity = input.required<GuildNightActivity>();

    private readonly trans = inject(TranslationService);
    private readonly icon = computed(() => ICONS[this.activity()]);
    protected readonly hud = computed(() => {
        const icon = this.icon();
        return 'hud' in icon ? icon.hud : null;
    });
    protected readonly lib = computed(() => {
        const icon = this.icon();
        return 'lib' in icon ? icon.lib : null;
    });

    protected words(): string {
        const key = NIGHT_ACTIVITY_KEYS[this.activity()];
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
