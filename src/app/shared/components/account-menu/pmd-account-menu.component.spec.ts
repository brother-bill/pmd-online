import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import type { DialogInputClaim } from '../../../core/services/dialog/dialog.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { enNode, enText } from '../../../../testing/en-pack';
import { PmdAccountMenuComponent } from './pmd-account-menu.component';

/**
 * The game's account menu: ngx-ui's REAL `lib-account-menu` over
 * `PmdAuthService`, with the shipped English pack. What is pinned here:
 *
 * - no account (no email), no menu;
 * - every label is the pack's, and the trigger reads "Account" (no name is
 *   held, by design);
 * - Switch account and Sign out are emitted, never acted on here;
 * - while the panel is open the pad is claimed for it (`claimInput`), B
 *   (the claim's cancel) closes it onto the trigger, and the claim is let go
 *   however it closed. The panel is found by `lib-menu`'s class names, so a
 *   rename in ngx-ui fails here rather than leaving the pad on the dialog.
 */

const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

describe('PmdAccountMenuComponent', () => {
    let fixture: ComponentFixture<PmdAccountMenuComponent>;
    let auth: {
        user: ReturnType<typeof signal<{ id: number; email: string } | null>>;
        logoutState: ReturnType<typeof signal<'idle' | 'signing-out' | 'failed'>>;
    };
    let claims: DialogInputClaim[];
    let released: number;
    let events: string[];

    // jsdom has no layout, so no `scrollIntoView`, which the lib's overlay
    // calls on the item it focuses. Added for this file only.
    const hadScrollIntoView = 'scrollIntoView' in Element.prototype;
    beforeAll(() => {
        if (!hadScrollIntoView) Element.prototype.scrollIntoView = () => undefined;
    });
    afterAll(() => {
        if (!hadScrollIntoView) delete (Element.prototype as Partial<Element>).scrollIntoView;
    });

    function render(user: { id: number; email: string } | null = { id: 7, email: 'player@example.com' }): void {
        auth = { user: signal(user), logoutState: signal<'idle' | 'signing-out' | 'failed'>('idle') };
        claims = [];
        released = 0;
        events = [];
        TestBed.configureTestingModule({
            imports: [PmdAccountMenuComponent, TranslateModule.forRoot()],
            providers: [
                { provide: PmdAuthService, useValue: auth },
                {
                    provide: DialogService,
                    useValue: {
                        claimInput: vi.fn((claim: DialogInputClaim) => {
                            claims.push(claim);
                            return () => {
                                released += 1;
                            };
                        }),
                    },
                },
            ],
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { authSignIn: structuredClone(enNode('authSignIn')) as Record<string, unknown> });
        translate.use('en');
        fixture = TestBed.createComponent(PmdAccountMenuComponent);
        fixture.componentInstance.switchAccount.subscribe(() => events.push('switch'));
        fixture.componentInstance.signOut.subscribe(() => events.push('sign-out'));
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.autoDetectChanges();
    }

    afterEach(() => {
        fixture?.destroy();
        (fixture?.nativeElement as HTMLElement | undefined)?.remove();
        TestBed.resetTestingModule();
    });

    /** lib-menu lifts the panel on the next frame, focus moves in on the one after. */
    async function settle(): Promise<void> {
        for (let i = 0; i < 3; i++) {
            await fixture.whenStable();
            await nextFrame();
            await Promise.resolve();
        }
        await fixture.whenStable();
    }

    const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const trigger = (): HTMLButtonElement => host().querySelector<HTMLButtonElement>('.lib-account-menu__trigger')!;
    const panel = (): HTMLElement => document.querySelector<HTMLElement>('.lib-menu-panel')!;
    const item = (label: string): HTMLElement =>
        [...panel().querySelectorAll<HTMLElement>('[role="menuitem"]')].find(el => el.textContent?.trim() === label)!;

    async function open(): Promise<void> {
        trigger().focus();
        trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await settle();
    }

    it('draws nothing without an account to show', async () => {
        render(null);
        await settle();
        expect(host().querySelector('lib-account-menu')).toBeNull();
        auth.user.set({ id: 7, email: 'player@example.com' });
        await settle();
        expect(trigger()).not.toBeNull();
    });

    it('reads "Account" on its trigger, a native button named the same, with the email in the open menu', async () => {
        render();
        await settle();
        expect(trigger().tagName).toBe('BUTTON');
        expect(trigger().textContent?.trim()).toBe(enText('authSignIn.menu.account'));
        expect(trigger().getAttribute('aria-label')).toBe(enText('authSignIn.menu.account'));
        await open();
        expect(panel().getAttribute('role')).toBe('menu');
        const header = panel().querySelector<HTMLElement>('.lib-account-menu__header')!;
        expect(header.textContent).toContain(enText('authSignIn.menu.signedInAs'));
        expect(header.textContent).toContain('player@example.com');
        expect(panel().getAttribute('aria-describedby')).toBe(header.id);
        const labels = [...panel().querySelectorAll('[role="menuitem"]')].map(el => el.textContent?.trim());
        expect(labels).toEqual([enText('authSignIn.menu.switchAccount'), enText('authSignIn.signOut')]);
        expect(panel().contains(document.activeElement)).toBe(true);
    });

    it('emits Switch account and Sign out, and puts focus back on the trigger', async () => {
        render();
        await settle();
        await open();
        item(enText('authSignIn.menu.switchAccount')).click();
        await settle();
        expect(events).toEqual(['switch']);
        expect(document.activeElement).toBe(trigger());
        await open();
        item(enText('authSignIn.signOut')).click();
        await settle();
        expect(events).toEqual(['switch', 'sign-out']);
    });

    it('claims the pad for the open panel, B closes it onto the trigger, and the claim is let go', async () => {
        render();
        await settle();
        expect(claims).toHaveLength(0);
        await open();
        expect(claims).toHaveLength(1);
        expect(claims[0].element).toBe(panel());
        claims[0].cancel();
        await settle();
        expect(panel().classList).not.toContain('lib-menu-portaled');
        expect(document.activeElement).toBe(trigger());
        expect(released).toBe(1);
        expect(events).toEqual([]);

        // Closed any other way (a choice), the claim goes too.
        await open();
        expect(claims).toHaveLength(2);
        item(enText('authSignIn.signOut')).click();
        await settle();
        expect(released).toBe(2);
    });

    it('says a failed sign-out in the pack\'s words and offers the retry', async () => {
        render();
        auth.logoutState.set('failed');
        await settle();
        await open();
        expect(panel().textContent).toContain(enText('authSignIn.menu.signOutFailed'));
        expect(item(enText('authSignIn.menu.retrySignOut'))).toBeDefined();
    });

    it('disables every item while api-time has not answered a sign-out', async () => {
        render();
        auth.logoutState.set('signing-out');
        await settle();
        await open();
        const items = [...panel().querySelectorAll('[role="menuitem"]')];
        expect(items.map(el => el.textContent?.trim())).toEqual([
            enText('authSignIn.menu.switchAccount'),
            enText('authSignIn.signingOut'),
        ]);
        expect(items.every(el => el.getAttribute('aria-disabled') === 'true')).toBe(true);
    });
});
