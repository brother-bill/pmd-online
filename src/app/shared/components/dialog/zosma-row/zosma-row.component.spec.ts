import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { WorldDirectory } from '@singularity/pmd-contracts';
import { environment } from '../../../../../environments/environment';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import {
    PartySessionService,
    type WorldSessionState,
} from '../../../../core/services/party/party-session.service';
import { WorldDirectoryService } from '../../../../core/services/world/world-directory.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { SignInDialogComponent } from '../sign-in-dialog/sign-in-dialog.component';
import { ZosmaRowComponent } from './zosma-row.component';

/**
 * The Zosma row as a player meets it: what a press does in each face. The
 * faces themselves are `zosma-row-view.spec.ts`.
 *
 * `environment` is one object for every spec in the worker (`isolate:
 * false`), so the URL set here is put back after each test.
 */

const ZOSMA = { id: 'zosma', name: 'Zosma', population: 50, capacity: 50, open: true };
const CHERTAN = { id: 'chertan', name: 'Chertan', population: 4, capacity: 50, open: true };

class FakeSession {
    readonly worldState = signal<WorldSessionState>({ state: 'off' });
    readonly worldId = signal<string | null>(null);
    readonly worldRoster = signal<unknown[]>([]);
    joinWorld = vi.fn((world: string) => {
        this.worldState.set({ state: 'connecting' });
        return world !== '';
    });
    leaveWorld = vi.fn(() => this.worldState.set({ state: 'off' }));
}

async function setup(options: { worldUrl?: string; signedIn?: boolean; directory?: WorldDirectory | null } = {}) {
    environment.worldUrl = options.worldUrl ?? 'wss://world.test';
    const session = new FakeSession();
    const open = vi.fn();
    const load = vi.fn(async () => options.directory ?? [{ ...ZOSMA, population: 23 }]);
    await TestBed.configureTestingModule({
        imports: [ZosmaRowComponent],
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: WorldDirectoryService, useValue: { load } },
            { provide: PmdAuthService, useValue: { isSignedIn: signal(options.signedIn ?? true) } },
            { provide: DialogService, useValue: { open } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${JSON.stringify(params)}` : key,
                },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ZosmaRowComponent);
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    await settle();
    const root: HTMLElement = fixture.nativeElement;
    const status = () => root.querySelector('.status')?.textContent?.trim() ?? '';
    const button = (cls: string) => root.querySelector<HTMLButtonElement>(`button.${cls}`);
    return { fixture, root, session, open, load, settle, status, button };
}

describe('ZosmaRowComponent', () => {
    const worldUrl = environment.worldUrl;
    afterEach(() => {
        environment.worldUrl = worldUrl;
        TestBed.resetTestingModule();
    });

    it('renders nothing, and asks the relay nothing, when no world is configured', async () => {
        const { root, load } = await setup({ worldUrl: '' });
        expect(root.querySelector('.zosma')).toBeNull();
        expect(load).not.toHaveBeenCalled();
    });

    it('shows "Zosma 23/50" and joins the world auto would pick', async () => {
        const { session, settle, status, button } = await setup();
        expect(status()).toBe('story.zosma.row.count {"world":"Zosma","population":23,"capacity":50}');
        button('join')!.click();
        await settle();
        expect(session.joinWorld).toHaveBeenCalledWith('auto');
        expect(status()).toContain('story.zosma.row.connecting');
    });

    it('offers the roster and Leave once in, and the roster is the host’s to open', async () => {
        const { fixture, session, settle, status, button } = await setup();
        const requested = vi.fn();
        fixture.componentInstance.rosterRequested.subscribe(requested);
        session.worldState.set({ state: 'in' });
        session.worldId.set('zosma');
        session.worldRoster.set([{}, {}]);
        await settle();
        expect(status()).toBe('story.zosma.row.in {"world":"Zosma","population":2,"capacity":50}');
        button('roster')!.click();
        expect(requested).toHaveBeenCalledTimes(1);
        button('leave')!.click();
        expect(session.leaveWorld).toHaveBeenCalled();
    });

    it('leaves the roster button off inside the roster itself', async () => {
        const { fixture, session, settle, button } = await setup();
        fixture.componentRef.setInput('rosterButton', false);
        session.worldState.set({ state: 'in' });
        await settle();
        expect(button('roster')).toBeNull();
        expect(button('leave')).not.toBeNull();
    });

    it('sends a guest to sign in instead of joining', async () => {
        const { open, session, status, button } = await setup({ signedIn: false });
        expect(status()).toContain('story.zosma.row.signed-out');
        expect(button('join')).toBeNull();
        button('sign-in')!.click();
        expect(open).toHaveBeenCalledWith(SignInDialogComponent);
        expect(session.joinWorld).not.toHaveBeenCalled();
    });

    it('when full, offers the next world’s row, and joins that world by name', async () => {
        const { session, settle, status, root, load } = await setup({ directory: [ZOSMA, CHERTAN] });
        session.worldState.set({ state: 'refused', reason: 'full' });
        await settle();
        // Refreshed on the refusal: the next world's count is today's.
        expect(load).toHaveBeenCalledTimes(2);
        expect(status()).toBe('story.zosma.row.full {"world":"Zosma"}');
        const next = root.querySelector('.next')!;
        expect(next.textContent).toContain('"world":"Chertan","population":4');
        next.querySelector<HTMLButtonElement>('button.join')!.click();
        expect(session.joinWorld).toHaveBeenCalledWith('chertan');
    });

    it('hides itself when the beta gate refuses, and says update or unavailable otherwise', async () => {
        const { session, settle, status, root, button } = await setup();
        session.worldState.set({ state: 'refused', reason: 'version' });
        await settle();
        expect(status()).toContain('story.zosma.row.update');
        expect(button('join')).toBeNull();

        session.worldState.set({ state: 'lost', reason: 'lost' });
        await settle();
        expect(status()).toContain('story.zosma.row.unavailable');
        button('join')!.click();
        expect(session.joinWorld).toHaveBeenLastCalledWith('auto');

        session.worldState.set({ state: 'refused', reason: 'closed' });
        await settle();
        expect(root.querySelector('.zosma')).toBeNull();
    });
});
