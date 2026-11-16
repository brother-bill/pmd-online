import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { WorldDirectory } from '@singularity/pmd-contracts';
import { environment } from '../../../../../../environments/environment';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import {
    PartySessionService,
    type WorldSessionState,
} from '../../../../multiplayer/services/party-session.service';
import { WorldDirectoryService } from '../../../../multiplayer/services/world-directory.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { PopulationService } from '../../../../multiplayer/services/population.service';
import type { Population } from '../../../../multiplayer/lib/presence/population';
import { SignInDialogComponent } from '../../../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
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

async function setup(
    options: { worldUrl?: string; signedIn?: boolean; directory?: WorldDirectory | null; population?: Population | null } = {},
) {
    environment.worldUrl = options.worldUrl ?? 'wss://world.test';
    const session = new FakeSession();
    const population = signal<Population | null>(
        options.population === undefined ? { rescueTeams: 1234, online: 37 } : options.population,
    );
    const stopWatching = vi.fn();
    const watch = vi.fn(() => stopWatching);
    const open = vi.fn();
    const load = vi.fn(async () => options.directory ?? [{ ...ZOSMA, population: 23 }]);
    await TestBed.configureTestingModule({
        imports: [ZosmaRowComponent],
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: WorldDirectoryService, useValue: { load } },
            { provide: PmdAuthService, useValue: { isSignedIn: signal(options.signedIn ?? true) } },
            { provide: DialogService, useValue: { open } },
            { provide: PopulationService, useValue: { population, watch } },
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
    const stats = () => Array.from(root.querySelectorAll('.stats li'), li => li.textContent?.trim());
    return { fixture, root, session, open, load, settle, status, button, population, watch, stopWatching, stats };
}

describe('ZosmaRowComponent', () => {
    const worldUrl = environment.worldUrl;
    afterEach(() => {
        environment.worldUrl = worldUrl;
        TestBed.resetTestingModule();
    });

    it('renders nothing, and asks the relay nothing, when no world is configured', async () => {
        const { root, load, watch } = await setup({ worldUrl: '' });
        expect(root.querySelector('.zosma')).toBeNull();
        expect(load).not.toHaveBeenCalled();
        expect(watch).not.toHaveBeenCalled();
    });

    it('shows rescue teams and players online as two stats, never "trainers"', async () => {
        const { stats, root } = await setup();
        expect(stats()).toEqual([
            'population.rescueTeams.other {"count":"1,234"}',
            'population.playersOnline.other {"count":"37"}',
        ]);
        expect(root.querySelector('.stats')!.getAttribute('aria-label')).toBe('story.zosma.row.stats');
    });

    it('drops the online stat under the floor, and shows no list before a count', async () => {
        const { stats, population, settle, root } = await setup({ population: null });
        expect(root.querySelector('.stats')).toBeNull();
        population.set({ rescueTeams: 40, online: 1 });
        await settle();
        expect(stats()).toEqual(['population.rescueTeams.other {"count":"40"}']);
    });

    it('watches the counts while the row is up, and lets go when it is hidden', async () => {
        const { watch, stopWatching, session, settle } = await setup();
        expect(watch).toHaveBeenCalledTimes(1);
        session.worldState.set({ state: 'refused', reason: 'closed' });
        await settle();
        expect(stopWatching).toHaveBeenCalledTimes(1);
    });

    it('explains Zosma in a disclosure a keyboard and the pad can reach, closed until asked', async () => {
        const { root, settle } = await setup();
        const details = root.querySelector<HTMLDetailsElement>('details.about')!;
        expect(details.classList).toContain('lib-disclosure');
        expect(details.open).toBe(false);
        const summary = details.querySelector('summary')!;
        expect(summary.textContent?.trim()).toBe('story.zosma.row.about.summary');
        // The dialog's pad walk stops only on a tabindex (`FOCUSABLE_SELECTOR`).
        expect(summary.getAttribute('tabindex')).toBe('0');
        expect(Array.from(details.querySelectorAll('p'), p => p.textContent?.trim())).toEqual([
            'story.zosma.row.about.town',
            'story.zosma.row.about.names',
            'story.zosma.row.about.safe',
            'story.zosma.row.about.leave',
        ]);
        summary.click();
        await settle();
        expect(details.open).toBe(true);
    });

    it('keeps the explainer on every face, in or out of the world', async () => {
        const { root, session, settle } = await setup({ signedIn: false });
        expect(root.querySelector('details.about')).not.toBeNull();
        session.worldState.set({ state: 'in' });
        await settle();
        expect(root.querySelector('details.about')).not.toBeNull();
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
