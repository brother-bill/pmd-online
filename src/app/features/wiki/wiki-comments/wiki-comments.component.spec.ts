import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { PatchNote, WikiComment, WikiCommentPage } from '@singularity/pmd-contracts';
import { WikiCommentsComponent } from './wiki-comments.component';
import { WikiCommentsService } from './wiki-comments.service';
import type { WikiCommentWrite } from './wiki-comments.service';
import { PortraitLoaderService } from '../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { PatchNotesService } from '../wiki-patch-notes/patch-notes.service';
import { WikiVotesService } from '../wiki-votes/wiki-votes.service';
import type { WikiVoteTarget, WikiVoteWrite } from '../wiki-votes/wiki-votes.service';
import { enText } from '../../../../testing/en-pack';
import { fakeDialogService } from '../../../../testing/fakes/dialog';
import { settle } from '../../../../testing/fakes/settle';
import { enTranslation } from '../../../../testing/fakes/translation';

/**
 * The wiki's comment section (owner, 2026-09-21).
 *
 * Rendered against the REAL en.json, like the Trade Post's spec, so a renamed
 * or dropped `story.wiki.comments.*` key fails here as well as in
 * `validate:story-keys` — and so every assertion below reads the words a
 * player reads rather than a class name that could drift off them.
 *
 * What is asserted is the contract of the ticket: a signed-out reader gets the
 * list and one way in, a signed-in one gets a composer that pages, threads,
 * and says exactly what happened when a write is refused. Gamepad is
 * deliberately absent — `/wiki` is a web page outside the canvas, and the
 * component header says why.
 */

const transStub = enTranslation();

let nextId = 0;
function comment(overrides: Partial<WikiComment> = {}): WikiComment {
    return {
        id: `id-${++nextId}`,
        topicId: null,
        parentId: null,
        rootId: null,
        authorName: 'Brave Chespin #0042',
        authorAvatar: 'Chespin',
        isMine: false,
        body: 'The Wonder Tile cure list is missing Cringe.',
        deleted: false,
        replyCount: 0,
        createdAt: '2026-09-20T12:00:00.000Z',
        editedAt: null,
        ...overrides,
    };
}

function page(items: WikiComment[], nextCursor: string | null = null): WikiCommentPage {
    return { items, nextCursor, hasMore: nextCursor !== null };
}

const emptyPage = page([]);

function serviceStub(overrides: Record<string, unknown> = {}) {
    return {
        signedIn: false,
        listComments: vi.fn(async () => emptyPage),
        listReplies: vi.fn(async () => emptyPage),
        postComment: vi.fn(
            async (): Promise<WikiCommentWrite> => ({ ok: false, reason: 'failed' }),
        ),
        editComment: vi.fn(
            async (): Promise<WikiCommentWrite> => ({ ok: false, reason: 'failed' }),
        ),
        deleteComment: vi.fn(
            async (): Promise<WikiCommentWrite> => ({ ok: false, reason: 'failed' }),
        ),
        ...overrides,
    };
}

const dialogStub = fakeDialogService();

/**
 * The portrait loader, without the CDN.
 *
 * Every byline asks for one, so the real service would make this spec a
 * network test — and the thing worth asserting is not the art, it is that the
 * species the SERVER named is the species the component asks for.
 */
const portraitStub = {
    getManifest: vi.fn(async (id: string) => ({
        id,
        default_variant: '0000',
        variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } },
    })),
    preloadTraits: vi.fn(async () => undefined),
    buildImageUrl: (id: string, _variant: unknown, trait: string) =>
        `https://cdn.test/portrait/${id}/${trait}.png`,
};

/**
 * The releases the patch filter lists — newest first, as the endpoint pages
 * them. Stubbed at the SERVICE, so the filter's own wiring is what is tested.
 */
const RELEASES: PatchNote[] = [
    {
        tag: '2026.09.23+a1b2c3d',
        title: 'September 23, 2026 — Patch notes on the wiki',
        body: '',
        publishedAt: '2026-09-23T12:00:00.000Z',
        isPrerelease: false,
    },
    {
        tag: '2026.09.04+37431dc',
        title: 'September 4, 2026 — Calmer dialog openings',
        body: '',
        publishedAt: '2026-09-04T12:00:00.000Z',
        isPrerelease: false,
    },
];

const patchNotesStub = { listReleases: vi.fn(async () => RELEASES) };

/** The vote transport: refuses unless a test says otherwise. */
function votesStub(overrides: Record<string, unknown> = {}) {
    return {
        cast: vi.fn(
            async (_target: WikiVoteTarget, _value: 'up' | 'down'): Promise<WikiVoteWrite> => ({
                ok: false,
                reason: 'failed',
            }),
        ),
        remove: vi.fn(
            async (_target: WikiVoteTarget): Promise<WikiVoteWrite> => ({ ok: false, reason: 'failed' }),
        ),
        ...overrides,
    };
}

async function render(
    comments: ReturnType<typeof serviceStub>,
    votes: ReturnType<typeof votesStub> = votesStub(),
) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [WikiCommentsComponent],
        providers: [
            { provide: WikiCommentsService, useValue: comments },
            { provide: TranslationService, useValue: transStub },
            { provide: DialogService, useValue: dialogStub },
            { provide: PortraitLoaderService, useValue: portraitStub },
            { provide: PatchNotesService, useValue: patchNotesStub },
            { provide: WikiVotesService, useValue: votes },
        ],
    });
    const fixture = TestBed.createComponent(WikiCommentsComponent);
    fixture.detectChanges();
    await settle(fixture);
    return fixture;
}

/** A button by the words on it — a renamed key fails loudly, an id never did. */
function button(
    host: HTMLElement,
    key: string,
    params?: Record<string, unknown>,
): HTMLButtonElement {
    const label = transStub.instant(key, params);
    const found = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
        element => element.textContent!.trim() === label,
    );
    if (!found) throw new Error(`no button reading "${label}"`);
    return found;
}

function buttons(host: HTMLElement, key: string): HTMLButtonElement[] {
    const label = enText(key);
    return [...host.querySelectorAll<HTMLButtonElement>('button')].filter(
        element => element.textContent!.trim() === label,
    );
}

function type(box: HTMLTextAreaElement, text: string): void {
    box.value = text;
    box.dispatchEvent(new Event('input'));
}

describe('WikiCommentsComponent', () => {
    /**
     * `openSignIn` reaches the sign-in dialog through `import()` — the wiki is
     * a public page and does not carry the game's dialog stack until someone
     * asks for it. The sign-in test awaits that load's own promise, so it is
     * correct however long the chunk takes; warming it here only keeps a
     * cold load on a busy runner out of that one test's timeout. The
     * component's own destroyed-guard is what stops a late resolve landing in
     * a torn-down TestBed.
     */
    beforeAll(async () => {
        await import('../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component');
    });

    afterEach(() => vi.restoreAllMocks());
    beforeEach(() => dialogStub.open.mockReset());

    describe('signed out', () => {
        it('reads the list and offers the app’s own sign-in, not a second login', async () => {
            const comments = serviceStub({
                listComments: vi.fn(async () => page([comment({ authorName: 'Riolu' })])),
            });
            const fixture = await render(comments);
            const host = fixture.nativeElement as HTMLElement;

            // The list is public: no token, and still a comment on screen.
            expect(host.textContent).toContain('Riolu');
            expect(host.querySelector('textarea')).toBeNull();

            // The click handler drops `openSignIn`'s promise; the spy (which
            // calls through) hands it back, so the test waits on the chunk
            // load itself rather than on a count of timer turns.
            const opening = vi.spyOn(
                fixture.componentInstance as unknown as { openSignIn(): Promise<void> },
                'openSignIn',
            );
            const signIn = button(host, 'story.wiki.comments.signIn');
            signIn.click();
            expect(opening).toHaveBeenCalledOnce();
            await opening.mock.results[0].value;
            expect(dialogStub.open).toHaveBeenCalledTimes(1);
            // The game's dialog pane zooms with the canvas; this page has no
            // canvas, so it must be opened unscaled.
            expect(dialogStub.open.mock.calls[0][2]).toEqual({ scaled: false });
        });

        it('says the list is empty rather than showing nothing at all', async () => {
            const fixture = await render(serviceStub());
            expect((fixture.nativeElement as HTMLElement).textContent).toContain(
                enText('story.wiki.comments.empty'),
            );
        });

        it('re-reads the list when the reader signs in, so their own rows gain controls', async () => {
            const session = signal(false);
            // `isMine` is computed per viewer, so the same row answers
            // differently once there is a token on the read.
            const listComments = vi.fn(async () =>
                page([comment({ id: 'mine', authorName: 'You', isMine: session() })]),
            );
            const comments = serviceStub({ listComments });
            Object.defineProperty(comments, 'signedIn', { get: () => session() });

            const fixture = await render(comments);
            const host = fixture.nativeElement as HTMLElement;
            expect(buttons(host, 'story.wiki.comments.edit')).toHaveLength(0);

            session.set(true);
            await settle(fixture);

            expect(listComments).toHaveBeenCalledTimes(2);
            expect(buttons(host, 'story.wiki.comments.edit')).toHaveLength(1);
        });

        it('offers a retry when the comments could not be read', async () => {
            const listComments = vi.fn(async () => null);
            const fixture = await render(serviceStub({ listComments }));
            const host = fixture.nativeElement as HTMLElement;
            expect(host.textContent).toContain(enText('story.wiki.comments.unreachable'));
            button(host, 'story.wiki.comments.retry').click();
            await settle(fixture);
            expect(listComments).toHaveBeenCalledTimes(2);
        });
    });

    /**
     * The byline (owner, 2026-09-22). What the server sends is a pseudonym and
     * a species, never an account name — these assert the component renders
     * the pair it is given rather than inventing either half.
     */
    describe('the byline', () => {
        it('shows the pseudonym the server sent, with its portrait beside it', async () => {
            const host = (
                await render(
                    serviceStub({
                        listComments: vi.fn(async () =>
                            page([
                                comment({
                                    authorName: 'Brave Charizard #4821',
                                    authorAvatar: 'Charizard',
                                }),
                            ]),
                        ),
                    }),
                )
            ).nativeElement as HTMLElement;

            expect(host.querySelector('.author')!.textContent!.trim()).toBe(
                'Brave Charizard #4821',
            );
            const portrait = host.querySelector<HTMLImageElement>('img.author-portrait')!;
            // Charizard is dex 6 → sprite id 0006; the component resolves the
            // species the SERVER named, not one it guessed from the name.
            expect(portrait.src).toContain('0006');
            // Decorative: the species is already in the name next to it.
            expect(portrait.alt).toBe('');
        });

        it('asks for one portrait per species, however many comments share it', async () => {
            portraitStub.getManifest.mockClear();
            await render(
                serviceStub({
                    listComments: vi.fn(async () =>
                        page([
                            comment({
                                authorName: 'Brave Charizard #1',
                                authorAvatar: 'Charizard',
                            }),
                            comment({
                                authorName: 'Merry Charizard #2',
                                authorAvatar: 'Charizard',
                            }),
                            comment({ authorName: 'Jolly Riolu #3', authorAvatar: 'Riolu' }),
                        ]),
                    ),
                }),
            );

            expect(portraitStub.getManifest).toHaveBeenCalledTimes(2);
        });
    });

    describe('the list', () => {
        it('is a list of articles, each labelled by its author, newest first', async () => {
            const comments = serviceStub({
                listComments: vi.fn(async () =>
                    page([comment({ authorName: 'Riolu' }), comment({ authorName: 'Munchlax' })]),
                ),
            });
            const host = (await render(comments)).nativeElement as HTMLElement;

            const list = host.querySelector('ol.comment-list')!;
            expect(list.children).toHaveLength(2);
            const articles = [...host.querySelectorAll('article.comment')];
            expect(articles).toHaveLength(2);
            for (const article of articles) {
                const label = article.getAttribute('aria-labelledby')!;
                expect(article.ownerDocument.getElementById(label)).not.toBeNull();
            }
            // The order the server sent is the order on screen.
            expect([...host.querySelectorAll('.author')].map(a => a.textContent)).toEqual([
                'Riolu',
                'Munchlax',
            ]);
            // A machine-readable stamp beside the human one.
            expect(host.querySelector('time')!.getAttribute('datetime')).toBe(
                '2026-09-20T12:00:00.000Z',
            );
        });

        it('pages with the keyset cursor and appends rather than replacing', async () => {
            const first = page([comment({ authorName: 'Riolu' })], 'cursor-2');
            const second = page([comment({ authorName: 'Munchlax' })]);
            const listComments = vi.fn(async (cursor?: string | null) => (cursor ? second : first));
            const fixture = await render(serviceStub({ listComments }));
            const host = fixture.nativeElement as HTMLElement;

            button(host, 'story.wiki.comments.loadMore').click();
            await settle(fixture);

            expect(listComments).toHaveBeenLastCalledWith('cursor-2', null);
            expect([...host.querySelectorAll('.author')].map(a => a.textContent)).toEqual([
                'Riolu',
                'Munchlax',
            ]);
            expect(buttons(host, 'story.wiki.comments.loadMore')).toHaveLength(0);
        });

        /**
         * Owner, 2026-09-24: "probably don't need to show that there were
         * comments in the wiki that were already deleted." The server leaves
         * them out; this is the client holding the same line, so no reading of
         * a stale or older server's page can put one back.
         */
        it('does not render a deleted comment, at the top level or in a thread', async () => {
            const root = comment({ authorName: 'Riolu', replyCount: 1 });
            const gone = comment({
                deleted: true,
                authorName: '',
                authorAvatar: null,
                body: '',
                replyCount: 2,
            });
            const goneReply = comment({
                deleted: true,
                authorName: '',
                authorAvatar: null,
                body: '',
                rootId: root.id,
                parentId: root.id,
            });
            const answer = comment({
                authorName: 'Munchlax',
                rootId: root.id,
                parentId: goneReply.id,
                body: 'It was on B3.',
            });
            const fixture = await render(
                serviceStub({
                    listComments: vi.fn(async () => page([gone, root])),
                    listReplies: vi.fn(async () => page([goneReply, answer])),
                }),
            );
            const host = fixture.nativeElement as HTMLElement;

            expect(host.querySelectorAll('.comment-list > li')).toHaveLength(1);
            expect(host.querySelector(`#wc-author-${gone.id}`)).toBeNull();

            button(host, 'story.wiki.comments.showReplies', { count: 1 }).click();
            await settle(fixture);

            const thread = host.querySelector(`#wc-thread-${root.id}`)!;
            expect(thread.querySelectorAll('li')).toHaveLength(1);
            // The answer to the deleted reply reads as an answer to the
            // thread: no "in reply to" pointing at nobody.
            expect(thread.textContent).toContain('It was on B3.');
            expect(thread.querySelector('.in-reply-to')).toBeNull();
            // Nothing on the page says a comment was ever there.
            expect(host.querySelectorAll('article.comment')).toHaveLength(2);
            for (const article of host.querySelectorAll('article.comment')) {
                expect(article.querySelector('.author')!.textContent!.trim()).not.toBe('');
                expect(article.querySelector('.body')!.textContent!.trim()).not.toBe('');
            }
        });

        it('opens a deleted opener’s thread by the thread’s id, under the reply that leads it', async () => {
            // What the server sends for a thread whose opener was deleted: its
            // oldest live reply, in the opener's place.
            const standIn = comment({
                id: 'stand-in',
                authorName: 'Munchlax',
                rootId: 'gone-root',
                parentId: 'gone-root',
                replyCount: 1,
            });
            const next = comment({
                authorName: 'Bidoof',
                rootId: 'gone-root',
                parentId: standIn.id,
            });
            const listReplies = vi.fn(async () => page([next]));
            const fixture = await render(
                serviceStub({ listReplies, listComments: vi.fn(async () => page([standIn])) }),
            );
            const host = fixture.nativeElement as HTMLElement;

            const toggle = button(host, 'story.wiki.comments.showReplies', { count: 1 });
            expect(toggle.getAttribute('aria-controls')).toBe('wc-thread-gone-root');
            toggle.click();
            await settle(fixture);

            expect(listReplies).toHaveBeenCalledWith('gone-root', null);
            const thread = host.querySelector('#wc-thread-gone-root')!;
            expect(thread.textContent).toContain('Bidoof');
            // It answers the row leading the thread, so it names nobody.
            expect(thread.querySelector('.in-reply-to')).toBeNull();
        });
    });

    describe('composing', () => {
        it('counts characters, refuses an over-long body, and posts the rest', async () => {
            const posted = comment({ authorName: 'You', isMine: true, body: 'Noted!' });
            const postComment = vi.fn(
                async (): Promise<WikiCommentWrite> => ({
                    ok: true,
                    comment: posted,
                }),
            );
            const fixture = await render(serviceStub({ signedIn: true, postComment }));
            const host = fixture.nativeElement as HTMLElement;

            const box = host.querySelector<HTMLTextAreaElement>('#wiki-comment-body')!;
            // Labelled by wrapping, so the control has a name without an id
            // contract between two elements.
            expect(box.closest('label')!.textContent).toContain(
                enText('story.wiki.comments.compose.label'),
            );
            expect(box.getAttribute('aria-describedby')).toBe('wiki-comment-counter');

            const post = button(host, 'story.wiki.comments.compose.post');
            expect(post.disabled).toBe(true); // nothing typed yet

            type(box, 'x'.repeat(2001));
            fixture.detectChanges();
            expect(host.querySelector('#wiki-comment-counter')!.textContent).toContain(
                transStub.instant('story.wiki.comments.compose.counter', {
                    count: 2001,
                    max: 2000,
                }),
            );
            expect(host.textContent).toContain(
                transStub.instant('story.wiki.comments.compose.tooLong', { over: 1 }),
            );
            expect(button(host, 'story.wiki.comments.compose.post').disabled).toBe(true);
            expect(postComment).not.toHaveBeenCalled();

            type(box, 'Noted!');
            fixture.detectChanges();
            button(host, 'story.wiki.comments.compose.post').click();
            await settle(fixture);

            expect(postComment).toHaveBeenCalledWith('Noted!');
            // Prepended, not refetched: a keyset page one would show it twice.
            expect(host.querySelector('.author')!.textContent).toBe('You');
            expect(host.querySelector<HTMLTextAreaElement>('#wiki-comment-body')!.value).toBe('');
            const live = host.querySelector('[role="status"]')!;
            expect(live.textContent).toContain(enText('story.wiki.comments.posted'));
        });

        it('shows Edit and Delete on my comments only, and delete asks first', async () => {
            const mine = comment({ isMine: true, authorName: 'You' });
            const theirs = comment({ authorName: 'Riolu' });
            const tombstone = comment({ ...mine, deleted: true, body: '', authorName: '' });
            const deleteComment = vi.fn(
                async (): Promise<WikiCommentWrite> => ({
                    ok: true,
                    comment: { ...tombstone, id: mine.id },
                }),
            );
            const fixture = await render(
                serviceStub({
                    signedIn: true,
                    deleteComment,
                    listComments: vi.fn(async () => page([mine, theirs])),
                }),
            );
            const host = fixture.nativeElement as HTMLElement;

            expect(buttons(host, 'story.wiki.comments.edit')).toHaveLength(1);
            expect(buttons(host, 'story.wiki.comments.delete')).toHaveLength(1);

            button(host, 'story.wiki.comments.delete').click();
            fixture.detectChanges();
            expect(host.textContent).toContain(enText('story.wiki.comments.deleteConfirm'));
            expect(deleteComment).not.toHaveBeenCalled();

            button(host, 'story.wiki.comments.deleteYes').click();
            await settle(fixture);
            expect(deleteComment).toHaveBeenCalledWith(mine.id);
            // Gone, not a tombstone: only Riolu's comment is left.
            expect([...host.querySelectorAll('.author')].map(a => a.textContent)).toEqual([
                'Riolu',
            ]);
            expect(host.querySelectorAll('article.comment')).toHaveLength(1);
            expect(host.querySelector('[role="status"]')!.textContent).toContain(
                enText('story.wiki.comments.removed'),
            );
            // The pressed control went with the comment; focus did not drop
            // to <body>.
            expect(document.activeElement).toBe(host.querySelector('#wiki-comment-body'));
        });

        it('hands a deleted opener’s thread to its oldest reply, as the server will', async () => {
            const mine = comment({ isMine: true, authorName: 'You', replyCount: 2 });
            const first = comment({ authorName: 'Munchlax', rootId: mine.id, parentId: mine.id });
            const second = comment({ authorName: 'Bidoof', rootId: mine.id, parentId: first.id });
            const listReplies = vi.fn(async () => page([first, second]));
            const deleteComment = vi.fn(
                async (): Promise<WikiCommentWrite> => ({
                    ok: true,
                    comment: { ...mine, deleted: true, body: '', authorName: '', isMine: false },
                }),
            );
            const fixture = await render(
                serviceStub({
                    signedIn: true,
                    deleteComment,
                    listReplies,
                    listComments: vi.fn(async () => page([mine])),
                }),
            );
            const host = fixture.nativeElement as HTMLElement;

            button(host, 'story.wiki.comments.delete').click();
            fixture.detectChanges();
            button(host, 'story.wiki.comments.deleteYes').click();
            await settle(fixture);

            // The thread was closed, so it was read BEFORE the delete — after
            // it, the server would have left its new opener off the list.
            expect(listReplies).toHaveBeenCalledBefore(deleteComment);
            const list = host.querySelector('.comment-list')!;
            expect(list.querySelector('.author')!.textContent).toBe('Munchlax');
            expect(list.textContent).not.toContain('You');
            const toggle = button(host, 'story.wiki.comments.showReplies', { count: 1 });
            expect(document.activeElement).toBe(toggle);
            toggle.click();
            await settle(fixture);
            const thread = host.querySelector(`#wc-thread-${mine.id}`)!;
            expect([...thread.querySelectorAll('.author')].map(a => a.textContent)).toEqual([
                'Bidoof',
            ]);
        });

        it('takes a deleted reply off its thread and out of the count', async () => {
            const root = comment({ authorName: 'Riolu', replyCount: 2 });
            const mine = comment({
                isMine: true,
                authorName: 'You',
                rootId: root.id,
                parentId: root.id,
            });
            const theirs = comment({ authorName: 'Bidoof', rootId: root.id, parentId: mine.id });
            const deleteComment = vi.fn(
                async (): Promise<WikiCommentWrite> => ({
                    ok: true,
                    comment: { ...mine, deleted: true, body: '', authorName: '', isMine: false },
                }),
            );
            const fixture = await render(
                serviceStub({
                    signedIn: true,
                    deleteComment,
                    listComments: vi.fn(async () => page([root])),
                    listReplies: vi.fn(async () => page([mine, theirs])),
                }),
            );
            const host = fixture.nativeElement as HTMLElement;
            button(host, 'story.wiki.comments.showReplies', { count: 2 }).click();
            await settle(fixture);

            button(host, 'story.wiki.comments.delete').click();
            fixture.detectChanges();
            button(host, 'story.wiki.comments.deleteYes').click();
            await settle(fixture);

            const thread = host.querySelector(`#wc-thread-${root.id}`)!;
            expect([...thread.querySelectorAll('.author')].map(a => a.textContent)).toEqual([
                'Bidoof',
            ]);
            // Bidoof answered the deleted reply; now it answers the thread.
            expect(thread.querySelector('.in-reply-to')).toBeNull();
            const toggle = button(host, 'story.wiki.comments.hideReplies', { count: 1 });
            expect(document.activeElement).toBe(toggle);
        });

        it('edits my own comment in place', async () => {
            const mine = comment({ isMine: true, authorName: 'You', body: 'Frist' });
            const editComment = vi.fn(
                async (): Promise<WikiCommentWrite> => ({
                    ok: true,
                    comment: { ...mine, body: 'First', editedAt: '2026-09-20T12:30:00.000Z' },
                }),
            );
            const fixture = await render(
                serviceStub({
                    signedIn: true,
                    editComment,
                    listComments: vi.fn(async () => page([mine])),
                }),
            );
            const host = fixture.nativeElement as HTMLElement;

            button(host, 'story.wiki.comments.edit').click();
            fixture.detectChanges();
            const box = host.querySelector<HTMLTextAreaElement>(`#wc-edit-box-${mine.id}`)!;
            expect(box.value).toBe('Frist');
            type(box, 'First');
            fixture.detectChanges();
            button(host, 'story.wiki.comments.save').click();
            await settle(fixture);

            expect(editComment).toHaveBeenCalledWith(mine.id, 'First');
            expect(host.querySelector('.body')!.textContent).toContain('First');
            expect(host.textContent).toContain(enText('story.wiki.comments.editedFlag'));
        });
    });

    describe('replies', () => {
        it('expands a thread oldest-first under its root, with its own paging', async () => {
            const root = comment({ authorName: 'Riolu', replyCount: 3 });
            const early = comment({
                authorName: 'Munchlax',
                rootId: root.id,
                parentId: root.id,
                createdAt: '2026-09-20T13:00:00.000Z',
            });
            const later = comment({
                authorName: 'Bidoof',
                rootId: root.id,
                parentId: early.id,
                createdAt: '2026-09-20T14:00:00.000Z',
            });
            const listReplies = vi.fn(async (_rootId: string, cursor?: string | null) =>
                cursor ? page([later]) : page([early], 'cursor-2'),
            );
            const fixture = await render(
                serviceStub({
                    listReplies,
                    listComments: vi.fn(async () => page([root])),
                }),
            );
            const host = fixture.nativeElement as HTMLElement;

            const toggle = button(host, 'story.wiki.comments.showReplies', { count: 3 });
            expect(toggle.getAttribute('aria-expanded')).toBe('false');
            expect(toggle.getAttribute('aria-controls')).toBe(`wc-thread-${root.id}`);
            toggle.click();
            await settle(fixture);

            const thread = host.querySelector(`#wc-thread-${root.id}`)!;
            expect(thread.tagName).toBe('OL');
            expect(thread.textContent).toContain('Munchlax');
            expect(
                button(host, 'story.wiki.comments.hideReplies', { count: 3 }).getAttribute(
                    'aria-expanded',
                ),
            ).toBe('true');

            button(host, 'story.wiki.comments.moreReplies').click();
            await settle(fixture);
            expect(listReplies).toHaveBeenLastCalledWith(root.id, 'cursor-2');
            // Appended in the order a conversation reads, and a reply that
            // answers another reply says whom, since the thread is flat.
            expect([...thread.querySelectorAll('.author')].map(a => a.textContent)).toEqual([
                'Munchlax',
                'Bidoof',
            ]);
            expect(thread.textContent).toContain(
                transStub.instant('story.wiki.comments.inReplyTo', { name: 'Munchlax' }),
            );
        });

        it('answers my own comment, and the thread it lands in is the root’s', async () => {
            const root = comment({ isMine: true, authorName: 'You', replyCount: 0 });
            const answer = comment({
                id: 'answer',
                isMine: true,
                authorName: 'You',
                rootId: root.id,
                parentId: root.id,
                body: 'Answering myself.',
            });
            const postComment = vi.fn(
                async (): Promise<WikiCommentWrite> => ({
                    ok: true,
                    comment: answer,
                }),
            );
            const fixture = await render(
                serviceStub({
                    signedIn: true,
                    postComment,
                    listComments: vi.fn(async () => page([root])),
                    listReplies: vi.fn(async () => page([answer])),
                }),
            );
            const host = fixture.nativeElement as HTMLElement;

            const reply = host.querySelector<HTMLButtonElement>(`#wc-reply-${root.id}`)!;
            expect(reply.getAttribute('aria-expanded')).toBe('false');
            reply.click();
            fixture.detectChanges();
            expect(reply.getAttribute('aria-expanded')).toBe('true');

            type(
                host.querySelector<HTMLTextAreaElement>(`#wc-reply-box-${root.id}`)!,
                'Answering myself.',
            );
            fixture.detectChanges();
            button(host, 'story.wiki.comments.replyPost').click();
            await settle(fixture);

            expect(postComment).toHaveBeenCalledWith('Answering myself.', root.id);
            expect(host.querySelector(`#wc-thread-${root.id}`)!.textContent).toContain(
                'Answering myself.',
            );
            // The root's count is the whole thread's, so it moved with it.
            expect(host.textContent).toContain(
                transStub.instant('story.wiki.comments.hideReplies', { count: 1 }),
            );
            expect(host.querySelector('[role="status"]')!.textContent).toContain(
                enText('story.wiki.comments.replyPosted'),
            );
        });
    });

    describe('comments by patch', () => {
        function patchSelect(host: HTMLElement): HTMLSelectElement {
            const select = host.querySelector<HTMLSelectElement>('select')!;
            const label = host.querySelector(`label[for="${select.id}"]`)!;
            expect(label.textContent!.trim()).toBe(enText('story.wiki.comments.filter.label'));
            return select;
        }

        function choose(select: HTMLSelectElement, value: string): void {
            select.value = value;
            select.dispatchEvent(new Event('change'));
        }

        it('lists "All" and every release in a labelled select', async () => {
            const host = (await render(serviceStub())).nativeElement as HTMLElement;
            const options = [...patchSelect(host).options];
            expect(options.map(o => o.value)).toEqual(['', ...RELEASES.map(r => r.tag)]);
            expect(options[0].textContent!.trim()).toBe(enText('story.wiki.comments.filter.all'));
            expect(options[0].selected).toBe(true);
            expect(options[2].textContent).toContain('Calmer dialog openings');
            expect(options[2].textContent).toContain('2026.09.04+37431dc');
        });

        it('reloads the thread with ?patch=<tag> when one is chosen, and pages within it', async () => {
            const listComments = vi.fn(
                async (cursor?: string | null, patch?: string | null): Promise<WikiCommentPage> =>
                    patch
                        ? page([comment({ authorName: 'From that patch' })], cursor ? null : 'p-2')
                        : page([comment({ authorName: 'Anyone' })]),
            );
            const fixture = await render(serviceStub({ listComments }));
            const host = fixture.nativeElement as HTMLElement;
            expect(listComments).toHaveBeenLastCalledWith(null, null);

            choose(patchSelect(host), '2026.09.04+37431dc');
            await settle(fixture);

            expect(listComments).toHaveBeenLastCalledWith(null, '2026.09.04+37431dc');
            expect([...host.querySelectorAll('.author')].map(a => a.textContent)).toEqual([
                'From that patch',
            ]);

            button(host, 'story.wiki.comments.loadMore').click();
            await settle(fixture);
            expect(listComments).toHaveBeenLastCalledWith('p-2', '2026.09.04+37431dc');

            choose(patchSelect(host), '');
            await settle(fixture);
            expect(listComments).toHaveBeenLastCalledWith(null, null);
            expect([...host.querySelectorAll('.author')].map(a => a.textContent)).toEqual([
                'Anyone',
            ]);
        });

        it('lets only the last choice land when an earlier read answers late', async () => {
            let answerFirst!: (value: WikiCommentPage) => void;
            const listComments = vi.fn(
                (_cursor?: string | null, patch?: string | null): Promise<WikiCommentPage> =>
                    patch === '2026.09.23+a1b2c3d'
                        ? new Promise(done => (answerFirst = done))
                        : Promise.resolve(
                              page([comment({ authorName: patch ? 'Older patch' : 'All' })]),
                          ),
            );
            const fixture = await render(serviceStub({ listComments }));
            const host = fixture.nativeElement as HTMLElement;

            choose(patchSelect(host), '2026.09.23+a1b2c3d');
            choose(patchSelect(host), '2026.09.04+37431dc');
            await settle(fixture);
            answerFirst(page([comment({ authorName: 'Stale' })]));
            await settle(fixture);

            expect([...host.querySelectorAll('.author')].map(a => a.textContent)).toEqual([
                'Older patch',
            ]);
        });

        it('keeps the old rows on screen, busy, until the new patch’s page lands', async () => {
            let answerPatch!: (value: WikiCommentPage) => void;
            const listComments = vi.fn(
                (_cursor?: string | null, patch?: string | null): Promise<WikiCommentPage> =>
                    patch
                        ? new Promise(done => (answerPatch = done))
                        : Promise.resolve(page([comment({ authorName: 'Anyone' })], 'all-2')),
            );
            const fixture = await render(serviceStub({ listComments }));
            const host = fixture.nativeElement as HTMLElement;
            const authors = () => [...host.querySelectorAll('.author')].map(a => a.textContent);
            const list = () => host.querySelector('.comment-list');
            expect(list()!.hasAttribute('aria-busy')).toBe(false);

            choose(patchSelect(host), '2026.09.04+37431dc');
            await settle(fixture);

            // The read is out: the old list stays, marked busy, and no "Loading…" replaces it.
            expect(authors()).toEqual(['Anyone']);
            expect(list()!.getAttribute('aria-busy')).toBe('true');
            expect(host.textContent).not.toContain(enText('story.wiki.comments.loading'));
            // Its Load more cannot page the old list under the new patch's name.
            expect(button(host, 'story.wiki.comments.loadMore').disabled).toBe(true);

            answerPatch(page([comment({ authorName: 'From that patch' })]));
            await settle(fixture);
            expect(authors()).toEqual(['From that patch']);
            expect(list()!.hasAttribute('aria-busy')).toBe(false);
        });

        it('drops the old rows for the retry line when the new patch’s read fails', async () => {
            const listComments = vi.fn(
                async (_cursor?: string | null, patch?: string | null): Promise<WikiCommentPage | null> =>
                    patch ? null : page([comment({ authorName: 'Anyone' })]),
            );
            const fixture = await render(serviceStub({ listComments }));
            const host = fixture.nativeElement as HTMLElement;

            choose(patchSelect(host), '2026.09.04+37431dc');
            await settle(fixture);

            expect(host.querySelectorAll('.author')).toHaveLength(0);
            expect(host.textContent).toContain(enText('story.wiki.comments.unreachable'));
            expect(button(host, 'story.wiki.comments.retry')).toBeTruthy();
        });

        it('says the patch had no comments rather than that the wiki has none', async () => {
            const fixture = await render(serviceStub());
            const host = fixture.nativeElement as HTMLElement;
            choose(patchSelect(host), '2026.09.04+37431dc');
            await settle(fixture);
            expect(host.textContent).toContain(enText('story.wiki.comments.emptyPatch'));
        });

        it('wears the author’s game version as a chip on a root, and names it for a screen reader', async () => {
            const withVersion = comment({
                authorName: 'Versioned',
                gameVersion: '2026.09.23+a1b2c3d',
            });
            const without = comment({ authorName: 'Older comment' });
            const reply = comment({
                authorName: 'Replier',
                parentId: withVersion.id,
                rootId: withVersion.id,
                gameVersion: '2026.09.23+a1b2c3d',
            });
            const fixture = await render(
                serviceStub({
                    listComments: vi.fn(async () =>
                        page([{ ...withVersion, replyCount: 1 }, without]),
                    ),
                    listReplies: vi.fn(async () => page([reply])),
                }),
            );
            const host = fixture.nativeElement as HTMLElement;
            button(host, 'story.wiki.comments.showReplies', { count: 1 }).click();
            await settle(fixture);

            const chips = host.querySelectorAll('.version-chip');
            expect(chips).toHaveLength(1);
            expect(chips[0].closest('article')!.querySelector('.author')!.textContent).toBe(
                'Versioned',
            );
            expect(chips[0].textContent).toContain('v2026.09.23+a1b2c3d');
            expect(chips[0].querySelector('.visually-hidden')!.textContent!.trim()).toBe(
                enText('story.wiki.comments.versionLabel'),
            );
        });

        it('does not splice a new comment into an older patch’s list', async () => {
            const posted = comment({ authorName: 'You', isMine: true });
            const postComment = vi.fn(
                async (): Promise<WikiCommentWrite> => ({ ok: true, comment: posted }),
            );
            const fixture = await render(serviceStub({ signedIn: true, postComment }));
            const host = fixture.nativeElement as HTMLElement;

            choose(patchSelect(host), '2026.09.04+37431dc');
            await settle(fixture);
            type(host.querySelector<HTMLTextAreaElement>('#wiki-comment-body')!, 'Hello');
            fixture.detectChanges();
            button(host, 'story.wiki.comments.compose.post').click();
            await settle(fixture);

            expect(host.querySelectorAll('.author')).toHaveLength(0);
            expect(host.querySelector('[role="status"]')!.textContent).toContain(
                enText('story.wiki.comments.postedElsewhere'),
            );
        });
    });

    describe('refusals', () => {
        it('retires the composer when the lifetime cap is reached, and says so once', async () => {
            const postComment = vi.fn(
                async (): Promise<WikiCommentWrite> => ({
                    ok: false,
                    reason: 'comment_cap_reached',
                }),
            );
            const fixture = await render(serviceStub({ signedIn: true, postComment }));
            const host = fixture.nativeElement as HTMLElement;

            type(host.querySelector<HTMLTextAreaElement>('#wiki-comment-body')!, 'One more.');
            fixture.detectChanges();
            button(host, 'story.wiki.comments.compose.post').click();
            await settle(fixture);

            const capLine = transStub.instant('story.wiki.comments.error.cap', { max: 100 });
            expect(host.querySelector('[role="status"]')!.textContent).toContain(capLine);
            expect(host.querySelector('.cap')!.textContent).toContain(capLine);
            // Nothing left to type into, here or under any comment.
            expect(host.querySelector('textarea')).toBeNull();
        });

        it('says try again later when the throttle answers, and keeps the draft', async () => {
            const postComment = vi.fn(
                async (): Promise<WikiCommentWrite> => ({
                    ok: false,
                    reason: 'throttled',
                }),
            );
            const fixture = await render(serviceStub({ signedIn: true, postComment }));
            const host = fixture.nativeElement as HTMLElement;

            type(host.querySelector<HTMLTextAreaElement>('#wiki-comment-body')!, 'Again!');
            fixture.detectChanges();
            button(host, 'story.wiki.comments.compose.post').click();
            await settle(fixture);

            expect(host.querySelector('[role="status"]')!.textContent).toContain(
                enText('story.wiki.comments.error.throttled'),
            );
            // The composer survives a throttle — only the cap retires it.
            expect(host.querySelector<HTMLTextAreaElement>('#wiki-comment-body')!.value).toBe(
                'Again!',
            );
        });

        it('names the refusal it was given rather than a generic failure', async () => {
            const postComment = vi.fn(
                async (): Promise<WikiCommentWrite> => ({
                    ok: false,
                    reason: 'comment_html',
                }),
            );
            const fixture = await render(serviceStub({ signedIn: true, postComment }));
            const host = fixture.nativeElement as HTMLElement;
            type(host.querySelector<HTMLTextAreaElement>('#wiki-comment-body')!, '<b>hi</b>');
            fixture.detectChanges();
            button(host, 'story.wiki.comments.compose.post').click();
            await settle(fixture);
            expect(host.querySelector('[role="status"]')!.textContent).toContain(
                enText('story.wiki.comments.error.html'),
            );
        });
    });

    /**
     * Thumbs on a comment (#4263, complaint 3). The server's tally is the
     * only count drawn: a press waits for it, a refusal changes nothing.
     */
    describe('votes', () => {
        function group(host: HTMLElement, name: string): HTMLElement | null {
            const label = transStub.instant('story.wiki.votes.commentGroup', { name });
            return host.querySelector<HTMLElement>(`[role="group"][aria-label="${label}"]`);
        }
        function thumb(host: HTMLElement, name: string, index: 0 | 1): HTMLButtonElement {
            const found = group(host, name)?.querySelectorAll<HTMLButtonElement>('button')[index];
            if (!found) throw new Error(`no thumb ${index} on ${name}'s comment`);
            return found;
        }
        const notice = (host: HTMLElement) => host.querySelector('[role="status"]')!.textContent!.trim();
        const upName = (count: number) => transStub.instant('story.wiki.votes.up', { count });
        const downName = (count: number) => transStub.instant('story.wiki.votes.down', { count });

        it('casts a vote and draws the server’s tally on the row', async () => {
            const root = comment({ authorName: 'Riolu', votes: { up: 2, down: 0, mine: null } });
            const votes = votesStub({
                cast: vi.fn(async (): Promise<WikiVoteWrite> => ({
                    ok: true,
                    tally: { up: 5, down: 0, mine: 'up' },
                })),
            });
            const fixture = await render(
                serviceStub({ signedIn: true, listComments: vi.fn(async () => page([root])) }),
                votes,
            );
            const host = fixture.nativeElement as HTMLElement;
            expect(thumb(host, 'Riolu', 0).getAttribute('aria-label')).toBe(upName(2));
            expect(thumb(host, 'Riolu', 0).getAttribute('aria-pressed')).toBe('false');

            thumb(host, 'Riolu', 0).click();
            await settle(fixture);

            expect(votes.cast).toHaveBeenCalledWith({ kind: 'comment', id: root.id }, 'up');
            // The server's 5, not the 3 a client would have guessed.
            expect(thumb(host, 'Riolu', 0).getAttribute('aria-label')).toBe(upName(5));
            expect(thumb(host, 'Riolu', 0).getAttribute('aria-pressed')).toBe('true');
            expect(notice(host)).toBe(enText('story.wiki.votes.castUp'));
        });

        it('switches and then removes a vote on a reply in an open thread', async () => {
            const root = comment({ authorName: 'Riolu', replyCount: 1, votes: { up: 0, down: 0, mine: null } });
            const reply = comment({
                authorName: 'Munchlax',
                rootId: root.id,
                parentId: root.id,
                votes: { up: 1, down: 0, mine: 'up' },
            });
            const votes = votesStub({
                cast: vi.fn(async (): Promise<WikiVoteWrite> => ({
                    ok: true,
                    tally: { up: 0, down: 1, mine: 'down' },
                })),
                remove: vi.fn(async (): Promise<WikiVoteWrite> => ({
                    ok: true,
                    tally: { up: 0, down: 0, mine: null },
                })),
            });
            const fixture = await render(
                serviceStub({
                    signedIn: true,
                    listComments: vi.fn(async () => page([root])),
                    listReplies: vi.fn(async () => page([reply])),
                }),
                votes,
            );
            const host = fixture.nativeElement as HTMLElement;
            button(host, 'story.wiki.comments.showReplies', { count: 1 }).click();
            await settle(fixture);
            expect(thumb(host, 'Munchlax', 0).getAttribute('aria-pressed')).toBe('true');

            thumb(host, 'Munchlax', 1).click();
            await settle(fixture);
            expect(votes.cast).toHaveBeenCalledWith({ kind: 'comment', id: reply.id }, 'down');
            expect(thumb(host, 'Munchlax', 0).getAttribute('aria-pressed')).toBe('false');
            expect(thumb(host, 'Munchlax', 1).getAttribute('aria-pressed')).toBe('true');
            expect(thumb(host, 'Munchlax', 1).getAttribute('aria-label')).toBe(downName(1));
            expect(notice(host)).toBe(enText('story.wiki.votes.castDown'));
            // The root's own tally is its own.
            expect(thumb(host, 'Riolu', 1).getAttribute('aria-label')).toBe(downName(0));

            thumb(host, 'Munchlax', 1).click();
            await settle(fixture);
            expect(votes.remove).toHaveBeenCalledWith({ kind: 'comment', id: reply.id });
            expect(thumb(host, 'Munchlax', 1).getAttribute('aria-pressed')).toBe('false');
            expect(thumb(host, 'Munchlax', 1).getAttribute('aria-label')).toBe(downName(0));
            expect(notice(host)).toBe(enText('story.wiki.votes.removed'));
        });

        it('leaves the counts as they were when the vote is refused, and says why', async () => {
            const root = comment({ authorName: 'Riolu', votes: { up: 2, down: 1, mine: 'down' } });
            const votes = votesStub({
                cast: vi.fn(async (): Promise<WikiVoteWrite> => ({ ok: false, reason: 'offline' })),
            });
            const fixture = await render(
                serviceStub({ signedIn: true, listComments: vi.fn(async () => page([root])) }),
                votes,
            );
            const host = fixture.nativeElement as HTMLElement;
            thumb(host, 'Riolu', 0).click();
            await settle(fixture);

            expect(votes.cast).toHaveBeenCalledWith({ kind: 'comment', id: root.id }, 'up');
            expect(thumb(host, 'Riolu', 0).getAttribute('aria-label')).toBe(upName(2));
            expect(thumb(host, 'Riolu', 0).getAttribute('aria-pressed')).toBe('false');
            expect(thumb(host, 'Riolu', 1).getAttribute('aria-pressed')).toBe('true');
            expect(notice(host)).toBe(enText('story.wiki.votes.error.offline'));
        });

        it('shows a guest the counts as text, with nothing to press', async () => {
            const root = comment({ authorName: 'Riolu', votes: { up: 4, down: 2, mine: null } });
            const host = (
                await render(serviceStub({ listComments: vi.fn(async () => page([root])) }))
            ).nativeElement as HTMLElement;
            const votes = group(host, 'Riolu')!;
            expect(votes.querySelectorAll('button')).toHaveLength(0);
            expect(votes.textContent).toContain(upName(4));
            expect(votes.textContent).toContain(downName(2));
        });

        it('shows the author their own comment’s counts, with nothing to press', async () => {
            const root = comment({ authorName: 'You', isMine: true, votes: { up: 1, down: 0, mine: null } });
            const host = (
                await render(
                    serviceStub({ signedIn: true, listComments: vi.fn(async () => page([root])) }),
                )
            ).nativeElement as HTMLElement;
            const votes = group(host, 'You')!;
            expect(votes.querySelectorAll('button')).toHaveLength(0);
            expect(votes.textContent).toContain(upName(1));
            // Edit and Delete are still there; only the thumbs are not.
            expect(buttons(host, 'story.wiki.comments.edit')).toHaveLength(1);
        });

        it('draws no votes at all when the server sent no tally', async () => {
            const root = comment({ authorName: 'Riolu' });
            const host = (
                await render(
                    serviceStub({ signedIn: true, listComments: vi.fn(async () => page([root])) }),
                )
            ).nativeElement as HTMLElement;
            expect(host.querySelector('app-wiki-vote')).toBeNull();
            expect(group(host, 'Riolu')).toBeNull();
        });
    });

    describe('the keyboard path', () => {
        it('closes a reply box on Escape and hands focus back to the control that opened it', async () => {
            const root = comment({ authorName: 'Riolu' });
            const fixture = await render(
                serviceStub({ signedIn: true, listComments: vi.fn(async () => page([root])) }),
            );
            const host = fixture.nativeElement as HTMLElement;

            host.querySelector<HTMLButtonElement>(`#wc-reply-${root.id}`)!.click();
            await settle(fixture);
            const box = host.querySelector<HTMLTextAreaElement>(`#wc-reply-box-${root.id}`)!;
            expect(box).not.toBeNull();

            box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await settle(fixture);

            expect(host.querySelector(`#wc-reply-box-${root.id}`)).toBeNull();
            expect(document.activeElement).toBe(host.querySelector(`#wc-reply-${root.id}`));
        });

        it('returns focus to the reply control after a reply is posted', async () => {
            const root = comment({ authorName: 'Riolu' });
            const answer = comment({ rootId: root.id, parentId: root.id, body: 'Thanks!' });
            const fixture = await render(
                serviceStub({
                    signedIn: true,
                    listComments: vi.fn(async () => page([root])),
                    listReplies: vi.fn(async () => page([answer])),
                    postComment: vi.fn(
                        async (): Promise<WikiCommentWrite> => ({
                            ok: true,
                            comment: answer,
                        }),
                    ),
                }),
            );
            const host = fixture.nativeElement as HTMLElement;

            host.querySelector<HTMLButtonElement>(`#wc-reply-${root.id}`)!.click();
            await settle(fixture);
            type(host.querySelector<HTMLTextAreaElement>(`#wc-reply-box-${root.id}`)!, 'Thanks!');
            fixture.detectChanges();
            button(host, 'story.wiki.comments.replyPost').click();
            await settle(fixture);

            expect(document.activeElement).toBe(host.querySelector(`#wc-reply-${root.id}`));
        });

        it('every control is a real button or field — nothing needs a mouse', async () => {
            const root = comment({ isMine: true, authorName: 'You', replyCount: 1 });
            const host = (
                await render(
                    serviceStub({ signedIn: true, listComments: vi.fn(async () => page([root])) }),
                )
            ).nativeElement as HTMLElement;

            for (const element of host.querySelectorAll('[role="button"], [onclick]')) {
                throw new Error(`hand-rolled control: ${element.tagName}`);
            }
            const controls = [...host.querySelectorAll('button, textarea')];
            expect(controls.length).toBeGreaterThan(3);
            for (const control of controls) {
                expect(control.getAttribute('tabindex')).not.toBe('-1');
            }
        });
    });
});
