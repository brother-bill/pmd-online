import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { GAME_AUTHOR } from '../../../config/credits.config';
import type { CreditsData } from '../../../lib/credits/notice-credits';
import { CREDITS_DATA, REPOSITORY_URL, openCredits } from './credits-dialog.component';

const DATA: CreditsData = {
    notices: [
        {
            heading: 'Code included',
            blocks: [
                { kind: 'text', text: [{ text: 'Thanks to ' }, { text: 'a tool', href: 'https://x.test/tool' }, { text: '.' }] },
                {
                    kind: 'entries',
                    entries: [
                        {
                            work: [{ text: 'dungeon-mystery' }],
                            fields: [
                                { label: 'Author', value: [{ text: 'EpicYoshiMaster' }] },
                                { label: 'Source', value: [{ text: 'https://x.test/dm', href: 'https://x.test/dm' }] },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
    spriteArtists: { names: ['Audino', 'Zed'], unnamed: 3 },
    assetRoles: [{ role: 'composer', names: ['Arata Iiyoshi', 'Keisuke Ito'] }],
};

describe('CreditsDialogComponent', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;

    async function open(repositoryUrl: string): Promise<HTMLElement> {
        events = new Subject();
        registerAction = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: TranslationService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            params ? `${key} ${JSON.stringify(params)}` : key,
                    },
                },
                {
                    provide: LibGamepadService,
                    useValue: { registerAction, unregisterAction: vi.fn(), buttonEvents: () => events },
                },
                { provide: REPOSITORY_URL, useValue: repositoryUrl },
                { provide: CREDITS_DATA, useValue: DATA },
            ],
        });
        // jsdom has no layout. Keep the real dialog's visibility-filtered focus walk.
        vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
            return this.parentElement;
        });
        dialogs = TestBed.inject(DialogService);
        openCredits(dialogs);
        await TestBed.inject(ApplicationRef).whenStable();
        return document.querySelector<HTMLElement>('app-credits-dialog')!;
    }

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('names the game and its author, keyed, under a "Credits" heading', async () => {
        const host = await open('');
        expect(host.querySelector('.frame-title')?.textContent?.trim()).toBe('story.settings.credits.title');
        expect(host.querySelector('.game-name')?.textContent?.trim()).toBe('title.game');
        expect(host.querySelector('.made-by')?.textContent?.trim()).toBe(
            `story.settings.credits.madeBy ${JSON.stringify({ author: GAME_AUTHOR })}`,
        );
    });

    it('shows no source link while the repository URL is unset', async () => {
        const host = await open('');
        expect(host.querySelector('.repo-link')).toBeNull();
        expect(host.querySelector('.repo')).toBeNull();
    });

    it('links the repository when the URL is set, in a new tab, saying so', async () => {
        const host = await open('https://github.com/example/pmd-online');
        const link = host.querySelector<HTMLAnchorElement>('a.repo-link')!;
        expect(link.getAttribute('href')).toBe('https://github.com/example/pmd-online');
        expect(link.target).toBe('_blank');
        expect(link.rel).toBe('noopener noreferrer');
        expect(link.textContent?.replace(/\s+/g, ' ').trim()).toBe(
            'story.settings.credits.source story.settings.credits.newTab',
        );
    });

    it('renders the notices from the data, in English, with their links', async () => {
        const host = await open('');
        const notices = host.querySelector<HTMLElement>('.notices')!;
        expect(notices.lang).toBe('en');
        expect(notices.querySelector('.section-heading')?.textContent?.trim()).toBe('Code included');
        const para = notices.querySelector('.notice-text')!;
        expect(para.textContent?.replace(/\s+/g, ' ').trim()).toBe(
            'Thanks to a tool story.settings.credits.newTab.',
        );
        expect(para.querySelector('a')?.getAttribute('href')).toBe('https://x.test/tool');
        const entry = notices.querySelector('.entry')!;
        expect(entry.querySelector('.work')?.textContent?.trim()).toBe('dungeon-mystery');
        const fields = [...entry.querySelectorAll('.field')].map(field => [
            field.querySelector('dt')?.textContent?.trim(),
            field.querySelector('dd')?.textContent?.replace(/\s+/g, ' ').trim(),
        ]);
        expect(fields).toEqual([
            ['Author', 'EpicYoshiMaster'],
            ['Source', 'https://x.test/dm story.settings.credits.newTab'],
        ]);
        // The note that says the notices are English is in the player's language.
        expect(host.querySelector('.note')?.textContent?.trim()).toBe('story.settings.credits.englishNote');
    });

    it('lists the sprite artists and the per-file credits', async () => {
        const host = await open('');
        expect([...host.querySelectorAll('.names li')].map(li => li.textContent?.trim())).toEqual(['Audino', 'Zed']);
        expect(host.querySelector('.artists')?.textContent).toContain(
            `story.settings.credits.spriteArtistsUnnamed ${JSON.stringify({ count: 3 })}`,
        );
        const role = host.querySelector('.file-credits .field')!;
        expect(role.querySelector('dt')?.textContent?.trim()).toBe('composer');
        expect(role.querySelector('dd')?.textContent?.trim()).toBe('Arata Iiyoshi, Keisuke Ito');
    });

    it('opens on its heading, not scrolled to the first link', async () => {
        await open('');
        expect(document.activeElement?.classList).toContain('frame-title');
    });

    it('walks its links on the d-pad, never onto the X, and closes on B', async () => {
        const host = await open('https://github.com/example/pmd-online');
        const pad = (which: number): void => {
            const registration = registerAction.mock.calls.find(([, binding]) =>
                binding.gamepad.buttons.includes(which),
            );
            expect(registration).toBeDefined();
            events.next({ type: 'down', action: registration![0] });
        };
        const repo = host.querySelector<HTMLAnchorElement>('a.repo-link')!;
        const links = [...host.querySelectorAll<HTMLElement>('a, button')];
        expect(links.indexOf(repo)).toBe(0);
        repo.focus();
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(links[1]);
        expect(document.activeElement?.getAttribute('href')).toBe('https://x.test/tool');

        // Closing is the frame's X (and B / Escape); the footer holds nothing.
        const close = host.querySelector<HTMLButtonElement>('[data-pmd-frame-close]')!;
        expect(close).not.toBeNull();
        expect(host.querySelector('.frame-foot button')).toBeNull();
        links.filter(el => el !== close).at(-1)!.focus();
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).not.toBe(close);
        pad(LibGamepadButton.B);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(document.querySelector('app-credits-dialog')).toBeNull();
    });
});
