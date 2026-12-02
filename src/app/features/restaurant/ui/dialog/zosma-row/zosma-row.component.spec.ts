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
import type { Population } from '../../../../../shared/lib/population/population';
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

/** The directory service as the row reads it: what `load` answers lands in `worlds`, as the real one's does. */
class FakeDirectory {
    readonly worlds = signal<WorldDirectory | null>(null);
    readonly stale = signal(false);
    constructor(private readonly answer: () => WorldDirectory | null) {}
    load = vi.fn(async () => {
        const worlds = this.answer();
        this.worlds.set(worlds);
        return worlds;
    });
}

async function setup(
    options: {
        worldUrl?: string;
        signedIn?: boolean;
        directory?: WorldDirectory | null;
        population?: Population | null;
        before?: (directory: FakeDirectory) => void;
    } = {},
) {
    environment.worldUrl = options.worldUrl ?? 'wss://world.test';
    const session = new FakeSession();
    const population = signal<Population | null>(
        options.population === undefined ? { rescueTeams: 1234, online: 37 } : options.population,
    );
    const stopWatching = vi.fn();
    const watch = vi.fn(() => stopWatching);
    const open = vi.fn();
    const directory = new FakeDirectory(() =>
        options.directory === undefined ? [{ ...ZOSMA, population: 23 }] : options.directory,
    );
    options.before?.(directory);
    const load = directory.load;
    await TestBed.configureTestingModule({
        imports: [ZosmaRowComponent],
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: WorldDirectoryService, useValue: directory },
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
    return { fixture, root, session, open, load, directory, settle, status, button, population, watch, stopWatching, stats };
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

    it('shows rescue teams and players playing now as two stats, never "trainers"', async () => {
        const { stats, root } = await setup();
        expect(stats()).toEqual([
            'population.rescueTeams.other {"count":"1,234"}',
            'population.playingNow.other {"count":"37"}',
        ]);
        expect(root.querySelector('.stats')!.getAttribute('aria-label')).toBe('story.zosma.row.stats');
    });

    it('says under the counts how to meet anyone, and not once you are in a world (owner 2026-12-02)', async () => {
        const { root, session, settle } = await setup();
        expect(root.querySelector('.solo-hint')?.textContent?.trim()).toBe('population.soloHint');
        session.worldState.set({ state: 'in' });
        session.worldId.set('zosma');
        await settle();
        expect(root.querySelector('.solo-hint')).toBeNull();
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

    it('glosses the name as the shared town where players meet, and has no explainer left', async () => {
        const { root, session, settle } = await setup({ signedIn: false });
        const head = () => root.querySelector('.head')?.textContent?.replace(/\s+/g, ' ').trim();
        expect(head()).toBe('Zosma story.zosma.row.gloss');
        expect(root.querySelector('details')).toBeNull();
        session.worldState.set({ state: 'in' });
        await settle();
        expect(head()).toBe('Zosma story.zosma.row.gloss');
    });

    it('says the count in one phrase to a screen reader, and hides the drawn parts from it', async () => {
        const { root } = await setup();
        const count = root.querySelector('.status .count')!;
        expect(count.querySelector('.sr-only')?.textContent?.trim()).toBe(
            'story.zosma.row.count-aria.other {"count":"23","capacity":"50","world":"Zosma"}',
        );
        expect(count.querySelector('.shown')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('mutes an empty world and marks a full one Full', async () => {
        const { root, session, settle } = await setup({ directory: [{ ...CHERTAN, population: 0 }] });
        const count = () => root.querySelector('.status .count')!;
        expect(count().classList).toContain('empty');
        expect(count().querySelector('.number')?.textContent?.trim()).toBe('0');

        session.worldState.set({ state: 'in' });
        session.worldId.set('chertan');
        session.worldRoster.set(Array.from({ length: 50 }, () => ({})));
        await settle();
        expect(count().classList).toContain('full');
        expect(count().querySelector('.cap')?.textContent?.trim()).toBe(
            'story.zosma.row.full-tag {"count":"50","capacity":"50","world":"Chertan"}',
        );
        expect(count().querySelector('.sr-only')?.textContent?.trim()).toBe(
            'story.zosma.row.count-aria-full {"count":"50","capacity":"50","world":"Chertan"}',
        );
    });

    it('shows "In Zosma: 23 of 50", never a bare fraction nor "online", and joins the world auto would pick', async () => {
        const { session, settle, status, button, root } = await setup();
        const shown = root.querySelector('.status .count .shown')!;
        const params = '{"count":"23","capacity":"50","world":"Zosma"}';
        expect(shown.textContent?.replace(/\s+/g, ' ').trim()).toBe(
            `story.zosma.row.in-world ${params} 23 story.zosma.row.capacity ${params}`,
        );
        expect(root.querySelector('.status .count')!.classList).not.toContain('empty');
        expect(status()).not.toContain('/');
        button('join')!.click();
        await settle();
        expect(session.joinWorld).toHaveBeenCalledWith('auto');
        expect(status()).toContain('story.zosma.row.connecting');
    });

    it('offers the roster and Leave once in, and the roster is the host’s to open', async () => {
        const { fixture, session, settle, status, button, root } = await setup();
        const requested = vi.fn();
        fixture.componentInstance.rosterRequested.subscribe(requested);
        session.worldState.set({ state: 'in' });
        session.worldId.set('zosma');
        session.worldRoster.set([{}, {}]);
        await settle();
        expect(status()).toContain('story.zosma.row.you-are-in');
        expect(root.querySelector('.status .count .number')?.textContent?.trim()).toBe('2');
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
        expect(next.querySelector('.count .where')?.textContent).toContain('"world":"Chertan"');
        expect(next.querySelector('.count .number')?.textContent?.trim()).toBe('4');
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

    it('says the world is restarting while the relay restarts, with Cancel (owner 2026-12-02)', async () => {
        const { session, settle, status, button } = await setup();
        session.worldState.set({ state: 'connecting', restarting: true });
        await settle();
        expect(status()).toBe('story.zosma.row.restarting {"world":"Zosma"}');
        expect(status()).not.toContain('unavailable');
        button('leave')!.click();
        expect(session.leaveWorld).toHaveBeenCalled();
    });

    it('keeps the count through a failed load, marked as maybe out of date', async () => {
        const { directory, settle, root, button } = await setup();
        expect(root.querySelector('.stale')).toBeNull();
        directory.stale.set(true);
        await settle();
        expect(root.querySelector('.status .count .number')?.textContent?.trim()).toBe('23');
        expect(root.querySelector('.status .stale')?.textContent?.trim()).toBe('story.zosma.row.stale');
        expect(button('join')).not.toBeNull();
    });

    it('says unavailable when the directory failed with nothing recent, and Try again asks again', async () => {
        const { status, button, session } = await setup({ directory: null });
        expect(status()).toBe('story.zosma.row.unavailable {"world":"Zosma"}');
        button('join')!.click();
        expect(session.joinWorld).toHaveBeenCalledWith('auto');
    });

    it('reads a failure from before this dialog as not asked yet, until its own load answers', async () => {
        let answer: (worlds: WorldDirectory | null) => void = () => undefined;
        const { status, root, directory, settle } = await setup({
            before: fake => {
                fake.load.mockImplementation(
                    () => new Promise<WorldDirectory | null>(resolve => { answer = resolve; }),
                );
            },
        });
        expect(directory.worlds()).toBeNull();
        expect(status()).not.toContain('unavailable');
        expect(root.querySelector('button.join')).not.toBeNull();
        answer(null);
        await settle();
        expect(status()).toContain('story.zosma.row.unavailable');
    });

    it('comes back by itself when the service re-checks and the directory answers', async () => {
        const { status, directory, settle, root } = await setup({ directory: null });
        expect(status()).toContain('story.zosma.row.unavailable');
        directory.worlds.set([{ ...ZOSMA, population: 7 }]);
        await settle();
        expect(root.querySelector('.status .count .number')?.textContent?.trim()).toBe('7');
    });
});
