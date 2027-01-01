import { ChangeDetectionStrategy, Component, computed, type ElementRef, inject, viewChild } from '@angular/core';
import { LibCopyDirective, LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { injectText } from '../../../../../core/services/i18n/inject-text';
import { minecraftHostToShow } from '../../../../../shared/config/community-links.config';
import { CommunityLinksService } from '../../../services/community-links/community-links.service';

/**
 * Options → Minecraft, the server's address (owner, 2026-11-28): the host to
 * type into Minecraft's Add Server, which edition and version to join with,
 * and a Copy button. The address is `CommunityLinksService`'s: api-time's once
 * it answers, the build's `COMMUNITY_LINKS` until then or when it cannot.
 * Renders nothing while there is no address.
 *
 * The address is a read-only field, so it can be selected by hand (and
 * read whole by a screen reader through its label). Copy is ngx-ui's
 * `libCopy`: the clipboard write happens in the click itself, its "Address
 * copied." is announced politely by the directive, and a refused write
 * selects the field instead, so the player's own copy is one keystroke away.
 * The message shown under the row is therefore not a live region (it would
 * be read twice).
 *
 * Styles repeat the dialog's account-row idiom, as the link row does.
 */
@Component({
    imports: [LibCopyDirective, LibGameButtonDirective],
    selector: 'app-minecraft-server-address',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (host(); as host) {
            <label class="code-label" for="minecraft-server-address">{{ t('minecraftLink.server.label') }}</label>
            <div class="code-row">
                <input #field id="minecraft-server-address" class="code" type="text" readonly autocomplete="off"
                    spellcheck="false" [attr.aria-describedby]="version ? 'minecraft-server-edition' : null"
                    data-testid="settings-minecraft-host" [value]="host" />
                <button type="button" libGameBtn variant="secondary" class="minecraft-host-copy"
                    data-testid="settings-minecraft-host-copy"
                    [libCopy]="host"
                    [libCopyMessage]="t('minecraftLink.server.copied')"
                    [libCopyFailedMessage]="t('minecraftLink.server.copyFailed')"
                    (copyFailed)="selectAddress()">
                    {{ t('minecraftLink.server.copy') }}
                </button>
            </div>
            @if (version) {
                <p id="minecraft-server-edition" class="chat-hint account-hint">{{ editionText() }}</p>
            }
            <!-- Not a live region: libCopy has already announced it. -->
            @if (copier()?.message(); as message) {
                <p class="chat-hint account-hint minecraft-host-copied">{{ message }}</p>
            }
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .code-row {
                line-height: 1.5;
                display: flex;
                align-items: center;
                gap: calc(10px * var(--ui-chrome, 1));
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .code-label {
                display: block;
                margin-bottom: var(--ui-space-2);
                line-height: 1.5;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            .code {
                flex: 1;
                min-width: 0;
                padding: var(--ui-space-3) var(--ui-space-4);
                border: 1px solid rgba(255, 255, 255, 0.4);
                border-radius: var(--ui-radius-sm);
                background: rgba(0, 0, 0, 0.35);
                color: inherit;
                font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
                letter-spacing: 0.02em;
            }

            .chat-hint {
                margin: calc(-1 * var(--ui-space-3)) 0 var(--ui-space-5);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }
        `,
    ],
})
export class MinecraftServerAddressComponent {
    protected readonly t = injectText();
    private readonly trans = inject(TranslationService);
    private readonly community = inject(CommunityLinksService);

    protected readonly host = computed(() => minecraftHostToShow(this.community.links()));
    protected readonly version = this.community.links().minecraftVersion.trim();
    protected readonly copier = viewChild(LibCopyDirective);
    private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

    constructor() {
        void this.community.load();
    }

    protected editionText(): string {
        return this.trans.instant('minecraftLink.server.edition', { version: this.version }) as string;
    }

    /** The clipboard refused: the address is selected, for the player's own copy. */
    protected selectAddress(): void {
        const field = this.field()?.nativeElement;
        if (!field) return;
        field.focus();
        field.select();
    }
}
