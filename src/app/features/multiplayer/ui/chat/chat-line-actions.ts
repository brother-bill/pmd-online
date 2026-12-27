import type { LibGameMenuOption } from '@singularity/ngx-ui';

/**
 * What a press on another player's chat line offers (owner 2026-12-10,
 * Discord sync, epic #84): a menu instead of the old bare row-is-a-mute and
 * Report button beside it, which a thumb on a phone hit by accident.
 *
 * Pure, so the rows are a table a spec reads: which appear, in which order,
 * and what each says. `ChatLineActionsComponent` draws them and acts on them.
 */
export type ChatLineAction = 'profile' | 'friend' | 'mute' | 'report' | 'block';

/** Where the line and its sender stand, read when the menu is drawn. */
export interface ChatLineActionState {
    /** The sender is standing on this town map, so their player card can go up (`HubMenuService.canOpenPeerCard`). */
    canViewProfile: boolean;
    /** Signed in, and the world room carried the line, so a friend request has someone to go to. */
    canAddFriend: boolean;
    /** A friend request for this sender is on its way. */
    friendBusy: boolean;
    muted: boolean;
    /** `ChatService.canReport`: a stranger's typed line the world room carried. */
    canReport: boolean;
    reported: boolean;
    /** A guildmate's Guild line (doc 102): its sender is known by account, so they can be blocked from here. */
    canBlock: boolean;
    /** A block of this sender is being asked about or sent. */
    blockBusy: boolean;
}

/** `name` is the sender as the line shows them; `t` resolves a key. */
export function chatLineActionOptions(
    state: ChatLineActionState,
    name: string,
    t: (key: string, params?: Record<string, string>) => string,
): LibGameMenuOption<ChatLineAction>[] {
    const options: LibGameMenuOption<ChatLineAction>[] = [];
    if (state.canViewProfile) {
        options.push({
            label: t('story.chat.actions.viewProfile'),
            ariaLabel: t('story.chat.actions.viewProfileLabel', { name }),
            value: 'profile',
        });
    }
    if (state.canAddFriend) {
        options.push({
            label: t('story.chat.actions.addFriend'),
            ariaLabel: t('story.friends.action.add-name', { team: name }),
            // Refused rather than disabled, so a press can still say why.
            refused: state.friendBusy,
            value: 'friend',
        });
    }
    options.push({
        label: t(state.muted ? 'story.chat.actions.unmute' : 'story.chat.actions.mute'),
        ariaLabel: t(state.muted ? 'story.chat.actions.unmuteLabel' : 'story.chat.actions.muteLabel', { name }),
        value: 'mute',
    });
    if (state.canReport) {
        options.push({
            label: t(state.reported ? 'story.chat.reported' : 'story.chat.actions.report'),
            ariaLabel: t(state.reported ? 'story.chat.reportedLabel' : 'story.chat.actions.reportLabel', { name }),
            refused: state.reported,
            value: 'report',
        });
    }
    if (state.canBlock) {
        options.push({
            label: t('story.friends.block.label'),
            ariaLabel: t('story.friends.block.name', { team: name }),
            refused: state.blockBusy,
            value: 'block',
        });
    }
    return options;
}
