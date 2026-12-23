import { readFileSync } from 'node:fs';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    COMMUNITY_LINKS,
    COMMUNITY_LINKS_CONFIG,
    type CommunityLinks,
} from '../../../../../shared/config/community-links.config';
import { CommunityLinksService } from '../../../services/community-links/community-links.service';
import { MinecraftServerAddressComponent } from './minecraft-server-address.component';

const COMMUNITY_LINKS_URL = '/api/community-links';

/**
 * Settings → Minecraft, the server's address: shown with a Copy button and
 * the edition line, copied in the click, and selected for a manual copy when
 * the clipboard refuses. Nothing at all without an address. The address is
 * the build's until api-time's GET /community-links answers (held unanswered
 * here unless a test answers it), then api-time's.
 */

type Pack = Record<string, unknown>;
const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as Pack;

function instant(key: string, params: Record<string, string> = {}): string {
    const row = key.split('.').reduce<unknown>((node, part) => (node as Pack | undefined)?.[part], en);
    if (typeof row !== 'string') return key;
    return row.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => params[name] ?? '');
}

describe('MinecraftServerAddressComponent', () => {
    let fixture: ComponentFixture<MinecraftServerAddressComponent>;
    let announce: ReturnType<typeof vi.fn>;
    let writeText: ReturnType<typeof vi.fn>;

    function render(links: Partial<CommunityLinks> = {}): HTMLElement {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: TranslationService, useValue: { instant, getCurrentLang: () => 'en' } },
                { provide: COMMUNITY_LINKS, useValue: { ...COMMUNITY_LINKS_CONFIG, ...links } },
                { provide: LiveAnnouncer, useValue: { announce } },
            ],
        });
        fixture = TestBed.createComponent(MinecraftServerAddressComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    const field = (host: HTMLElement) => host.querySelector<HTMLInputElement>('[data-testid="settings-minecraft-host"]');
    const copyButton = (host: HTMLElement) =>
        host.querySelector<HTMLButtonElement>('[data-testid="settings-minecraft-host-copy"]');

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

    beforeEach(() => {
        announce = vi.fn(async () => undefined);
        writeText = vi.fn(async () => undefined);
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    });

    afterEach(() => {
        Reflect.deleteProperty(navigator, 'clipboard');
        // A test that never answers leaves the one read pending: drop it, and nothing else may be out.
        const http = TestBed.inject(HttpTestingController);
        http.match(COMMUNITY_LINKS_URL);
        http.verify();
    });

    it('shows the address as selectable, labeled text with a Copy button and the edition', () => {
        const host = render();
        const input = field(host);
        expect(input?.value).toBe(COMMUNITY_LINKS_CONFIG.minecraftHost);
        expect(input?.readOnly).toBe(true);
        expect(host.querySelector(`label[for="${input?.id}"]`)?.textContent?.trim()).toBe('Server address');
        expect(copyButton(host)?.textContent?.trim()).toBe('Copy address');
        expect(copyButton(host)?.classList).toContain('lib-game-btn');
        expect(host.querySelector('#minecraft-server-edition')?.textContent).toContain(
            `Java Edition ${COMMUNITY_LINKS_CONFIG.minecraftVersion}`,
        );
        expect(input?.getAttribute('aria-describedby')).toBe('minecraft-server-edition');
    });

    it('copies the address in the click and announces it politely', async () => {
        const host = render();
        copyButton(host)?.click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(writeText).toHaveBeenCalledWith(COMMUNITY_LINKS_CONFIG.minecraftHost);
        expect(announce).toHaveBeenCalledWith('Address copied.', 'polite');
        const shown = host.querySelector('.minecraft-host-copied');
        expect(shown?.textContent?.trim()).toBe('Address copied.');
        // libCopy already announced it: the shown line is not a second live region.
        expect(shown?.closest('[aria-live]')).toBeNull();
    });

    it('selects the address for a manual copy when the clipboard refuses', async () => {
        writeText.mockRejectedValue(new Error('denied'));
        const host = render();
        copyButton(host)?.click();
        await fixture.whenStable();
        fixture.detectChanges();

        const input = field(host);
        expect(document.activeElement).toBe(input);
        expect(input?.selectionStart).toBe(0);
        expect(input?.selectionEnd).toBe(COMMUNITY_LINKS_CONFIG.minecraftHost.length);
        expect(announce).toHaveBeenCalledWith(instant('minecraftLink.server.copyFailed'), 'polite');
    });

    it('drops the edition line when no version is stated', () => {
        const host = render({ minecraftVersion: '' });
        expect(field(host)).not.toBeNull();
        expect(host.querySelector('#minecraft-server-edition')).toBeNull();
        expect(field(host)?.hasAttribute('aria-describedby')).toBe(false);
    });

    it('renders nothing without an address', () => {
        const host = render({ minecraftHost: '' });
        expect(host.textContent?.trim()).toBe('');
        expect(host.querySelector('input, button')).toBeNull();
    });

    it("shows api-time's address once it answers, and copies that one", async () => {
        const host = render();
        expect(field(host)?.value).toBe(COMMUNITY_LINKS_CONFIG.minecraftHost);

        answer({ minecraftHost: 'play.example.net:25565', discordInvite: null });
        await settle();
        expect(field(host)?.value).toBe('play.example.net:25565');

        copyButton(host)?.click();
        await settle();
        expect(writeText).toHaveBeenCalledWith('play.example.net:25565');
    });

    it('hides the address when api-time answers a null one', async () => {
        const host = render();
        answer({ minecraftHost: null, discordInvite: COMMUNITY_LINKS_CONFIG.discordInvite });
        await settle();

        expect(host.querySelector('input, button')).toBeNull();
    });

    it("keeps the build's address when api-time fails", async () => {
        const host = render();
        answer({ message: 'down' }, 503);
        await settle();

        expect(field(host)?.value).toBe(COMMUNITY_LINKS_CONFIG.minecraftHost);
    });
});
