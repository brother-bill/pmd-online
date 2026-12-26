import { computed, signal } from '@angular/core';
import type { WorldGuildPlace } from '@singularity/pmd-contracts';
import { Subject } from 'rxjs';
import type { ChatPayload } from '../app/features/multiplayer/lib/chat/chat-protocol';
import type { ReceivedGuildMessage } from '../app/features/multiplayer/services/guild-messages.service';
import type { GuildRosterMember } from '../app/features/multiplayer/services/guild-roster';

/** A guildmate as the roster names them. */
export function guildmate(userId: number, name: string, teamName = ''): GuildRosterMember {
    return { userId, name, teamName, rankTier: 1 };
}

/**
 * `GuildMessagesService` for a spec about what is built on it (the Guild
 * channel, its settings row, the Guild Roll's roster): the same surface over
 * signals, no account, relay or roster. `arrive` is a guildmate's line,
 * `unheard` the relay's `guildRe`; `sent` is what would have left.
 */
export class FakeGuildMessages {
    readonly enabled = signal(false);
    /** In a Guild, in a world whose relay has the channel: the other half of `available`. */
    readonly reachable = signal(true);
    readonly available = computed(() => this.enabled() && this.reachable());
    readonly around = signal<ReadonlyMap<number, WorldGuildPlace>>(new Map());
    readonly received = new Subject<ReceivedGuildMessage>();
    readonly unheard = new Subject<void>();
    readonly cleared = new Subject<number | 'all'>();
    acceptsFreeText: () => boolean = () => true;

    readonly sent: ChatPayload[] = [];
    /** What `send` answers: false is a frame that did not leave. */
    leaves = true;

    setEnabled(on: boolean): Promise<boolean> {
        this.enabled.set(on);
        return Promise.resolve(true);
    }

    send(payload: ChatPayload): boolean {
        if (this.leaves) this.sent.push(payload);
        return this.leaves;
    }

    arrive(from: GuildRosterMember, text: string, at = Date.now()): void {
        this.received.next({ from, line: { k: 't', p: '', t: text }, at });
    }
}
