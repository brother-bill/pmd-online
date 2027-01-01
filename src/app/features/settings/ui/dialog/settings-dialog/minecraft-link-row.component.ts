import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    afterNextRender,
    inject,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import {
    MinecraftLinkStore,
    type MinecraftLinkNotice,
} from '../../../../../core/services/minecraft-link/minecraft-link.store';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { MinecraftPagesRowComponent } from './minecraft-pages-row.component';
import { MinecraftServerAddressComponent } from './minecraft-server-address.component';

/** Each notice's sentence, spelled out so the key spec can see every one. */
const NOTICE_KEYS: Record<MinecraftLinkNotice, string> = {
    linked: 'minecraftLink.notice.linked',
    cancelled: 'minecraftLink.notice.cancelled',
    unlinked: 'minecraftLink.notice.unlinked',
    expired: 'minecraftLink.notice.expired',
    conflict: 'minecraftLink.notice.conflict',
    rate: 'minecraftLink.notice.rate',
    unavailable: 'minecraftLink.notice.unavailable',
    signedOut: 'minecraftLink.notice.signedOut',
};

/**
 * Options → Minecraft, the row under Twitch: the server's address to join
 * (`MinecraftServerAddressComponent`), tahatime.com's modpack and wiki pages
 * (`MinecraftPagesRowComponent`), then linking this account to a
 * Minecraft player with a one-time code typed in-game. The flow and its
 * rules are `MinecraftLinkStore`'s; this is what the player sees of it.
 *
 *  - unlinked → "Link Minecraft" asks for a code, which shows here with the
 *    command to type, a Copy button and the time it runs out;
 *  - once Minecraft has seen the code → the player's Minecraft name, with
 *    Confirm / Cancel;
 *  - linked → that name, with Unlink (asked twice, like a sign-in method).
 *
 * The code is in a read-only field, so it can be selected and copied by
 * hand where the clipboard is refused. It is never in an attribute, a URL or
 * a live region; the field takes focus when it appears instead.
 *
 * Its own component (and its own store, provided here) so the code lives
 * exactly as long as the Settings dialog does. Styles repeat the dialog's
 * account-row idiom, which encapsulation keeps from reaching in here.
 */
@Component({
    imports: [LibGameButtonDirective, MinecraftPagesRowComponent, MinecraftServerAddressComponent],
    selector: 'app-minecraft-link-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [MinecraftLinkStore],
    template: `
        <h2 id="minecraft-link-title" tabindex="-1" data-lib-focus-target class="title controls-title">{{ t('minecraftLink.title') }}</h2>
        <!-- The server to join first: it needs no account (owner, 2026-11-28). -->
        <app-minecraft-server-address />
        <!-- Then where to get the modpack the address needs, and the wiki (owner, 2026-11-29). -->
        <app-minecraft-pages-row />
        <div class="account-row">
            <span id="minecraft-link-status" class="account-status">{{ statusText() }}</span>
            @switch (store.phase()) {
                @case ('unknown') {
                    <button type="button" libGameBtn variant="secondary" aria-describedby="minecraft-link-status"
                        [attr.aria-disabled]="store.blocked() ? 'true' : null" (click)="store.reload()">
                        {{ t('minecraftLink.retry') }}
                    </button>
                }
                @case ('unlinked') {
                    <button type="button" libGameBtn variant="secondary" class="minecraft-start" aria-describedby="minecraft-link-status"
                        [attr.aria-disabled]="store.blocked() ? 'true' : null" (click)="start()">
                        {{ t('minecraftLink.start') }}
                    </button>
                }
                @case ('linked') {
                    <button type="button" libGameBtn variant="secondary" class="minecraft-unlink" aria-describedby="minecraft-link-status"
                        [attr.aria-disabled]="store.blocked() ? 'true' : null" (click)="unlink($event)">
                        {{ t('minecraftLink.unlink') }}
                    </button>
                }
            }
        </div>

        @if (store.phase() === 'awaitingProof') {
            @if (store.code(); as code) {
                <label class="code-label" for="minecraft-link-code">{{ t('minecraftLink.codeLabel') }}</label>
                <div class="code-row">
                    <input id="minecraft-link-code" class="code" type="text" readonly autocomplete="off"
                        spellcheck="false" aria-describedby="minecraft-link-command minecraft-link-expiry"
                        [value]="code" />
                    <button type="button" libGameBtn variant="secondary" class="minecraft-copy" (click)="store.copy()">
                        {{ t('minecraftLink.copy') }}
                    </button>
                </div>
                <p id="minecraft-link-command" class="chat-hint account-hint">{{ commandText(code) }}</p>
                <p id="minecraft-link-expiry" class="chat-hint account-hint">{{ expiryText() }}</p>
                <p class="chat-hint account-hint" role="status" aria-live="polite">{{ copyText() }}</p>
            } @else {
                <p class="chat-hint account-hint">{{ t('minecraftLink.codeMissing') }}</p>
            }
            <div class="account-actions">
                @if (!store.code()) {
                    <button type="button" libGameBtn variant="secondary" class="minecraft-start"
                        [attr.aria-disabled]="store.blocked() ? 'true' : null" (click)="start()">
                        {{ t('minecraftLink.newCode') }}
                    </button>
                }
                <button type="button" libGameBtn variant="secondary" class="minecraft-cancel"
                    [attr.aria-disabled]="store.blocked() ? 'true' : null" (click)="cancel($event)">
                    {{ t('minecraftLink.cancel') }}
                </button>
            </div>
        }

        @if (store.phase() === 'awaitingConfirmation') {
            <p id="minecraft-link-confirm" class="chat-hint account-hint">{{ confirmText() }}</p>
            <p class="chat-hint account-hint">{{ expiryText() }}</p>
            <div class="account-actions">
                <button type="button" libGameBtn variant="secondary" class="minecraft-confirm" aria-describedby="minecraft-link-confirm"
                    [attr.aria-disabled]="store.blocked() ? 'true' : null" (click)="confirm($event)">
                    {{ t('minecraftLink.confirm') }}
                </button>
                <button type="button" libGameBtn variant="secondary" class="minecraft-cancel"
                    [attr.aria-disabled]="store.blocked() ? 'true' : null" (click)="cancel($event)">
                    {{ t('minecraftLink.cancel') }}
                </button>
            </div>
        }

        <p class="chat-hint account-hint">{{ t('minecraftLink.hint') }}</p>
        <p class="chat-hint account-hint minecraft-notice" role="status" aria-live="polite" aria-atomic="true">{{ noticeText() }}</p>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .title {
                margin: 0 0 calc(14px * var(--ui-chrome, 1));
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .controls-title {
                margin-top: var(--ui-space-4);
                padding-top: var(--ui-space-5);
                border-top: 1px solid rgba(255, 255, 255, 0.2);
            }

            .account-row,
            .account-actions,
            .code-row {
                line-height: 1.5;
                display: flex;
                align-items: center;
                gap: calc(10px * var(--ui-chrome, 1));
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .account-row {
                justify-content: space-between;
            }

            .account-actions {
                flex-wrap: wrap;
            }

            .account-status {
                min-width: 0;
                overflow-wrap: anywhere;
            }

            .lib-game-btn[aria-disabled='true'] {
                opacity: 1;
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
                letter-spacing: 0.04em;
            }

            .chat-hint {
                margin: calc(-1 * var(--ui-space-3)) 0 var(--ui-space-5);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }
        `,
    ],
})
export class MinecraftLinkRowComponent {
    protected readonly t = injectText();
    protected readonly store = inject(MinecraftLinkStore);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    /**
     * The status line. A method, not a `computed`, like the dialog's Twitch
     * line: the language is not a signal.
     */
    protected statusText(): string {
        const state = this.store.state();
        switch (this.store.phase()) {
            case 'signedOut': return this.t('minecraftLink.status.signedOut');
            case 'checking': return this.t('minecraftLink.status.checking');
            case 'unknown': return this.t('minecraftLink.status.unknown');
            case 'unavailable': return this.t('minecraftLink.status.unavailable');
            case 'unlinked': return this.t('minecraftLink.status.notLinked');
            case 'awaitingProof': return this.t('minecraftLink.status.waiting');
            case 'awaitingConfirmation':
                return this.trans.instant('minecraftLink.status.confirming', {
                    name: state?.challenge?.pendingConfirmation?.displayName ?? '',
                }) as string;
            case 'linked':
                return this.trans.instant('minecraftLink.status.linkedAs', {
                    name: state?.association?.displayName ?? '',
                }) as string;
        }
    }

    protected commandText(code: string): string {
        return this.trans.instant('minecraftLink.command', { command: `/link ${code}` }) as string;
    }

    protected confirmText(): string {
        return this.trans.instant('minecraftLink.confirmPrompt', {
            name: this.store.state()?.challenge?.pendingConfirmation?.displayName ?? '',
        }) as string;
    }

    /** "Use it within 5 minutes, before 14:05." In the player's own clock and language. */
    protected expiryText(): string {
        const challenge = this.store.state()?.challenge;
        if (!challenge) return '';
        const end = Math.min(
            Date.parse(challenge.expiresAt),
            Date.parse(challenge.pendingConfirmation?.expiresAt ?? challenge.expiresAt),
        );
        if (!Number.isFinite(end)) return '';
        const time = new Intl.DateTimeFormat(this.trans.getCurrentLang() || undefined, {
            hour: 'numeric',
            minute: '2-digit',
        }).format(end);
        return this.trans.instant('minecraftLink.expires', { time }) as string;
    }

    protected copyText(): string {
        switch (this.store.copyStatus()) {
            case 'copied': return this.t('minecraftLink.copied');
            case 'failed': return this.t('minecraftLink.copyFailed');
            default: return '';
        }
    }

    protected noticeText(): string {
        const notice = this.store.notice();
        return notice ? this.t(NOTICE_KEYS[notice]) : '';
    }

    /** The code field takes focus, so a screen reader reads it with its command and deadline. */
    protected async start(): Promise<void> {
        if (!(await this.store.start())) return;
        afterNextRender(() => {
            this.element.nativeElement.querySelector<HTMLInputElement>('#minecraft-link-code')?.focus();
        }, { injector: this.injector });
    }

    protected async cancel(event: Event): Promise<void> {
        const trigger = event.currentTarget as HTMLElement;
        await this.store.cancel();
        this.keepFocus(trigger);
    }

    protected async confirm(event: Event): Promise<void> {
        const trigger = event.currentTarget as HTMLElement;
        await this.store.confirm();
        this.keepFocus(trigger);
    }

    protected async unlink(event: Event): Promise<void> {
        if (this.store.phase() !== 'linked' || this.store.blocked()) return;
        const trigger = event.currentTarget as HTMLElement;
        const confirmed = await this.dialogs.confirm({
            title: this.t('minecraftLink.unlinkTitle'),
            body: this.trans.instant('minecraftLink.unlinkBody', {
                name: this.store.state()?.association?.displayName ?? '',
            }) as string,
            confirmLabel: this.t('minecraftLink.unlink'),
            cancelLabel: this.t('authSignIn.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        await this.store.unlink();
        this.keepFocus(trigger);
    }

    /** A pressed button the answer took away hands focus to the section's heading. */
    private keepFocus(trigger: HTMLElement): void {
        afterNextRender(() => {
            if (!trigger.isConnected) {
                this.element.nativeElement.querySelector<HTMLElement>('#minecraft-link-title')?.focus();
            }
        }, { injector: this.injector });
    }
}
