import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { WikiVoteTally } from '@singularity/pmd-contracts';
import { enText } from '../../../../testing/en-pack';
import { settle } from '../../../../testing/fakes/settle';
import { enTranslation } from '../../../../testing/fakes/translation';
import { WikiVoteComponent } from './wiki-vote.component';
import { WikiVotesService } from './wiki-votes.service';
import type { WikiVoteTarget, WikiVoteWrite } from './wiki-votes.service';

/**
 * The thumbs, against the REAL en.json and a stubbed transport, through a
 * host that does what a page does with the outputs: writes the server's
 * tally back into the row and keeps the last announcement.
 */

const transStub = enTranslation();

@Component({
    selector: 'app-vote-host',
    imports: [WikiVoteComponent],
    template: `
        <app-wiki-vote
            [target]="target"
            [tally]="tally()"
            [label]="'Votes on the patch note Version 1.2'"
            [canVote]="canVote()"
            (tallyChange)="tally.set($event)"
            (announce)="said.set($event)" />
    `,
})
class VoteHostComponent {
    readonly target: WikiVoteTarget = { kind: 'patch_note', tag: 'v1.2' };
    readonly tally = signal<WikiVoteTally>({ up: 3, down: 1, mine: null });
    readonly canVote = signal(true);
    readonly said = signal('');
}

function votesStub() {
    return {
        cast: vi.fn(async (_target: WikiVoteTarget, value: 'up' | 'down'): Promise<WikiVoteWrite> => ({
            ok: true,
            tally: value === 'up' ? { up: 4, down: 1, mine: 'up' } : { up: 3, down: 2, mine: 'down' },
        })),
        remove: vi.fn(async (): Promise<WikiVoteWrite> => ({ ok: true, tally: { up: 3, down: 1, mine: null } })),
    };
}

async function render(votes = votesStub(), tally?: WikiVoteTally, canVote = true) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [VoteHostComponent],
        providers: [
            { provide: WikiVotesService, useValue: votes },
            { provide: TranslationService, useValue: transStub },
        ],
    });
    const fixture = TestBed.createComponent(VoteHostComponent);
    if (tally) fixture.componentInstance.tally.set(tally);
    fixture.componentInstance.canVote.set(canVote);
    fixture.detectChanges();
    await settle(fixture, 1);
    const host = fixture.nativeElement as HTMLElement;
    const thumb = (n: 0 | 1) => host.querySelectorAll<HTMLButtonElement>('button')[n];
    return { fixture, host, votes, up: () => thumb(0), down: () => thumb(1) };
}

const upName = (count: number) => transStub.instant('story.wiki.votes.up', { count });
const downName = (count: number) => transStub.instant('story.wiki.votes.down', { count });
const filled = (button: HTMLElement) => button.querySelector('path')!.getAttribute('fill');

describe('WikiVoteComponent', () => {
    it('draws two libGameBtn toggles in a named group, each named with its count', async () => {
        const { host, up, down } = await render();
        const group = host.querySelector('[role="group"]')!;
        expect(group.getAttribute('aria-label')).toBe('Votes on the patch note Version 1.2');
        expect(group.getAttribute('aria-busy')).toBeNull();
        expect(host.querySelectorAll('button')).toHaveLength(2);
        for (const button of [up(), down()]) {
            expect(button.hasAttribute('libgamebtn')).toBe(true);
            expect(button.getAttribute('variant')).toBe('secondary');
            expect(button.getAttribute('aria-pressed')).toBe('false');
            expect(filled(button)).toBe('none');
            expect(button.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
        }
        expect(up().getAttribute('aria-label')).toBe(upName(3));
        expect(down().getAttribute('aria-label')).toBe(downName(1));
        expect(upName(3)).toContain('3');
        // The visible count is in the name (WCAG 2.5.3).
        expect(up().textContent!.trim()).toBe('3');
    });

    it('casts on an unpressed thumb, then shows the server’s tally pressed and filled', async () => {
        const { fixture, votes, up } = await render();
        up().click();
        await settle(fixture);
        expect(votes.cast).toHaveBeenCalledWith({ kind: 'patch_note', tag: 'v1.2' }, 'up');
        expect(votes.remove).not.toHaveBeenCalled();
        expect(up().getAttribute('aria-pressed')).toBe('true');
        expect(filled(up())).toBe('currentColor');
        expect(up().getAttribute('aria-label')).toBe(upName(4));
        expect(fixture.componentInstance.said()).toBe(enText('story.wiki.votes.castUp'));
    });

    it('switches with the other thumb, and removes with the pressed one', async () => {
        const { fixture, votes, up, down } = await render(undefined, { up: 4, down: 1, mine: 'up' });
        down().click();
        await settle(fixture);
        expect(votes.cast).toHaveBeenCalledWith({ kind: 'patch_note', tag: 'v1.2' }, 'down');
        expect(down().getAttribute('aria-pressed')).toBe('true');
        expect(up().getAttribute('aria-pressed')).toBe('false');
        expect(fixture.componentInstance.said()).toBe(enText('story.wiki.votes.castDown'));

        down().click();
        await settle(fixture);
        expect(votes.remove).toHaveBeenCalledWith({ kind: 'patch_note', tag: 'v1.2' });
        expect(down().getAttribute('aria-pressed')).toBe('false');
        expect(fixture.componentInstance.said()).toBe(enText('story.wiki.votes.removed'));
    });

    it('is busy while a write is out: presses ignored, nothing disabled, focus kept, counts unchanged', async () => {
        const votes = votesStub();
        let answer!: (write: WikiVoteWrite) => void;
        votes.cast.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
        const { fixture, host, up, down } = await render(votes);
        up().focus();
        up().click();
        fixture.detectChanges();

        expect(host.querySelector('[role="group"]')!.getAttribute('aria-busy')).toBe('true');
        expect(up().disabled).toBe(false);
        expect(document.activeElement).toBe(up());
        // No optimistic count.
        expect(up().getAttribute('aria-label')).toBe(upName(3));
        down().click();
        up().click();
        expect(votes.cast).toHaveBeenCalledTimes(1);
        expect(votes.remove).not.toHaveBeenCalled();

        answer({ ok: true, tally: { up: 4, down: 1, mine: 'up' } });
        await settle(fixture);
        expect(host.querySelector('[role="group"]')!.getAttribute('aria-busy')).toBeNull();
        expect(document.activeElement).toBe(up());
        expect(up().getAttribute('aria-label')).toBe(upName(4));
    });

    it('announces a refusal and leaves the counts as they were', async () => {
        const votes = votesStub();
        votes.cast.mockResolvedValueOnce({ ok: false, reason: 'vote_target_deleted' });
        const { fixture, up } = await render(votes);
        up().click();
        await settle(fixture);
        expect(fixture.componentInstance.said()).toBe(enText('story.wiki.votes.error.gone'));
        expect(fixture.componentInstance.tally()).toEqual({ up: 3, down: 1, mine: null });
        expect(up().getAttribute('aria-pressed')).toBe('false');
        expect(up().getAttribute('aria-label')).toBe(upName(3));
    });

    it('shows counts as named text, with no buttons, when it cannot vote', async () => {
        const { host } = await render(undefined, undefined, false);
        expect(host.querySelectorAll('button')).toHaveLength(0);
        const group = host.querySelector('[role="group"]')!;
        expect(group.getAttribute('aria-label')).toBe('Votes on the patch note Version 1.2');
        expect(group.textContent).toContain(upName(3));
        expect(group.textContent).toContain(downName(1));
    });
});
