import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGameMenuComponent, type LibGameMenuSelectEvent } from '@singularity/ngx-ui';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ChatService } from '../../services/chat.service';
import { FriendsService } from '../../services/friends.service';
import { PartySessionService } from '../../services/party-session.service';
import { PlayerProfileService } from '../../services/player-profile.service';
import type { ChatEntry } from '../../lib/chat/chat-protocol';
import { chatLineActionOptions, type ChatLineAction } from './chat-line-actions';

/**
 * The menu a press on another player's chat line opens (owner 2026-12-10,
 * Discord sync, epic #84): View profile, Add friend, Mute, Report and, on a
 * guildmate's Guild line, Block, each only where it can act
 * (`chatLineActionOptions`). It replaced the row that
 * WAS a mute toggle, with Report beside it, which a thumb on a phone hit by
 * accident: now nothing happens to anyone until a row of this menu is
 * chosen.
 *
 * It stands where the transcript was, as the Quick Chat menu does, under a
 * line saying whose words these are. The menu is ngx-ui's `lib-game-menu`:
 * arrows or the d-pad move its cursor, Enter, Space or A choose, and
 * Escape or B is `back`, which hands the player to the line they came from.
 *
 * What a choice says goes out through `announce`, to the chat widget's one
 * polite live region. View profile puts the sender's player card up on the
 * town map (`HubMenuService.openPeerCard`) and emits `handedOff`: the card
 * takes focus, so the widget closes without handing it back to the game.
 */
@Component({
    selector: 'app-chat-line-actions',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameMenuComponent, LibGameButtonDirective],
    template: `
        <p class="who">
            <span class="name">{{ entry().name }}</span>
            <span class="said">{{ entry().text || entry().glyph }}</span>
        </p>
        <lib-game-menu
            class="line-actions"
            [options]="options()"
            [(activeIndex)]="activeIndex"
            [ariaLabel]="t('story.chat.actions.title', { name: entry().name })"
            [keyboardEnabled]="!covered()"
            [gamepadEnabled]="!covered()"
            (selected)="onSelected($event)"
            (back)="back.emit()" />
        <button type="button" libGameBtn variant="secondary" class="actions-back" (click)="back.emit()">
            {{ t('story.chat.actions.back') }}
        </button>
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                gap: 0.4em;
            }

            .who {
                margin: 0;
                overflow-wrap: anywhere;
                line-height: 1.3;
            }

            .name {
                color: var(--pmd-gold);
                margin-right: 0.4em;
            }
        `,
    ],
})
export class ChatLineActionsComponent {
    private readonly chat = inject(ChatService);
    private readonly hubMenu = inject(HubMenuService);
    private readonly auth = inject(PmdAuthService);
    private readonly session = inject(PartySessionService);
    private readonly profiles = inject(PlayerProfileService);
    private readonly friends = inject(FriendsService);
    private readonly trans = inject(TranslationService);
    private readonly announcer = inject(LiveAnnouncer);
    /** Block's question only: what covers the chat is the widget's to say (`covered`). */
    private readonly dialogs = inject(DialogService);

    /** The line the menu is about: another player's, never our own. */
    readonly entry = input.required<ChatEntry>();
    /** Something over the chat has the keys and the pad (the widget's `covered`). */
    readonly covered = input(false);
    /** Back to the transcript, focus on this line. */
    readonly back = output<void>();
    /** What a choice did, for the widget's polite live region. */
    readonly announce = output<string>();
    /** The player card took over (View profile): close chat without taking focus back. */
    readonly handedOff = output<void>();

    protected readonly activeIndex = signal(0);
    /** A friend request from this menu is out; a second press says so instead of sending again. */
    private readonly friendBusy = signal(false);
    private readonly blockBusy = signal(false);
    private destroyed = false;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    }

    protected readonly options = computed(() => {
        const entry = this.entry();
        // Read for the reaction only: a mute or a report changes the rows.
        this.chat.mutesKey();
        return chatLineActionOptions(
            {
                canViewProfile: this.hubMenu.canOpenPeerCard(entry.peerId),
                canAddFriend:
                    this.auth.isSignedIn() && this.session.inWorld() && this.chat.worldSenderOf(entry) !== null,
                friendBusy: this.friendBusy(),
                muted: this.chat.isMuted(entry.name),
                canReport: this.chat.canReport(entry),
                reported: this.chat.isReported(entry),
                canBlock: this.auth.isSignedIn() && !!entry.guild?.from,
                blockBusy: this.blockBusy(),
            },
            entry.name,
            (key, params) => this.t(key, params),
        );
    });

    protected onSelected(event: LibGameMenuSelectEvent<ChatLineAction>): void {
        const entry = this.entry();
        switch (event.option.value) {
            case 'profile':
                if (this.hubMenu.openPeerCard(entry.peerId)) this.handedOff.emit();
                else this.announce.emit(this.t('story.chat.actions.profileGone', { name: entry.name }));
                return;
            case 'friend':
                if (this.friendBusy()) this.announce.emit(this.t('story.friends.action.reason.busy'));
                else void this.addFriend(entry);
                return;
            case 'mute': {
                const wasMuted = this.chat.isMuted(entry.name);
                this.chat.toggleMute(entry.name);
                this.announce.emit(
                    this.t(wasMuted ? 'story.chat.actions.unmuted' : 'story.chat.actions.muted', { name: entry.name }),
                );
                return;
            }
            case 'report': {
                if (this.chat.isReported(entry)) {
                    this.announce.emit(this.t('story.chat.reportedLabel', { name: entry.name }));
                    return;
                }
                const key = this.chat.reportLine(entry) ? 'story.chat.reportedAnnounce' : 'story.chat.reportFailed';
                this.announce.emit(this.t(key, { name: entry.name }));
                return;
            }
            case 'block':
                if (this.blockBusy()) this.announce.emit(this.t('story.friends.action.reason.busy'));
                else void this.block(entry);
                return;
        }
    }

    /**
     * Block a guildmate, after saying what that ends, as their player card
     * does (doc 84 §4.2): by account, with the mute that hides them in Zosma.
     * Their Guild lines go with them, so the menu does too.
     */
    private async block(entry: ChatEntry): Promise<void> {
        const userId = entry.guild?.from;
        if (!userId) return;
        const account = this.auth.accountVersion;
        this.blockBusy.set(true);
        try {
            const friend = this.friends.friends()?.some(row => row.userId === userId) ?? false;
            const confirmed = await this.dialogs.confirm({
                title: this.t('story.friends.block.title', { team: entry.name }),
                body: this.t(friend ? 'story.friends.block.body' : 'story.friends.block.body-stranger', { team: entry.name }),
                confirmLabel: this.t('story.friends.block.confirm'),
                cancelLabel: this.t('story.friends.block.cancel'),
                defaultTo: 'cancel',
            });
            // The answer was about the account that was asked.
            if (!confirmed || this.auth.accountVersion !== account) return;
            const result = await this.friends.block(userId);
            if (result.code === 'stale') return;
            if (result.code === 'success') this.chat.mute(entry.name);
            // To the page's own live region: chat may have closed under the question.
            void this.announcer.announce(
                result.code === 'success' ? this.t('story.friends.block.done', { team: entry.name }) : this.t(result.key),
                'polite',
            );
            if (result.code === 'success' && !this.destroyed) this.back.emit();
        } finally {
            if (!this.destroyed) this.blockBusy.set(false);
        }
    }

    /**
     * A friend request to the line's sender, through their card token (the
     * only way to reach a stranger's account, #4541): api-time's card says
     * where we already stand, so a friend or a request already sent is said
     * rather than sent again, and their own pending request is accepted.
     */
    private async addFriend(entry: ChatEntry): Promise<void> {
        const worldPeerId = this.chat.worldSenderOf(entry);
        if (worldPeerId === null) return;
        this.friendBusy.set(true);
        try {
            const profile = await this.profiles.load(worldPeerId);
            if (this.destroyed) return;
            if (!profile.ok) {
                this.announce.emit(
                    profile.reason === 'signed-out'
                        ? this.t('story.friends.outcome.signed-out')
                        : profile.reason === 'rate-limited'
                            ? this.t('story.friends.outcome.rate-limited')
                            : this.t('story.chat.actions.friendUnavailable', { name: entry.name }),
                );
                return;
            }
            switch (profile.relation) {
                case 'self':
                    this.announce.emit(this.t('story.friends.outcome.self-request'));
                    return;
                case 'friend':
                    this.announce.emit(this.t('story.friends.outcome.already-friends'));
                    return;
                case 'outgoing':
                    this.announce.emit(this.t('story.friends.outcome.request-pending'));
                    return;
            }
            const result =
                profile.relation === 'incoming' && profile.requestId !== null
                    ? await this.friends.accept(profile.requestId)
                    : await this.friends.sendToWorldPeer(profile.token);
            if (result.code === 'stale' || this.destroyed) return;
            // The relation moved: the next card or press asks api-time again.
            if (result.code === 'success') this.profiles.forget(worldPeerId);
            this.announce.emit(
                result.code === 'success'
                    ? this.t(
                        profile.relation === 'incoming' ? 'story.chat.actions.friendAccepted' : 'story.chat.actions.friendSent',
                        { name: entry.name },
                    )
                    : this.t(result.key),
            );
        } finally {
            if (!this.destroyed) this.friendBusy.set(false);
        }
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
