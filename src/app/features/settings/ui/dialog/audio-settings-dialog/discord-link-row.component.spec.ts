import { readFileSync } from 'node:fs';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it } from 'vitest';
import {
    COMMUNITY_LINKS,
    COMMUNITY_LINKS_CONFIG,
    type CommunityLinks,
} from '../../../../../shared/config/community-links.config';
import { DiscordLinkRowComponent } from './discord-link-row.component';

/** Settings → Discord: a real link to Bill's server, in a new tab, or nothing at all. */

type Pack = Record<string, unknown>;
const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as Pack;

function instant(key: string, params: Record<string, string> = {}): string {
    const row = key.split('.').reduce<unknown>((node, part) => (node as Pack | undefined)?.[part], en);
    if (typeof row !== 'string') return key;
    return row.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => params[name] ?? '');
}

describe('DiscordLinkRowComponent', () => {
    let fixture: ComponentFixture<DiscordLinkRowComponent>;

    function render(links: Partial<CommunityLinks> = {}): HTMLElement {
        TestBed.configureTestingModule({
            providers: [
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
});
