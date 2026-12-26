import { chatLineActionOptions, type ChatLineActionState } from './chat-line-actions';

/**
 * The rows a press on another player's chat line offers (owner 2026-12-10,
 * epic #84): which appear, in which order, and what each says. Keys echo
 * back, so the table reads the keys.
 */
const t = (key: string, params?: Record<string, string>) =>
    params ? `${key}(${Object.values(params).join(',')})` : key;

const none: ChatLineActionState = {
    canViewProfile: false,
    canAddFriend: false,
    friendBusy: false,
    muted: false,
    canReport: false,
    reported: false,
    canBlock: false,
    blockBusy: false,
};

describe('chatLineActionOptions', () => {
    it('always offers Mute, named for whom', () => {
        expect(chatLineActionOptions(none, 'Brave Lotad', t)).toEqual([
            { label: 'story.chat.actions.mute', ariaLabel: 'story.chat.actions.muteLabel(Brave Lotad)', value: 'mute' },
        ]);
    });

    it('orders the rows View profile, Add friend, Mute, Report, Block', () => {
        const all = { ...none, canViewProfile: true, canAddFriend: true, canReport: true, canBlock: true };
        expect(chatLineActionOptions(all, 'A', t).map(option => option.value)).toEqual([
            'profile',
            'friend',
            'mute',
            'report',
            'block',
        ]);
    });

    it('says Unmute for a muted sender', () => {
        const [mute] = chatLineActionOptions({ ...none, muted: true }, 'A', t);
        expect(mute).toMatchObject({ label: 'story.chat.actions.unmute', ariaLabel: 'story.chat.actions.unmuteLabel(A)' });
    });

    it('keeps a reported line’s row, refused, so a press can say it was reported', () => {
        const report = chatLineActionOptions({ ...none, canReport: true, reported: true }, 'A', t).at(-1);
        expect(report).toMatchObject({ label: 'story.chat.reported', refused: true, value: 'report' });
    });

    it('refuses Block while one is being asked about, and names whom', () => {
        const block = chatLineActionOptions({ ...none, canBlock: true, blockBusy: true }, 'A', t).at(-1);
        expect(block).toMatchObject({ refused: true, ariaLabel: 'story.friends.block.name(A)', value: 'block' });
    });

    it('refuses Add friend while a request is out, and names the sender in its label', () => {
        const [friend] = chatLineActionOptions({ ...none, canAddFriend: true, friendBusy: true }, 'A', t);
        expect(friend).toMatchObject({ refused: true, ariaLabel: 'story.friends.action.add-name(A)', value: 'friend' });
    });
});
