import { computed, signal } from '@angular/core';
import type { Friend } from '@singularity/pmd-contracts';
import { Subject } from 'rxjs';
import type { ChatPayload } from '../app/features/multiplayer/lib/chat/chat-protocol';
import type { DmLine } from '../app/features/multiplayer/lib/dm/dm-history';
import type { ReceivedFriendMessage } from '../app/features/multiplayer/services/friend-messages.service';

/** A friends-list row, with the fields Friends chat reads. */
export function friendCard(userId: number, teamName: string, alias = 'Brave Pikachu #1234'): Friend {
    return { userId, teamName, alias, aliasAvatar: 'Pikachu', leaderSpecies: null, rankTier: 1, since: '2026-12-01' };
}

/**
 * `FriendMessagesService` for a spec about what is built on it (the Friends
 * channel, its settings row): the same surface over signals and a map, no
 * account, relay or storage. `arrive` is a friend's line, `refuse` the
 * relay's `unreachable`; `sent` is what would have left.
 */
export class FakeFriendMessages {
    readonly enabled = signal(false);
    /** Whether a world is held and somebody is signed in: the other half of `available`. */
    readonly reachable = signal(true);
    readonly available = computed(() => this.enabled() && this.reachable());
    readonly onlineFriendIds = signal<readonly number[]>([]);
    readonly received = new Subject<ReceivedFriendMessage>();
    readonly unreachable = new Subject<number>();
    readonly cleared = new Subject<readonly number[] | 'all'>();
    acceptsFreeText: () => boolean = () => true;

    readonly sent: { to: number; payload: ChatPayload }[] = [];
    /** What `send` answers: false is a frame that did not leave. */
    leaves = true;
    private readonly kept = signal<ReadonlyMap<number, readonly DmLine[]>>(new Map());

    setEnabled(on: boolean): Promise<boolean> {
        this.enabled.set(on);
        return Promise.resolve(true);
    }

    send(to: number, payload: ChatPayload): boolean {
        if (!this.leaves) return false;
        this.sent.push({ to, payload });
        const { k, p, t, ts } = payload;
        if (k !== 'e') this.keep(to, { at: ts, dir: 'out', k, p, t, delivered: true });
        return true;
    }

    conversation(friend: number): readonly DmLine[] {
        return this.kept().get(friend) ?? [];
    }

    clearAll(): void {
        this.kept.set(new Map());
        this.cleared.next('all');
    }

    /** A line kept on this device, as one read back from storage. */
    keep(friend: number, line: Partial<DmLine> & Pick<DmLine, 'at'>): DmLine {
        const row: DmLine = { dir: 'in', k: 't', p: '', t: '', delivered: true, ...line };
        this.kept.update(map => new Map(map).set(friend, [...(map.get(friend) ?? []), row]));
        return row;
    }

    /** A friend's line lands: kept, then announced, as the real one does. */
    arrive(friend: number, text: string, at = Date.now()): void {
        this.received.next({ friend, line: this.keep(friend, { at, t: text }) });
    }

    refuse(friend: number): void {
        this.kept.update(map => {
            const lines = [...(map.get(friend) ?? [])];
            const last = lines.map(line => line.dir).lastIndexOf('out');
            if (last >= 0) lines[last] = { ...lines[last], delivered: false };
            return new Map(map).set(friend, lines);
        });
        this.unreachable.next(friend);
    }
}
