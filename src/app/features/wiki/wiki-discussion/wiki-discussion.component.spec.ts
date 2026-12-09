import { afterEach, describe, expect, it } from 'vitest';
import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { WikiDiscussionComponent } from './wiki-discussion.component';
import {
    COMMUNITY_LINKS,
    COMMUNITY_LINKS_CONFIG,
    DISCORD_FEEDBACK_FORUM_URL,
} from '../../../shared/config/community-links.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { enText } from '../../../../testing/en-pack';
import { settle } from '../../../../testing/fakes/settle';
import { enTranslation } from '../../../../testing/fakes/translation';

/**
 * The foot of the wiki: Discuss on Discord, then Patch notes (owner,
 * 2026-12-09: the page's own comment section was retired for the Discord
 * #feedback forum). Rendered against the REAL en.json, so a dropped
 * `story.wiki.discord.*` key fails here. The patch notes' own behavior is
 * `wiki-patch-notes.component.spec.ts`'s; here they only have to be there.
 */

const NOTE = {
    tag: '2026.09.04+37431dc',
    title: 'Calmer dialog openings',
    body: '',
    publishedAt: '2026-09-04T12:00:00.000Z',
    isPrerelease: false,
};

function path(request: HttpRequest<unknown>): string {
    return new URL(request.url, 'http://x').pathname;
}

async function render({ online = true, links = COMMUNITY_LINKS_CONFIG } = {}) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [WikiDiscussionComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: ONLINE_FEATURES, useValue: online },
            { provide: COMMUNITY_LINKS, useValue: links },
        ],
    });
    const http = TestBed.inject(HttpTestingController);
    const paths: string[] = [];
    const fixture = TestBed.createComponent(WikiDiscussionComponent);
    fixture.detectChanges();
    for (let pass = 0; pass < 2; pass++) {
        for (const request of http.match(() => true)) {
            paths.push(path(request.request));
            request.flush({ items: [NOTE], nextCursor: null, hasMore: false });
        }
        await settle(fixture);
    }
    return { fixture, host: fixture.nativeElement as HTMLElement, paths };
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('WikiDiscussionComponent', () => {
    afterEach(() => {
        TestBed.inject(HttpTestingController).verify();
    });

    it('is two sections, Discuss on Discord then Patch notes, each headed by its fragment target', async () => {
        const { fixture, host } = await render();
        const headings = [...host.querySelectorAll('section > h2')];
        expect(headings.map(h => h.id)).toEqual(['comments', 'patch-notes']);
        expect(headings.map(text)).toEqual([enText('story.wiki.discord.title'), enText('story.wiki.patchNotes.title')]);
        for (const heading of headings) {
            // Focusable for the fragment's reading order, with no ring of its own.
            expect(heading.getAttribute('tabindex')).toBe('-1');
            expect(heading.hasAttribute('data-lib-focus-target')).toBe(true);
            expect(heading.closest('section')?.getAttribute('aria-labelledby')).toBe(heading.id);
        }
        fixture.destroy();
    });

    it('sends the reader to the #feedback forum in a new tab, through the lib button, and says so', async () => {
        const { fixture, host } = await render();
        const link = host.querySelector<HTMLAnchorElement>('a.discord-link')!;
        expect(link.getAttribute('href')).toBe(DISCORD_FEEDBACK_FORUM_URL);
        expect(link.target).toBe('_blank');
        expect(link.rel).toBe('noopener');
        expect(link.hasAttribute('libgamebtn')).toBe(true);
        expect(text(link)).toBe(`${enText('story.wiki.discord.link')} ${enText('story.wiki.patchNotes.opensInNewTab')}`);
        expect(text(host.querySelector('.discord p'))).toContain(COMMUNITY_LINKS_CONFIG.discordServerName);
        fixture.destroy();
    });

    it('offers the server invite to a reader who is not on it yet, and no line without an invite', async () => {
        let { fixture, host } = await render();
        const invite = host.querySelector<HTMLAnchorElement>('.join a')!;
        expect(invite.getAttribute('href')).toBe(COMMUNITY_LINKS_CONFIG.discordInvite);
        expect(invite.target).toBe('_blank');
        expect(text(invite)).toContain(COMMUNITY_LINKS_CONFIG.discordServerName);
        fixture.destroy();

        ({ fixture, host } = await render({ links: { ...COMMUNITY_LINKS_CONFIG, discordInvite: '' } }));
        expect(host.querySelector('.join')).toBeNull();
        expect(host.querySelector('a.discord-link')).not.toBeNull();
        fixture.destroy();
    });

    it('has no comment section left: no form, and nothing asked of the comments routes', async () => {
        const { fixture, host, paths } = await render();
        expect(host.querySelector('form, textarea, [role="tab"]')).toBeNull();
        expect(paths.some(p => p.includes('/wiki/comments'))).toBe(false);
        fixture.destroy();
    });

    it('draws the patch notes, read once on mount', async () => {
        const { fixture, host, paths } = await render();
        expect(paths.filter(p => p.endsWith('/pmd/patch-notes'))).toHaveLength(1);
        expect(text(host.querySelector('.patch-notes app-wiki-patch-notes'))).toContain(NOTE.title);
        fixture.destroy();
    });

    it('keeps Discord in the community build, with the notice in place of the patch notes', async () => {
        const { fixture, host, paths } = await render({ online: false });
        expect(paths).toEqual([]);
        expect(host.querySelector('app-wiki-patch-notes')).toBeNull();
        expect(host.querySelector('.patch-notes app-online-unavailable')).not.toBeNull();
        expect(host.querySelector('a.discord-link')?.getAttribute('href')).toBe(DISCORD_FEEDBACK_FORUM_URL);
        fixture.destroy();
    });
});
