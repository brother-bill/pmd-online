import { readFileSync } from 'node:fs';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it } from 'vitest';
import {
    COMMUNITY_LINKS,
    COMMUNITY_LINKS_CONFIG,
    type CommunityLinks,
} from '../../../../../shared/config/community-links.config';
import { CommunityLinksService } from '../../../services/community-links/community-links.service';
import { DiscordLinkRowComponent } from './discord-link-row.component';

const COMMUNITY_LINKS_URL = '/api/community-links';

/**
 * Settings → Discord: a real link to Bill's server, in a new tab, or nothing
 * at all. The invite is the build's until api-time's GET /community-links
 * answers (held unanswered here unless a test answers it), then api-time's.
 */

type Pack = Record<string, unknown>;
const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as Pack;

function instant(key: string, params: Record<string, string> = {}): string {
    const row = key.split('.').reduce<unknown>((node, part) => (node as Pack | undefined)?.[part], en);
    if (typeof row !== 'string') return key;
    return row.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => params[name] ?? '');
}

describe('DiscordLinkRowComponent', () => {
    let fixture: ComponentFixture<DiscordLinkRowComponent>;

    afterEach(() => {
        // A test that never answers leaves the one read pending: drop it, and nothing else may be out.
        const http = TestBed.inject(HttpTestingController);
        http.match(COMMUNITY_LINKS_URL);
        http.verify();
    });

    /** api-time's answer to the row's one GET /community-links. */
    function answer(body: object, status = 200): void {
        TestBed.inject(HttpTestingController)
            .expectOne(COMMUNITY_LINKS_URL)
            .flush(body, { status, statusText: status === 200 ? 'OK' : 'Error' });
    }

    /** The answer reaches the row once the reader's one request settles (the same promise every load returns). */
    async function settle(): Promise<void> {
        await TestBed.inject(CommunityLinksService).load();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    function render(links: Partial<CommunityLinks> = {}): HTMLElement {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: TranslationService, useValue: { instant } },
                { provide: COMMUNITY_LINKS, useValue: { ...COMMUNITY_LINKS_CONFIG, ...links } },
            ],
        });
        fixture = TestBed.createComponent(DiscordLinkRowComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it("links the invite in a new tab, named after the server, under a Discord heading", () => {
        const host = render();
        expect(host.querySelector('h2')?.textContent?.trim()).toBe('Discord');
        const link = host.querySelector<HTMLAnchorElement>('[data-testid="settings-discord-link"]');
        expect(link?.tagName).toBe('A');
        expect(link?.getAttribute('href')).toBe(COMMUNITY_LINKS_CONFIG.discordInvite);
        expect(link?.target).toBe('_blank');
        expect(link?.rel.split(' ')).toContain('noopener');
        expect(link?.classList).toContain('lib-game-btn');
        expect(link?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
            `Join ${COMMUNITY_LINKS_CONFIG.discordServerName} on Discord (opens in a new tab)`,
        );
        expect(host.querySelector(`#${link?.getAttribute('aria-describedby')}`)?.textContent).toContain('PMD Online');
    });

    it('renders nothing without an invite', () => {
        const host = render({ discordInvite: '' });
        expect(host.textContent?.trim()).toBe('');
        expect(host.querySelector('a')).toBeNull();
    });

    it('renders nothing for a value that is not a Discord invite', () => {
        const host = render({ discordInvite: 'https://example.com/discord' });
        expect(host.querySelector('a')).toBeNull();
    });

    it('asks api-time for the links once, when the row first renders', () => {
        render();
        const http = TestBed.inject(HttpTestingController);
        expect(http.match(COMMUNITY_LINKS_URL)).toHaveLength(1);
    });

    it("links api-time's invite once it answers", async () => {
        const host = render();
        answer({ minecraftHost: null, discordInvite: 'https://discord.gg/NewCode1' });
        await settle();

        const link = host.querySelector<HTMLAnchorElement>('[data-testid="settings-discord-link"]');
        expect(link?.getAttribute('href')).toBe('https://discord.gg/NewCode1');
        expect(link?.textContent).toContain(COMMUNITY_LINKS_CONFIG.discordServerName);
    });

    it('hides the row when api-time answers a null invite', async () => {
        const host = render();
        expect(host.querySelector('a')).not.toBeNull();

        answer({ minecraftHost: COMMUNITY_LINKS_CONFIG.minecraftHost, discordInvite: null });
        await settle();
        expect(host.querySelector('a')).toBeNull();
        expect(host.textContent?.trim()).toBe('');
    });

    it("keeps the build's invite when api-time answers a malformed body", async () => {
        const host = render();
        answer({ discordInvite: 'https://discord.gg/NewCode1' });
        await settle();

        expect(host.querySelector('a')?.getAttribute('href')).toBe(COMMUNITY_LINKS_CONFIG.discordInvite);
    });
});
