import { readFileSync } from 'node:fs';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { provideCommunityLinksStub } from '../../../services/community-links/community-links.testing';
import { MinecraftLinkRowComponent } from './minecraft-link-row.component';

/**
 * The Minecraft row in Options, rendered against the real store over a fake
 * api-time behind HttpClient (`answerPmdApiAsSent`): each state the brief
 * names shows its words and only its buttons.
 * The store's own rules (polling, Retry-After, 401) are its spec's.
 */

type Pack = Record<string, unknown>;
const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as Pack;

/** en.json, `{{param}}`s filled — so the spec reads what a player reads. */
function instant(key: string, params: Record<string, string> = {}): string {
    const row = key.split('.').reduce<unknown>((node, part) => (node as Pack | undefined)?.[part], en);
    if (typeof row !== 'string') return key;
    return row.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => params[name] ?? '');
}

const IN_FIVE = '2026-10-19T12:05:00.000Z';
const CHALLENGE = '11111111-1111-4111-8111-111111111111';
const CONFIRMATION = '22222222-2222-4222-8222-222222222222';
const PLAYER = '123e4567-e89b-42d3-a456-426614174000';
const CODE = 'AAAQEAYEAUDAOCAJBIFQYDIOB4';

const unlinked = { availability: 'available', association: null, challenge: null };
const linked = { ...unlinked, association: { minecraftUuid: PLAYER, displayName: 'Steve', linkedAt: '2026-10-19T12:01:00.000Z' } };
const confirming = {
    ...unlinked,
    challenge: {
        challengeId: CHALLENGE,
        expiresAt: IN_FIVE,
        state: 'awaiting_confirmation',
        pendingConfirmation: { confirmationId: CONFIRMATION, minecraftUuid: PLAYER, displayName: 'Steve', expiresAt: IN_FIVE },
    },
};

function answer(status: number, body: unknown): PmdApiReply {
    return { status, body };
}

describe('MinecraftLinkRowComponent', () => {
    let answers: PmdApiReply[];
    let methods: string[];
    let signedIn: ReturnType<typeof signal<boolean>>;
    let confirm: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.useFakeTimers({ now: Date.parse('2026-10-19T12:00:00.000Z'), toFake: ['Date'] });
        answers = [];
        methods = [];
        signedIn = signal(true);
        confirm = vi.fn(async () => true);
        TestBed.configureTestingModule({
            providers: [
                // Each request answered with the next queued answer; none left is no route (offline).
                answerPmdApiAsSent(request => {
                    methods.push(request.method);
                    return answers.shift() ?? 'offline';
                }),
                { provide: TranslationService, useValue: { instant, getCurrentLang: () => 'en' } },
                { provide: PmdAuthService, useValue: { isSignedIn: signedIn, accountVersion: 1, renewSession: async () => false } },
                { provide: DialogService, useValue: { confirm } },
                // The server address beside the flow reads the community links; not this spec's request.
                provideCommunityLinksStub(),
            ],
        });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    let fixture: ComponentFixture<MinecraftLinkRowComponent>;

    /** Let the store's requests answer, then render what they left. */
    async function settle(): Promise<void> {
        for (let i = 0; i < 20; i++) await Promise.resolve();
        fixture.detectChanges();
        await fixture.whenStable();
    }

    async function render(first?: unknown): Promise<HTMLElement> {
        if (first !== undefined) answers.push(answer(200, first));
        fixture = TestBed.createComponent(MinecraftLinkRowComponent);
        fixture.detectChanges();
        await settle();
        return fixture.nativeElement as HTMLElement;
    }

    const status = (host: HTMLElement) => host.querySelector('#minecraft-link-status')?.textContent?.trim();
    /** The linking flow's buttons; the server address's Copy is its own spec's. */
    const buttons = (host: HTMLElement) =>
        [...host.querySelectorAll('button')]
            .filter(button => !button.closest('app-minecraft-server-address'))
            .map(button => button.textContent?.trim());

    it('asks a guest to sign in, with nothing to press', async () => {
        signedIn.set(false);
        const host = await render();
        expect(status(host)).toBe('Minecraft: sign in to link an account');
        expect(buttons(host)).toEqual([]);
    });

    it('shows the server address first, signed in or not', async () => {
        signedIn.set(false);
        const host = await render();
        const address = host.querySelector('app-minecraft-server-address');
        expect(address?.querySelector('input')?.value).toBeTruthy();
        expect(address?.querySelector('button')?.textContent?.trim()).toBe('Copy address');
        // Under the heading, before the linking flow's status.
        const status = host.querySelector('#minecraft-link-status');
        expect(address!.compareDocumentPosition(status!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('links the modpack and the wiki right under the address', async () => {
        signedIn.set(false);
        const host = await render();
        const pages = host.querySelector('app-minecraft-pages-row')!;
        const address = host.querySelector('app-minecraft-server-address')!;
        expect(address.compareDocumentPosition(pages) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(pages.querySelector('[data-testid="settings-minecraft-modpack"]')?.getAttribute('href')).toBe(
            'https://tahatime.com/minecraft/play',
        );
        expect(pages.querySelector('[data-testid="settings-minecraft-wiki"]')?.getAttribute('href')).toBe(
            'https://tahatime.com/minecraft/wiki',
        );
    });

    it('says linking is off when the API says so', async () => {
        const host = await render({ ...unlinked, availability: 'unavailable' });
        expect(status(host)).toBe("Minecraft: linking isn't available right now");
        expect(buttons(host)).toEqual([]);
    });

    it('starts from unlinked and shows the code, the command, Copy and the deadline', async () => {
        const host = await render(unlinked);
        expect(status(host)).toBe('Minecraft: not linked');
        expect(buttons(host)).toEqual(['Link Minecraft']);

        answers.push(answer(201, { challengeId: CHALLENGE, code: CODE, expiresAt: IN_FIVE }));
        host.querySelector<HTMLButtonElement>('.minecraft-start')!.click();
        await settle();
        expect(status(host)).toBe('Minecraft: waiting for your code');
        const field = host.querySelector<HTMLInputElement>('#minecraft-link-code')!;
        expect(field.value).toBe(CODE);
        expect(field.readOnly).toBe(true);
        expect(document.activeElement).toBe(field);
        expect(host.textContent).toContain(`In Minecraft, type /link ${CODE} in chat.`);
        expect(host.querySelector('#minecraft-link-expiry')?.textContent).toMatch(/^Use it within 5 minutes, before .+\.$/);
        expect(buttons(host)).toEqual(['Copy code', 'Cancel']);
        // Text the player reads, never an attribute, and no live region reads it out.
        for (const element of host.querySelectorAll('*')) {
            for (const attribute of element.attributes) expect(attribute.value).not.toContain(CODE);
        }
        for (const region of host.querySelectorAll('[aria-live]')) expect(region.textContent).not.toContain(CODE);
    });

    it('offers Confirm and Cancel for the proved player', async () => {
        const host = await render(confirming);
        expect(status(host)).toBe('Minecraft: confirm Steve');
        expect(host.textContent).toContain('Steve typed your code in Minecraft.');
        expect(buttons(host)).toEqual(['Confirm', 'Cancel']);
    });

    it('shows the linked name with Unlink, and asks before unlinking', async () => {
        const host = await render(linked);
        expect(status(host)).toBe('Minecraft: linked as Steve');
        expect(buttons(host)).toEqual(['Unlink Minecraft']);
        answers.push(answer(200, unlinked));
        host.querySelector<HTMLButtonElement>('.minecraft-unlink')!.click();
        await settle();
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Unlink Minecraft?', defaultTo: 'cancel' }));
        expect(methods).toEqual(['GET', 'DELETE']);
        expect(status(host)).toBe('Minecraft: not linked');
        expect(host.querySelector('.minecraft-notice')?.textContent).toBe('Minecraft unlinked.');
    });
});
