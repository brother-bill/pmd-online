import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { FRIEND_PLOT_CONFIG, type PlayerCard } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { FriendPlotsService } from '../../../services/friend-plots.service';
import type { FriendPlotsActionResult, FriendPlotsRead } from '../../../services/friend-plots.service';
import { friendCardName } from '../../../../multiplayer/ui/dialog/friend-action/friend-action.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * One friend-plot sign (design doc 22 §6.4, ticket #2018), read with `E`/`A`
 * or a tap on the plot scene.
 *
 * Who is reading decides what the sign offers, and the server's `viewer`
 * block is the only thing that decides it — nothing is guessed from a name:
 *
 *  - **the host**, on their own road: who holds the plot, a "May decorate"
 *    switch and Evict (which says out loud that the friend is refunded);
 *  - **a friend who `canBuy`**: the price and Buy deed. The balance is
 *    checked before the request and debited only on 2xx
 *    (`FriendPlotsService.buy`);
 *  - **anyone else at an unsold sign**: "Only <host>'s friends can buy this
 *    plot", or why a friend cannot buy one more;
 *  - **the deed holder**: Give up deed (which says out loud: no refund).
 *
 * Everyone gets **Tour the show home** (unsold) or **Look around** (sold):
 * the slot's own view, which the plot scene opens once the sign is down.
 *
 * Every irreversible verb asks first through `DialogService.confirm` with
 * Cancel focused, and every outcome is spoken in the one polite live region.
 * The sign closes with `changed: true` after anything that moved the server,
 * which is the scene's cue to read the three slots again. Closing it is the
 * frame's X (or B / Escape), which carries no result, so the scene also asks
 * the sign itself (`changed`).
 */

/** Whose road the sign stands on. */
export type FriendPlotHost =
    | { mine: true }
    | { mine: false; userId: number; teamName: string };

export interface FriendPlotSignData {
    host: FriendPlotHost;
    /** 0..2 — shown to the player as 1..3. */
    slot: number;
    /** The host's three slots as last read, or null where no read is possible (a live or model visit). */
    read: FriendPlotsRead | null;
}

export interface FriendPlotSignResult {
    changed: boolean;
    /** The line the scene says once the sign is down, after a deed changed hands. */
    doneKey?: string;
    /** Walk into the slot's view: the show home, or the holder's lot. */
    enter?: boolean;
}

type SignView =
    | 'host-unsold'
    | 'host-unread'
    | 'host-sold'
    | 'buyable'
    | 'not-friend'
    | 'already-owns'
    | 'deed-limit'
    | 'unread'
    | 'owner'
    | 'neighbour';

@Component({
    selector: 'app-friend-plot-sign-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>

            <p class="line">{{ line() }}</p>
            @if (owner() === null) {
            <p class="line minor">{{ t('story.home.plots.sign.show-home') }}</p>
            }

            @switch (view()) {
                @case ('buyable') {
                <p class="line">{{ t('story.home.plots.sign.price', { price }) }}</p>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [attr.aria-label]="t('story.home.plots.buy.name', { slot: slotLabel })"
                    [attr.aria-disabled]="busy() ? 'true' : null"
                    (click)="buy()">
                    {{ t('story.home.plots.buy.label') }}
                </button>
                }
                @case ('host-sold') {
                <button
                    type="button"
                    role="switch"
                    libGameBtn variant="secondary" class="action"
                    [attr.aria-checked]="mayDecorate() ? 'true' : 'false'"
                    [attr.aria-disabled]="busy() ? 'true' : null"
                    (click)="toggleDecorate()">
                    {{ t('story.home.plots.sign.may-decorate') }}:
                    {{ t(mayDecorate() ? 'story.home.plots.sign.on' : 'story.home.plots.sign.off') }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [attr.aria-label]="t('story.home.plots.evict.name', { team: ownerName() })"
                    [attr.aria-disabled]="busy() ? 'true' : null"
                    (click)="evict()">
                    {{ t('story.home.plots.evict.label') }}
                </button>
                }
                @case ('owner') {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [attr.aria-label]="t('story.home.plots.give-up.name', { team: hostName })"
                    [attr.aria-disabled]="busy() ? 'true' : null"
                    (click)="giveUp()">
                    {{ t('story.home.plots.give-up.label') }}
                </button>
                }
            }

            <p class="notice" role="status" aria-live="polite">{{ notice() }}</p>

            <button type="button" libGameBtn variant="secondary" class="action enter" pmdDialogFooter (click)="enter()">
                {{ t(owner() === null ? 'story.home.plots.sign.tour' : 'story.home.plots.sign.look') }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [`
        app-pmd-dialog-frame { width: 360px; }
        h2.title { margin: 0 0 8px; font-size: calc(16px * var(--ui-font-scale, 1)); }
        .line {
            margin: 0 0 6px;
            font-size: calc(12px * var(--ui-font-scale, 1));
            line-height: 1.3;
        }
        .minor { color: rgba(255, 255, 255, 0.72); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); }
        .action {
            display: block;
            margin: 4px 0;
            padding: 8px 12px;
            font-size: calc(12px * var(--ui-font-scale, 1));
            line-height: 1.3;
        }
        .action[aria-disabled='true'] { opacity: 0.6; cursor: default; }
        .notice {
            margin: 4px 0 0;
            min-height: calc(13px * var(--ui-font-scale, 1));
            font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            line-height: 1.2;
            color: var(--pmd-info);
        }
        .enter { align-self: flex-end; }
    `],
})
export class FriendPlotSignDialogComponent {
    protected readonly data = inject<FriendPlotSignData>(DIALOG_DATA);
    private readonly ref = inject<DialogRef<FriendPlotSignResult>>(DialogRef);
    private readonly plots = inject(FriendPlotsService);
    private readonly dialogs = inject(DialogService);
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);

    protected readonly price = String(FRIEND_PLOT_CONFIG.deedPrice);
    protected readonly slotLabel = String(this.data.slot + 1);
    protected readonly hostName = this.data.host.mine ? '' : this.data.host.teamName;

    protected readonly notice = signal('');
    protected readonly busy = signal(false);
    private moved = false;
    private destroyed = false;

    private readonly plot = this.data.read?.ok
        ? this.data.read.plots.find(plot => plot.slot === this.data.slot) ?? null
        : null;
    protected readonly owner = signal<Readonly<PlayerCard> | null>(this.plot?.owner ?? null);
    protected readonly mayDecorate = signal(this.plot?.mayDecorate ?? false);

    protected readonly view = computed<SignView>(() => {
        const read = this.data.read;
        const owner = this.owner();
        if (this.data.host.mine) {
            if (!read?.ok) return 'host-unread';
            return owner ? 'host-sold' : 'host-unsold';
        }
        if (!read?.ok) return 'unread';
        const viewer = read.viewer;
        if (owner) return viewer.ownedSlot === this.data.slot ? 'owner' : 'neighbour';
        if (viewer.canBuy) return 'buyable';
        if (!viewer.isFriend) return 'not-friend';
        return viewer.ownedSlot !== null ? 'already-owns' : 'deed-limit';
    });

    protected readonly ownerName = computed(() => {
        const owner = this.owner();
        return owner ? friendCardName(owner) : '';
    });

    protected readonly title = computed(() => {
        const view = this.view();
        if (view === 'owner') return this.t('story.home.plots.sign.yours');
        const owner = this.owner();
        return owner
            ? this.t('story.home.plots.sign.owned', { team: this.ownerName() })
            : this.t('story.home.plots.sign.for-sale', { slot: this.slotLabel });
    });

    protected readonly line = computed(() => {
        const team = this.ownerName();
        switch (this.view()) {
            case 'host-unsold':
                return this.t('story.home.plots.sign.host-unsold', { price: this.price });
            case 'host-unread':
                return this.t(this.hostUnreadKey());
            case 'host-sold':
                return this.t(this.mayDecorate() ? 'story.home.plots.sign.decorate-on' : 'story.home.plots.sign.decorate-off', { team });
            case 'buyable':
                return this.t('story.home.plots.sign.buyable', { team: this.hostName });
            case 'not-friend':
                return this.t('story.home.plots.sign.not-friend', { team: this.hostName });
            case 'already-owns':
                return this.t('story.home.plots.sign.already-owns');
            case 'deed-limit':
                return this.t('story.home.plots.sign.deed-limit', { max: String(FRIEND_PLOT_CONFIG.maxDeedsPerPlayer) });
            case 'unread':
                return this.t('story.home.plots.sign.unread');
            case 'owner':
                return this.t(this.mayDecorate() ? 'story.home.plots.sign.owner-decorate-on' : 'story.home.plots.sign.owner-decorate-off', { team: this.hostName });
            case 'neighbour':
                return this.t('story.home.plots.sign.neighbour', { team });
        }
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    }

    /** Why the host's own read failed: signed out and unshared each have a fix. */
    private hostUnreadKey(): string {
        const read = this.data.read;
        const code = read && !read.ok ? read.outcome.code : null;
        if (code === 'signed-out') return 'story.home.plots.sign.host-signed-out';
        if (code === 'home-gone') return 'story.home.plots.sign.host-unshared';
        return 'story.home.plots.sign.unread';
    }

    protected async buy(): Promise<void> {
        if (this.busy() || this.data.host.mine) return;
        const host = this.data.host;
        const money = (await this.save.getProfile()).money;
        if (this.destroyed) return;
        if (money < FRIEND_PLOT_CONFIG.deedPrice) {
            this.notice.set(this.t('story.home.plots.buy.short', { price: this.price, money: String(money) }));
            return;
        }
        const confirmed = await this.dialogs.confirm({
            title: this.t('story.home.plots.buy.title'),
            body: this.t('story.home.plots.buy.body', {
                slot: this.slotLabel, team: host.teamName, price: this.price, money: String(money),
            }),
            confirmLabel: this.t('story.home.plots.buy.confirm'),
            cancelLabel: this.t('story.home.plots.buy.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed || this.destroyed) return;
        await this.run(() => this.plots.buy(host.userId, this.data.slot), 'story.home.plots.done.bought');
    }

    protected async toggleDecorate(): Promise<void> {
        if (this.busy()) return;
        const next = !this.mayDecorate();
        const result = await this.run(() => this.plots.setPermission(this.data.slot, next));
        if (result?.code === 'success') {
            this.mayDecorate.set(next);
            this.notice.set(this.t(next ? 'story.home.plots.sign.decorate-on' : 'story.home.plots.sign.decorate-off', { team: this.ownerName() }));
        }
    }

    protected async evict(): Promise<void> {
        if (this.busy()) return;
        const team = this.ownerName();
        const confirmed = await this.dialogs.confirm({
            title: this.t('story.home.plots.evict.title', { team }),
            body: this.t('story.home.plots.evict.body', { team, price: this.price }),
            confirmLabel: this.t('story.home.plots.evict.confirm'),
            cancelLabel: this.t('story.home.plots.evict.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed || this.destroyed) return;
        await this.run(() => this.plots.evict(this.data.slot), 'story.home.plots.done.evicted');
    }

    protected async giveUp(): Promise<void> {
        if (this.busy() || this.data.host.mine) return;
        const host = this.data.host;
        const confirmed = await this.dialogs.confirm({
            title: this.t('story.home.plots.give-up.title'),
            body: this.t('story.home.plots.give-up.body', { team: host.teamName, price: this.price }),
            confirmLabel: this.t('story.home.plots.give-up.confirm'),
            cancelLabel: this.t('story.home.plots.give-up.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed || this.destroyed) return;
        await this.run(() => this.plots.giveUp(host.userId, this.data.slot), 'story.home.plots.done.given-up');
    }

    /**
     * One write, spoken. A success that changes who holds the plot closes
     * the sign, because the sign it was is no longer true; the permission
     * switch stays open and says the new state instead.
     */
    private async run(
        action: () => Promise<FriendPlotsActionResult>,
        doneKey?: string,
    ): Promise<FriendPlotsActionResult | null> {
        this.busy.set(true);
        try {
            const result = await action();
            if (this.destroyed || result.code === 'stale') return null;
            if (result.code === 'success') {
                this.moved = true;
                if (doneKey) {
                    this.ref.close({ changed: true, doneKey });
                    return result;
                }
            } else {
                this.notice.set(this.t(result.key));
            }
            return result;
        } finally {
            if (!this.destroyed) this.busy.set(false);
        }
    }

    /**
     * Whether anything moved the server while the sign was up. The X, B and
     * Escape close with no result, so the scene reads this off the sign.
     */
    get changed(): boolean {
        return this.moved;
    }

    /** Look around the slot — read-only for everyone, the deed holder included. */
    protected enter(): void {
        if (this.busy()) return;
        this.ref.close({ changed: this.changed, enter: true });
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
