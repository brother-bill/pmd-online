import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import type { WikiVoteTally, WikiVoteValue } from '@singularity/pmd-contracts';
import { WIKI_VOTE_REFUSAL_KEYS, WikiVotesService } from './wiki-votes.service';
import type { WikiVoteTarget } from './wiki-votes.service';

/** The line announced once a write lands, by the vote the server now holds. */
const OUTCOME_KEYS: Readonly<Record<WikiVoteValue | 'none', string>> = {
    up: 'story.wiki.votes.castUp',
    down: 'story.wiki.votes.castDown',
    none: 'story.wiki.votes.removed',
};

/** Each thumb's accessible name, with its count in it. */
const COUNT_KEYS: Readonly<Record<WikiVoteValue, string>> = {
    up: 'story.wiki.votes.up',
    down: 'story.wiki.votes.down',
};

/**
 * Thumbs up / thumbs down on one wiki target (#4263, complaint 3).
 *
 * **Two toggles, or two counts.** With `canVote`, each thumb is a
 * `libGameBtn` toggle whose pressed state is `aria-pressed` (ngx-ui's
 * selected look, so no CSS of its own here) AND a glyph that fills, so the
 * state is never color alone. Without it (a guest, or the author's own
 * comment) the same counts are plain text with the same names, and there is
 * nothing to press.
 *
 * **Server-authoritative.** A press sends the write and waits: the counts on
 * screen change only when the server's tally comes back, through
 * `tallyChange`, which the owner of the row writes into the row's `votes`. A
 * refusal therefore leaves the counts exactly as they were, with nothing to
 * roll back. While a write is out the group is `aria-busy` and further
 * presses are ignored, but no button is `disabled`: a disabled button drops
 * the focus of the player who just pressed it.
 *
 * Pressing the pressed thumb takes the vote back (`DELETE`); pressing the
 * other one switches it (`PUT`, which replaces).
 *
 * **What it says** goes out through `announce`, into the polite notice the
 * page already has, so a page has one live region and not one per row.
 */
@Component({
    selector: 'app-wiki-vote',
    imports: [LibGameButtonDirective, NgTemplateOutlet],
    templateUrl: './wiki-vote.component.html',
    styleUrl: './wiki-vote.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WikiVoteComponent {
    private readonly votes = inject(WikiVotesService);
    private readonly trans = inject(TranslationService);

    /** What the vote is on. */
    readonly target = input.required<WikiVoteTarget>();
    /** The target's tally, as the server last answered it. */
    readonly tally = input.required<WikiVoteTally>();
    /** The group's accessible name: whose comment (or which note) these votes are on. */
    readonly label = input.required<string>();
    /** False for a guest and for the author's own comment: counts, no buttons. */
    readonly canVote = input(false);

    /** The server's tally after a write landed. */
    readonly tallyChange = output<WikiVoteTally>();
    /** A line for the page's polite notice: the outcome, or the refusal. */
    readonly announce = output<string>();

    protected readonly pending = signal(false);
    protected readonly thumbs: readonly WikiVoteValue[] = ['up', 'down'];

    protected countLabel(value: WikiVoteValue): string {
        return this.t(COUNT_KEYS[value], { count: this.tally()[value] });
    }

    protected pressed(value: WikiVoteValue): boolean {
        return this.tally().mine === value;
    }

    protected async press(value: WikiVoteValue): Promise<void> {
        if (this.pending()) return;
        this.pending.set(true);
        const target = this.target();
        const result = this.pressed(value)
            ? await this.votes.remove(target)
            : await this.votes.cast(target, value);
        this.pending.set(false);
        if (!result.ok) {
            this.announce.emit(this.t(WIKI_VOTE_REFUSAL_KEYS[result.reason]));
            return;
        }
        this.tallyChange.emit(result.tally);
        this.announce.emit(this.t(OUTCOME_KEYS[result.tally.mine ?? 'none']));
    }

    private t(key: string, params?: Record<string, unknown>): string {
        return this.trans.instant(key, params) as string;
    }
}
