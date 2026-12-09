import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { PatchNote, PatchNotePage, WikiVoteTally } from '@singularity/pmd-contracts';
import { WikiPatchNotesComponent } from './wiki-patch-notes.component';
import { PatchNotesService } from './patch-notes.service';
import { WikiVotesService } from '../wiki-votes/wiki-votes.service';
import type { WikiVoteTarget, WikiVoteWrite } from '../wiki-votes/wiki-votes.service';
import { enText } from '../../../../testing/en-pack';
import { settle } from '../../../../testing/fakes/settle';
import { enTranslation } from '../../../../testing/fakes/translation';

/**
 * The wiki's Patch notes, rendered against the REAL en.json, so a dropped `story.wiki.patchNotes.*` key fails here.
 *
 * The sanitising assertions run on the rendered DOM, after BOTH gates — the
 * renderer's allowlist and Angular's sanitiser — because that is the page a
 * player gets.
 */

function note(overrides: Partial<PatchNote> = {}): PatchNote {
    return {
        tag: '2026.09.04+37431dc',
        title: 'September 4, 2026 — Calmer dialog openings',
        body: '## Fixed\n- The dialog opening animation now follows every reduced-motion setting.',
        publishedAt: '2026-09-04T12:00:00.000Z',
        isPrerelease: false,
        ...overrides,
    };
}

function page(items: PatchNote[], nextCursor: string | null = null): PatchNotePage {
    return { items, nextCursor, hasMore: nextCursor !== null };
}

/** The vote transport: a guest's, refusing, unless a test says otherwise. */
function votesStub(overrides: { signedIn?: () => boolean; cast?: unknown; remove?: unknown } = {}) {
    const { signedIn = () => false, ...writes } = overrides;
    const stub = {
        cast: vi.fn(
            async (_target: WikiVoteTarget, _value: 'up' | 'down'): Promise<WikiVoteWrite> => ({
                ok: false,
                reason: 'failed',
            }),
        ),
        remove: vi.fn(
            async (_target: WikiVoteTarget): Promise<WikiVoteWrite> => ({
                ok: false,
                reason: 'failed',
            }),
        ),
        ...writes,
    };
    Object.defineProperty(stub, 'signedIn', { get: signedIn });
    return stub as typeof stub & { readonly signedIn: boolean };
}

async function render(
    listNotes: PatchNotesService['listNotes'],
    votes: ReturnType<typeof votesStub> = votesStub(),
    recordVotes = vi.fn((_tag: string, _votes: WikiVoteTally) => undefined),
) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [WikiPatchNotesComponent],
        providers: [
            {
                provide: PatchNotesService,
                useValue: { listNotes, firstPageInHand: () => null, recordVotes },
            },
            { provide: TranslationService, useValue: enTranslation() },
            { provide: WikiVotesService, useValue: votes },
        ],
    });
    const fixture = TestBed.createComponent(WikiPatchNotesComponent);
    fixture.detectChanges();
    await settle(fixture);
    return { fixture, host: fixture.nativeElement as HTMLElement };
}

function button(host: HTMLElement, key: string): HTMLButtonElement {
    const label = enText(key);
    const found = [...host.querySelectorAll('button')].find(b => b.textContent!.trim() === label);
    if (!found) throw new Error(`no button reading "${label}"`);
    return found;
}

describe('WikiPatchNotesComponent', () => {
    it('lists notes newest first: title, tag, a localised date, and the rendered body', async () => {
        const { host } = await render(
            vi.fn(async () =>
                page([
                    note(),
                    note({
                        tag: '2026.08.05+c0b18fc',
                        title: 'August 2026',
                        publishedAt: '2026-08-05T12:00:00Z',
                    }),
                ]),
            ),
        );
        const articles = [...host.querySelectorAll('ol.note-list > li > article')];
        expect(articles).toHaveLength(2);
        expect(articles[0].querySelector('h3')!.textContent).toContain('Calmer dialog openings');
        // Each article is named by its own title.
        const titleId = articles[0].getAttribute('aria-labelledby')!;
        expect(host.querySelector(`#${titleId}`)).toBe(articles[0].querySelector('h3'));
        expect(articles[0].querySelector('.tag')!.textContent).toBe('2026.09.04+37431dc');
        const time = articles[0].querySelector('time')!;
        expect(time.getAttribute('datetime')).toBe('2026-09-04T12:00:00.000Z');
        expect(time.textContent).toBe('September 4, 2026');
        // The note's `## Fixed` sits under the h3 title, not beside it.
        expect(articles[0].querySelector('.note-body h4')!.textContent).toBe('Fixed');
        expect(articles[0].querySelector('.note-body li')!.textContent).toContain('reduced-motion');
    });

    it("gives a numbered note's sections and items their ids after the sanitiser, and asks the wiki to scroll to a #pn- fragment once it exists", async () => {
        const body = '## A. New\n\n- **A1.** **Huge Apple**: new.\n- **A2.** **Stamina Band**: new.';
        const hashes: HashChangeEvent[] = [];
        const listen = (event: Event) => hashes.push(event as HashChangeEvent);
        window.addEventListener('hashchange', listen);
        history.replaceState(history.state, '', '/wiki#pn-2026-09-04-37431dc-a2');
        try {
            const { fixture, host } = await render(vi.fn(async () => page([note({ body })])));
            const item = host.querySelector<HTMLElement>('#pn-2026-09-04-37431dc-a2');
            expect(item?.tagName).toBe('LI');
            expect(item?.textContent).toContain('Stamina Band');
            expect(item?.tabIndex).toBe(-1);
            expect(item?.hasAttribute('data-lib-cursor')).toBe(true);
            expect(host.querySelector('#pn-2026-09-04-37431dc-a')?.tagName).toBe('H4');
            expect(hashes).toHaveLength(1);
            // A later render does not scroll the reader back.
            fixture.detectChanges();
            await settle(fixture);
            expect(hashes).toHaveLength(1);
        } finally {
            window.removeEventListener('hashchange', listen);
            history.replaceState(history.state, '', '/');
        }
    });

    it('asks for no scroll when the fragment names nothing in the list', async () => {
        const hashes: Event[] = [];
        const listen = (event: Event) => hashes.push(event);
        window.addEventListener('hashchange', listen);
        history.replaceState(history.state, '', '/wiki#pn-someone-else-a1');
        try {
            await render(vi.fn(async () => page([note({ body: '## A. New\n\n- **A1.** x' })])));
            expect(hashes).toEqual([]);
        } finally {
            window.removeEventListener('hashchange', listen);
            history.replaceState(history.state, '', '/');
        }
    });

    it('strips a <script> and an onerror from a hostile body before it reaches the page', async () => {
        const { host } = await render(
            vi.fn(async () =>
                page([
                    note({
                        body: 'Safe text.\n\n<script>window.__pwned = true</script>\n\n<img src=x onerror="window.__pwned = true">\n\n[x](javascript:window.__pwned=true)',
                    }),
                ]),
            ),
        );
        const body = host.querySelector('.note-body')!;
        expect(body.textContent).toContain('Safe text.');
        expect(body.querySelector('script, img')).toBeNull();
        expect(body.querySelector('[onerror]')).toBeNull();
        expect(body.querySelector('a')).toBeNull();
        expect(body.innerHTML).not.toContain('__pwned');
        expect((window as unknown as { __pwned?: boolean }).__pwned).toBeUndefined();
    });

    it('pages with the keyset cursor and appends', async () => {
        const first = page([note()], 'cursor-2');
        const second = page([note({ tag: '2026.08.05+c0b18fc', title: 'Older' })]);
        const listNotes = vi.fn(async (cursor?: string | null) => (cursor ? second : first));
        const { fixture, host } = await render(listNotes);

        button(host, 'story.wiki.patchNotes.loadMore').click();
        await settle(fixture);

        expect(listNotes).toHaveBeenLastCalledWith('cursor-2');
        expect(host.querySelectorAll('article')).toHaveLength(2);
        expect(() => button(host, 'story.wiki.patchNotes.loadMore')).toThrow();
    });

    it('says so when there are no notes yet', async () => {
        const { host } = await render(vi.fn(async () => page([])));
        expect(host.textContent).toContain(enText('story.wiki.patchNotes.empty'));
    });

    it('shows localised no-details copy for a published release with an empty body', async () => {
        const { host } = await render(vi.fn(async () => page([note({ body: '   ' })])));
        const article = host.querySelector('article')!;

        expect(article.querySelector('.no-details')?.textContent).toContain(
            enText('story.wiki.patchNotes.noDetails'),
        );
        expect(article.querySelector('.note-body')).toBeNull();
    });

    it('offers a retry when the notes could not be read', async () => {
        const listNotes = vi.fn(async (): Promise<PatchNotePage | null> => null);
        const { fixture, host } = await render(listNotes);
        expect(host.textContent).toContain(enText('story.wiki.patchNotes.unreachable'));

        listNotes.mockResolvedValueOnce(page([note()]));
        button(host, 'story.wiki.patchNotes.retry').click();
        await settle(fixture);

        expect(listNotes).toHaveBeenCalledTimes(2);
        expect(host.querySelectorAll('article')).toHaveLength(1);
    });

    it('announces loading in the status line while the first page is on its way', async () => {
        let resolve!: (value: PatchNotePage) => void;
        const { fixture, host } = await render(
            vi.fn(() => new Promise<PatchNotePage>(done => (resolve = done))),
        );
        expect(host.querySelector('[role="status"]')!.textContent).toContain(
            enText('story.wiki.patchNotes.loading'),
        );
        resolve(page([note()]));
        await settle(fixture);
        expect(host.querySelector('[role="status"]')!.textContent!.trim()).toBe('');
    });

    it('draws a first page already in hand in its first render, with no read and no loading line', async () => {
        TestBed.resetTestingModule();
        const listNotes = vi.fn(async () => page([]));
        TestBed.configureTestingModule({
            imports: [WikiPatchNotesComponent],
            providers: [
                {
                    provide: PatchNotesService,
                    useValue: { listNotes, firstPageInHand: () => page([note()], 'cursor-2') },
                },
                { provide: TranslationService, useValue: enTranslation() },
                { provide: WikiVotesService, useValue: votesStub() },
            ],
        });
        const fixture = TestBed.createComponent(WikiPatchNotesComponent);
        // One render, no settling: the notes are already there.
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('article')).toHaveLength(1);
        expect(host.querySelector('[role="status"]')!.textContent!.trim()).toBe('');
        expect(host.textContent).not.toContain(enText('story.wiki.patchNotes.loading'));
        expect(listNotes).not.toHaveBeenCalled();
        // ...and pages on from the kept page's cursor.
        button(host, 'story.wiki.patchNotes.loadMore').click();
        expect(listNotes).toHaveBeenLastCalledWith('cursor-2');
    });
    /**
     * Thumbs on each note: the vote control on `{ kind: 'patch_note',
     * tag }`, under the meta line. The server's tally is the only count
     * drawn, and it reaches the kept first page too.
     */
    describe('votes', () => {
        const TITLE = 'September 4, 2026 — Calmer dialog openings';
        const TAG = '2026.09.04+37431dc';
        const trans = enTranslation();
        const upName = (count: number) => trans.instant('story.wiki.votes.up', { count });
        const downName = (count: number) => trans.instant('story.wiki.votes.down', { count });

        function group(host: HTMLElement, title = TITLE): HTMLElement | null {
            const label = trans.instant('story.wiki.votes.noteGroup', { title });
            return host.querySelector<HTMLElement>(`[role="group"][aria-label="${label}"]`);
        }
        function thumb(host: HTMLElement, index: 0 | 1, title = TITLE): HTMLButtonElement {
            const found = group(host, title)?.querySelectorAll<HTMLButtonElement>('button')[index];
            if (!found) throw new Error(`no thumb ${index} on "${title}"`);
            return found;
        }
        const notice = (host: HTMLElement) =>
            host.querySelector('[role="status"]')!.textContent!.trim();
        const signedIn = () => true;

        it('puts a group named for the note’s title under its meta line, before the body', async () => {
            const { host } = await render(
                vi.fn(async () => page([note({ votes: { up: 2, down: 1, mine: null } })])),
                votesStub({ signedIn }),
            );
            const article = host.querySelector('article')!;
            const votes = group(host)!;
            expect(article.contains(votes)).toBe(true);
            const vote = votes.closest('app-wiki-vote')!;
            expect(vote.previousElementSibling?.classList.contains('meta')).toBe(true);
            expect(vote.nextElementSibling?.classList.contains('note-body')).toBe(true);
            expect(thumb(host, 0).getAttribute('aria-label')).toBe(upName(2));
            expect(thumb(host, 1).getAttribute('aria-label')).toBe(downName(1));
            expect(thumb(host, 0).getAttribute('aria-pressed')).toBe('false');
        });

        it('casts a vote, draws the server’s tally and keeps it for the next visit', async () => {
            const votes = votesStub({
                signedIn,
                cast: vi.fn(
                    async (): Promise<WikiVoteWrite> => ({
                        ok: true,
                        tally: { up: 6, down: 0, mine: 'up' },
                    }),
                ),
            });
            const recordVotes = vi.fn();
            const { fixture, host } = await render(
                vi.fn(async () => page([note({ votes: { up: 2, down: 0, mine: null } })])),
                votes,
                recordVotes,
            );

            thumb(host, 0).click();
            await settle(fixture);

            expect(votes.cast).toHaveBeenCalledWith({ kind: 'patch_note', tag: TAG }, 'up');
            // The server's 6, not the 3 a client would have guessed.
            expect(thumb(host, 0).getAttribute('aria-label')).toBe(upName(6));
            expect(thumb(host, 0).getAttribute('aria-pressed')).toBe('true');
            expect(notice(host)).toBe(enText('story.wiki.votes.castUp'));
            expect(recordVotes).toHaveBeenCalledWith(TAG, { up: 6, down: 0, mine: 'up' });

            // The next read does not bring the vote's line back to be announced again.
            await (fixture.componentInstance as unknown as { reload(): Promise<void> }).reload();
            await settle(fixture);
            expect(notice(host)).toBe('');
        });

        it('switches a vote, then takes it back, on the note it was cast on', async () => {
            const votes = votesStub({
                signedIn,
                cast: vi.fn(
                    async (): Promise<WikiVoteWrite> => ({
                        ok: true,
                        tally: { up: 0, down: 1, mine: 'down' },
                    }),
                ),
                remove: vi.fn(
                    async (): Promise<WikiVoteWrite> => ({
                        ok: true,
                        tally: { up: 0, down: 0, mine: null },
                    }),
                ),
            });
            const older = note({
                tag: '2026.08.05+c0b18fc',
                title: 'August 2026',
                votes: { up: 4, down: 0, mine: null },
            });
            const { fixture, host } = await render(
                vi.fn(async () => page([note({ votes: { up: 1, down: 0, mine: 'up' } }), older])),
                votes,
            );
            expect(thumb(host, 0).getAttribute('aria-pressed')).toBe('true');

            thumb(host, 1).click();
            await settle(fixture);
            expect(votes.cast).toHaveBeenCalledWith({ kind: 'patch_note', tag: TAG }, 'down');
            expect(thumb(host, 0).getAttribute('aria-pressed')).toBe('false');
            expect(thumb(host, 1).getAttribute('aria-pressed')).toBe('true');
            expect(thumb(host, 1).getAttribute('aria-label')).toBe(downName(1));
            expect(notice(host)).toBe(enText('story.wiki.votes.castDown'));
            // The other note's tally is its own.
            expect(thumb(host, 0, 'August 2026').getAttribute('aria-label')).toBe(upName(4));

            thumb(host, 1).click();
            await settle(fixture);
            expect(votes.remove).toHaveBeenCalledWith({ kind: 'patch_note', tag: TAG });
            expect(thumb(host, 1).getAttribute('aria-pressed')).toBe('false');
            expect(thumb(host, 1).getAttribute('aria-label')).toBe(downName(0));
            expect(notice(host)).toBe(enText('story.wiki.votes.removed'));
        });

        it('leaves the counts as they were when the vote is refused, and says why', async () => {
            const votes = votesStub({
                signedIn,
                cast: vi.fn(
                    async (): Promise<WikiVoteWrite> => ({
                        ok: false,
                        reason: 'vote_target_not_found',
                    }),
                ),
            });
            const recordVotes = vi.fn();
            const { fixture, host } = await render(
                vi.fn(async () => page([note({ votes: { up: 2, down: 1, mine: 'down' } })])),
                votes,
                recordVotes,
            );

            thumb(host, 0).click();
            await settle(fixture);

            expect(thumb(host, 0).getAttribute('aria-label')).toBe(upName(2));
            expect(thumb(host, 0).getAttribute('aria-pressed')).toBe('false');
            expect(thumb(host, 1).getAttribute('aria-pressed')).toBe('true');
            expect(notice(host)).toBe(enText('story.wiki.votes.error.gone'));
            expect(recordVotes).not.toHaveBeenCalled();
        });

        it('shows a guest the counts as text, with nothing to press', async () => {
            const { host } = await render(
                vi.fn(async () => page([note({ votes: { up: 4, down: 2, mine: null } })])),
            );
            const votes = group(host)!;
            expect(votes.querySelectorAll('button')).toHaveLength(0);
            expect(votes.textContent).toContain(upName(4));
            expect(votes.textContent).toContain(downName(2));
        });

        it('draws no votes at all when the server sent no tally', async () => {
            const { host } = await render(
                vi.fn(async () => page([note()])),
                votesStub({ signedIn }),
            );
            expect(host.querySelector('app-wiki-vote')).toBeNull();
            expect(group(host)).toBeNull();
        });

        it('reads the notes again for the new viewer when the player signs in on the page', async () => {
            const session = signal(false);
            const listNotes = vi
                .fn<PatchNotesService['listNotes']>()
                .mockResolvedValueOnce(page([note({ votes: { up: 1, down: 0, mine: null } })]))
                .mockResolvedValueOnce(page([note({ votes: { up: 1, down: 0, mine: 'up' } })]));
            const { fixture, host } = await render(
                listNotes,
                votesStub({ signedIn: () => session() }),
            );
            expect(group(host)!.querySelectorAll('button')).toHaveLength(0);

            session.set(true);
            await settle(fixture);

            expect(listNotes).toHaveBeenCalledTimes(2);
            expect(thumb(host, 0).getAttribute('aria-pressed')).toBe('true');
        });
    });
});
