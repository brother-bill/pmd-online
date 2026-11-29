import { readFileSync } from 'node:fs';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it } from 'vitest';
import { COMMUNITY_LINKS_CONFIG, type CommunityLinks } from '../../../../../shared/config/community-links.config';
import { provideCommunityLinksStub } from '../../../services/community-links/community-links.testing';
import { MinecraftPagesRowComponent } from './minecraft-pages-row.component';

/**
 * Settings → Minecraft, under the address: tahatime.com's modpack page and
 * the server's wiki, real links in a new tab whose names say they leave the
 * game, or nothing for a page with no URL.
 */

type Pack = Record<string, unknown>;
const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as Pack;

function instant(key: string, params: Record<string, string> = {}): string {
    const row = key.split('.').reduce<unknown>((node, part) => (node as Pack | undefined)?.[part], en);
    if (typeof row !== 'string') return key;
    return row.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => params[name] ?? '');
}

describe('MinecraftPagesRowComponent', () => {
    let fixture: ComponentFixture<MinecraftPagesRowComponent>;

    function render(links: Partial<CommunityLinks> = {}): HTMLElement {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant } },
                provideCommunityLinksStub({ ...COMMUNITY_LINKS_CONFIG, ...links }),
            ],
        });
        fixture = TestBed.createComponent(MinecraftPagesRowComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    const links = (host: HTMLElement) => [...host.querySelectorAll<HTMLAnchorElement>('a')];
    const name = (link: HTMLElement) => link.textContent?.replace(/\s+/g, ' ').trim();

    it('links the modpack page first, then the wiki, on tahatime.com', () => {
        const host = render();
        const [modpack, wiki] = links(host);
        expect(links(host)).toHaveLength(2);
        expect(modpack.dataset['testid']).toBe('settings-minecraft-modpack');
        expect(modpack.getAttribute('href')).toBe('https://tahatime.com/minecraft/play');
        expect(name(modpack)).toBe('Get the modpack (opens tahatime.com in a new tab)');
        expect(wiki.dataset['testid']).toBe('settings-minecraft-wiki');
        expect(wiki.getAttribute('href')).toBe('https://tahatime.com/minecraft/wiki');
        expect(name(wiki)).toBe('Server wiki (opens tahatime.com in a new tab)');
    });

    it('opens each in a new tab, as a game button with the focus ring, described by the hint', () => {
        const host = render();
        for (const link of links(host)) {
            expect(link.target).toBe('_blank');
            expect(link.rel.split(' ')).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
            expect(link.classList).toContain('lib-game-btn');
            expect(link.querySelector('.sr-only')?.textContent).toContain('new tab');
            const hint = host.querySelector(`#${link.getAttribute('aria-describedby')}`);
            expect(hint?.textContent).toContain('modpack');
        }
    });

    it('names the site a link opens from its URL', () => {
        const host = render({ minecraftWikiUrl: 'https://wiki.example.org/mc' });
        expect(name(links(host)[1])).toBe('Server wiki (opens wiki.example.org in a new tab)');
    });

    it('leaves out a page with no URL, or one that is not an https page', () => {
        expect(links(render({ minecraftWikiUrl: '' })).map((link) => link.dataset['testid'])).toEqual([
            'settings-minecraft-modpack',
        ]);
        TestBed.resetTestingModule();
        expect(links(render({ minecraftModpackUrl: 'javascript:alert(1)' })).map((link) => link.dataset['testid'])).toEqual([
            'settings-minecraft-wiki',
        ]);
    });

    it('renders nothing with neither page', () => {
        const host = render({ minecraftModpackUrl: '', minecraftWikiUrl: 'http://tahatime.com/minecraft/wiki' });
        expect(host.textContent?.trim()).toBe('');
        expect(host.querySelector('a')).toBeNull();
    });
});
