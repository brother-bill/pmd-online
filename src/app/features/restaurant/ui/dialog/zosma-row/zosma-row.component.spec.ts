import { onTestFinished } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { WorldDirectory } from '@singularity/pmd-contracts';
import { environment } from '../../../../../../environments/environment';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import {
    PartySessionService,
    type WorldMove,
    type WorldSessionState,
} from '../../../../multiplayer/services/party-session.service';
import { WorldDirectoryService } from '../../../../multiplayer/services/world-directory.service';
import type { PartyWorld } from '../../../../multiplayer/lib/party-world';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { OnlineConsentService } from '../../../../online-consent/services/online-consent.service';
import { PopulationService } from '../../../../multiplayer/services/population.service';
import type { Population } from '../../../../../shared/lib/population/population';
import { SignInDialogComponent } from '../../../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { PageOwnerService } from '../../../../../core/services/input/page-owner.service';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { ZosmaRowComponent } from './zosma-row.component';

/**
 * The Zosma row as a player meets it: what a press does in each face. The
 * faces themselves are `zosma-row-view.spec.ts`.
 *
 * `environment` is one object for every spec in the worker (`isolate:
 * false`), so the URL set here is put back after each test.
 */

/** Full, as the relay sends a full world: `open: false` at the cap. */
const ZOSMA = { id: 'zosma', name: 'Zosma', population: 50, capacity: 50, open: false };
const CHERTAN = { id: 'chertan', name: 'Chertan', population: 4, capacity: 50, open: true };

class FakeSession {
    readonly worldState = signal<WorldSessionState>({ state: 'off' });
    readonly worldId = signal<string | null>(null);
    readonly worldRoster = signal<unknown[]>([]);
    readonly partyWorld = signal<PartyWorld | null>(null);
    readonly worldMove = signal<WorldMove | null>(null);
    joinWorld = vi.fn((world: string) => {
        this.worldState.set({ state: 'connecting' });
        return world !== '';
    });
    /** As the real one: the world held stays `in` while the new one connects beside it. */
    moveWorld = vi.fn((world: string) => {
        this.worldMove.set({ to: world, state: 'moving' });
        return true;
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
        /** What the online-play gate answers when it has to ask; left out, nothing is asked. */
        consent?: boolean;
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
        options.directory === undefined ? [{ ...ZOSMA, population: 23, open: true }] : options.directory,
    );
    options.before?.(directory);
    const load = directory.load;
    const consent = { allowedNow: () => options.consent === undefined, gate: vi.fn(async () => options.consent ?? true) };
    await TestBed.configureTestingModule({
        imports: [ZosmaRowComponent],
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: WorldDirectoryService, useValue: directory },
            { provide: PmdAuthService, useValue: { isSignedIn: signal(options.signedIn ?? true) } },
            { provide: OnlineConsentService, useValue: consent },
            { provide: DialogService, useValue: { open, walkFocus: vi.fn() } },
            { provide: PageOwnerService, useValue: { register: () => () => undefined } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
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
    /** A world's entry in the list. */
    const entry = (id: string) => root.querySelector<HTMLElement>(`.lobby li[data-world="${id}"]`);
    return { fixture, root, session, open, load, directory, settle, status, button, population, watch, stopWatching, stats, entry, consent };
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
        const { entry } = await setup();
        const count = entry('zosma')!.querySelector('.count')!;
        expect(count.querySelector('.sr-only')?.textContent?.trim()).toBe(
            'story.zosma.row.count-aria.other {"count":"23","capacity":"50","world":"Zosma"}',
        );
        expect(count.querySelector('.shown')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('mutes an empty world and marks a full one Full', async () => {
        const { root, session, settle, entry } = await setup({ directory: [{ ...CHERTAN, population: 0 }] });
        const empty = entry('chertan')!.querySelector('.count')!;
        expect(empty.classList).toContain('empty');
        expect(empty.querySelector('.number')?.textContent?.trim()).toBe('0');
        const count = () => root.querySelector('.status .count')!;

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

    it('opens no world when the online-play notice is declined, and joins once it is accepted', async () => {
        const declined = await setup({ consent: false });
        declined.entry('zosma')!.querySelector<HTMLButtonElement>('button.join')!.click();
        await declined.settle();
        expect(declined.consent.gate).toHaveBeenCalledTimes(1);
        expect(declined.session.joinWorld).not.toHaveBeenCalled();
        TestBed.resetTestingModule();

        const accepted = await setup({ consent: true });
        accepted.entry('zosma')!.querySelector<HTMLButtonElement>('button.join')!.click();
        await accepted.settle();
        expect(accepted.consent.gate).toHaveBeenCalledTimes(1);
        expect(accepted.session.joinWorld).toHaveBeenCalledWith('zosma');
    });

    it('shows "In Zosma: 23 of 50", never a bare fraction nor "online", and joins it by name', async () => {
        const { session, settle, status, entry } = await setup();
        const zosma = entry('zosma')!;
        const shown = zosma.querySelector('.count .shown')!;
        const params = '{"count":"23","capacity":"50","world":"Zosma"}';
        expect(shown.textContent?.replace(/\s+/g, ' ').trim()).toBe(
            `story.zosma.row.in-world ${params} 23 story.zosma.row.capacity ${params}`,
        );
        expect(zosma.querySelector('.count')!.classList).not.toContain('empty');
        expect(zosma.textContent).not.toContain('/');
        zosma.querySelector<HTMLButtonElement>('button.join')!.click();
        await settle();
        expect(session.joinWorld).toHaveBeenCalledWith('zosma');
        expect(status()).toContain('story.zosma.row.connecting');
    });

    it('offers the head Join, for the world auto picks, only before the directory answers', async () => {
        let answer: (worlds: WorldDirectory | null) => void = () => undefined;
        const { root, settle, session } = await setup({
            before: fake => {
                fake.load.mockImplementation(
                    () =>
                        new Promise<WorldDirectory | null>(resolve => {
                            answer = worlds => {
                                fake.worlds.set(worlds);
                                resolve(worlds);
                            };
                        }),
                );
            },
        });
        const headJoin = () => root.querySelector<HTMLButtonElement>('.actions button.join');
        expect(root.querySelector('.lobby')).toBeNull();
        headJoin()!.click();
        expect(session.joinWorld).toHaveBeenCalledWith('auto');
        session.worldState.set({ state: 'off' });
        await settle();
        answer([{ ...ZOSMA, population: 23, open: true }]);
        await settle();
        expect(headJoin()).toBeNull();
        expect(root.querySelectorAll('button.join')).toHaveLength(1);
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

    it('when full, lists the next world in the lobby and joins it by name; the full one says so', async () => {
        const { session, settle, status, root, load } = await setup({ directory: [ZOSMA, CHERTAN] });
        session.worldState.set({ state: 'refused', reason: 'full' });
        await settle();
        // Refreshed on the refusal: the next world's count is today's.
        expect(load).toHaveBeenCalledTimes(2);
        expect(status()).toBe('story.zosma.row.full {"world":"Zosma"}');
        // The list stands in for the next world's row, the full one kept and marked.
        expect(root.querySelector('.next')).toBeNull();
        expect(root.querySelector('.lobby li[data-world="zosma"] button.full')).not.toBeNull();
        const chertan = root.querySelector('.lobby li[data-world="chertan"]')!;
        expect(chertan.classList).toContain('recommended');
        expect(chertan.querySelector('.count .where')?.textContent).toContain('"world":"Chertan"');
        expect(chertan.querySelector('.count .number')?.textContent?.trim()).toBe('4');
        chertan.querySelector<HTMLButtonElement>('button.join')!.click();
        expect(session.joinWorld).toHaveBeenCalledWith('chertan');
    });

    describe('the list of worlds (owner 2026-12-09)', () => {
        const DENEBOLA = { id: 'denebola', name: 'Denebola', population: 0, capacity: 50, open: true };
        const ALGIEBA = { id: 'algieba', name: 'Algieba', population: 3, capacity: 50, open: false };
        const entry = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`.lobby li[data-world="${id}"]`);
        const worldButtons = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLButtonElement>('.lobby li button'));

        it('lists one world on its own, its entry the one Join', async () => {
            const { root } = await setup();
            expect(Array.from(root.querySelectorAll('.lobby li'), li => li.getAttribute('data-world'))).toEqual(['zosma']);
            expect(root.querySelectorAll('button.join')).toHaveLength(1);
            expect(entry(root, 'zosma')!.classList).toContain('recommended');
            expect(entry(root, 'zosma')!.querySelector('.recommended-tag')?.textContent?.trim()).toBe(
                'story.zosma.lobby.recommended',
            );
        });

        it('lists every world, full and closed included, a labeled list in the directory’s order', async () => {
            const { root } = await setup({ directory: [ZOSMA, CHERTAN, DENEBOLA, ALGIEBA] });
            const list = root.querySelector('.lobby ul')!;
            const head = root.querySelector('.lobby .lobby-head')!;
            expect(head.textContent?.trim()).toBe('story.zosma.lobby.heading');
            expect(list.getAttribute('role')).toBe('list');
            expect(list.getAttribute('aria-labelledby')).toBe(head.id);
            expect(Array.from(list.querySelectorAll('li'), li => li.getAttribute('data-world'))).toEqual([
                'zosma', 'chertan', 'denebola', 'algieba',
            ]);
            expect(Array.from(list.querySelectorAll('li'), li => li.getAttribute('aria-posinset'))).toEqual(['1', '2', '3', '4']);
            const zosma = entry(root, 'zosma')!;
            expect(zosma.querySelector('.count')!.classList).toContain('full');
            expect(zosma.querySelector('.count .sr-only')?.textContent?.trim()).toBe(
                'story.zosma.row.count-aria-full {"count":"50","capacity":"50","world":"Zosma"}',
            );
            expect(entry(root, 'chertan')!.querySelector('.count .sr-only')?.textContent?.trim()).toBe(
                'story.zosma.row.count-aria.other {"count":"4","capacity":"50","world":"Chertan"}',
            );
            expect(entry(root, 'chertan')!.textContent).not.toContain('/');
        });

        it('has exactly one Join per world, and only the recommended one marked', async () => {
            const { root } = await setup({ directory: [{ ...ZOSMA, population: 23, open: true }, CHERTAN] });
            expect(Array.from(root.querySelectorAll('button.join'), b => b.closest('li')?.getAttribute('data-world'))).toEqual([
                'zosma', 'chertan',
            ]);
            expect(root.querySelectorAll('.recommended')).toHaveLength(1);
            expect(entry(root, 'zosma')!.classList).toContain('recommended');
            expect(root.querySelector('.actions button.join')).toBeNull();
        });

        it('says Full and Closed in words on buttons that stay reachable and do nothing', async () => {
            const { root, session } = await setup({ directory: [ZOSMA, CHERTAN, ALGIEBA] });
            const full = entry(root, 'zosma')!.querySelector<HTMLButtonElement>('button.full')!;
            const closed = entry(root, 'algieba')!.querySelector<HTMLButtonElement>('button.closed')!;
            expect(full.querySelector('.action')?.textContent?.trim()).toBe('story.zosma.lobby.full');
            expect(closed.querySelector('.action')?.textContent?.trim()).toBe('story.zosma.lobby.closed');
            for (const button of [full, closed]) {
                expect(button.getAttribute('aria-disabled')).toBe('true');
                expect(button.disabled).toBe(false);
                expect(button.hasAttribute('libgamebtn')).toBe(true);
                button.click();
            }
            expect(session.joinWorld).not.toHaveBeenCalled();
            expect(entry(root, 'chertan')!.querySelector('button')!.hasAttribute('aria-disabled')).toBe(false);
        });

        it('marks the world the player is in, and switches to another without touching the party', async () => {
            const { root, session, settle, status } = await setup({ directory: [{ ...ZOSMA, population: 23, open: true }, CHERTAN] });
            session.worldState.set({ state: 'in' });
            session.worldId.set('zosma');
            session.worldRoster.set(Array.from({ length: 23 }, () => ({})));
            await settle();
            const zosma = entry(root, 'zosma')!;
            expect(zosma.classList).toContain('here');
            const here = zosma.querySelector<HTMLButtonElement>('button.here-btn')!;
            expect(here.querySelector('.action')?.textContent?.trim()).toBe('story.zosma.lobby.here');
            expect(here.getAttribute('aria-disabled')).toBe('true');
            here.click();
            expect(session.joinWorld).not.toHaveBeenCalled();
            expect(root.querySelector('.recommended')).toBeNull();
            const toChertan = entry(root, 'chertan')!.querySelector<HTMLButtonElement>('button.switch')!;
            expect(toChertan.querySelector('.action')?.textContent?.trim()).toBe('story.zosma.lobby.switch {"world":"Chertan"}');
            toChertan.click();
            await settle();
            // One call: `moveWorld` opens the named one beside the world held,
            // which it keeps until the new one welcomes. Never `leaveWorld`,
            // which forgets it, nor `joinWorld`, which drops it first.
            expect(session.moveWorld).toHaveBeenCalledWith('chertan');
            expect(session.joinWorld).not.toHaveBeenCalled();
            expect(session.leaveWorld).not.toHaveBeenCalled();
            expect(status()).toContain('story.zosma.row.moving {"world":"Chertan"}');
        });

        describe('the party’s world (doc 50 §7a.2, #6464)', () => {
            const inZosma = async (
                row: Awaited<ReturnType<typeof setup>>,
                partyWorld: PartyWorld | null = { worldId: 'chertan', members: 2 },
            ) => {
                row.session.worldState.set({ state: 'in' });
                row.session.worldId.set('zosma');
                row.session.worldRoster.set(Array.from({ length: 23 }, () => ({})));
                row.session.partyWorld.set(partyWorld);
                await row.settle();
            };
            const directory = [{ ...ZOSMA, population: 23, open: true }, CHERTAN];

            it('says on its entry, in words, how many of the party are there', async () => {
                const row = await setup({ directory });
                row.session.partyWorld.set({ worldId: 'chertan', members: 2 });
                await row.settle();
                const tag = entry(row.root, 'chertan')!.querySelector('.party-tag');
                expect(tag?.textContent?.trim()).toBe('story.zosma.lobby.party {"count":2}');
                // Inside the button, so it is part of what a screen reader hears for the world.
                expect(tag!.closest('button')).not.toBeNull();
                expect(entry(row.root, 'zosma')!.querySelector('.party-tag')).toBeNull();
            });

            it('recommends the party’s world outside a world, and its Join joins it by id', async () => {
                const row = await setup({ directory });
                row.session.partyWorld.set({ worldId: 'chertan', members: 2 });
                await row.settle();
                expect(Array.from(row.root.querySelectorAll('.lobby li.recommended'), li => li.getAttribute('data-world'))).toEqual([
                    'chertan',
                ]);
                entry(row.root, 'chertan')!.querySelector<HTMLButtonElement>('button.join')!.click();
                await row.settle();
                expect(row.session.joinWorld).toHaveBeenCalledWith('chertan');
            });

            it('offers Move from another world, which calls moveWorld and never leaves first', async () => {
                const row = await setup({ directory });
                await inZosma(row);
                expect(row.root.querySelector('.party-world')?.textContent?.trim()).toBe(
                    'story.zosma.row.party-in {"world":"Chertan"}',
                );
                const move = row.button('move')!;
                expect(move.hasAttribute('libgamebtn')).toBe(true);
                expect(move.closest('.actions')).not.toBeNull();
                expect(move.textContent?.trim()).toBe('story.zosma.row.move {"world":"Chertan"}');
                move.click();
                await row.settle();
                expect(row.session.moveWorld).toHaveBeenCalledWith('chertan');
                expect(row.session.joinWorld).not.toHaveBeenCalled();
                expect(row.session.leaveWorld).not.toHaveBeenCalled();
                // Under way: the live region says so, and the offer steps aside.
                expect(row.status()).toContain('story.zosma.row.moving {"world":"Chertan"}');
                expect(row.button('move')).toBeNull();
            });

            it('announces a refused move in the polite status region, still in the world we were in', async () => {
                const row = await setup({ directory });
                await inZosma(row);
                row.button('move')!.click();
                await row.settle();
                row.session.worldMove.set({ to: 'chertan', state: 'full' });
                await row.settle();
                const region = row.root.querySelector('.status')!;
                expect(region.getAttribute('role')).toBe('status');
                expect(region.querySelector('.move-note')?.textContent?.trim()).toBe(
                    'story.zosma.row.move-full {"world":"Chertan","here":"Zosma"}',
                );
                expect(row.status()).toContain('story.zosma.row.you-are-in');
                // Asked again on the refusal, so the offer reads today's counts.
                expect(row.load.mock.calls.length).toBeGreaterThan(1);
            });

            it('says the party’s world is full, with no Move, and offers nothing for our own world', async () => {
                const row = await setup({ directory: [{ ...ZOSMA, population: 23, open: true }, { ...CHERTAN, population: 50, open: false }] });
                await inZosma(row);
                expect(row.root.querySelector('.party-world')?.textContent?.trim()).toBe(
                    'story.zosma.row.party-full {"world":"Chertan"}',
                );
                expect(row.button('move')).toBeNull();
                row.session.partyWorld.set({ worldId: 'zosma', members: 3 });
                await row.settle();
                expect(row.root.querySelector('.party-world')).toBeNull();
                expect(row.button('move')).toBeNull();
            });

            it('moves only once the online-play gate lets it', async () => {
                const row = await setup({ directory, consent: false });
                await inZosma(row);
                row.button('move')!.click();
                await row.settle();
                expect(row.consent.gate).toHaveBeenCalledTimes(1);
                expect(row.session.moveWorld).not.toHaveBeenCalled();
            });
        });

        describe('by keyboard and pad (doc 86: one tab stop, arrows inside)', () => {
            const tabStops = (root: HTMLElement) =>
                worldButtons(root).filter(b => b.tabIndex === 0).map(b => b.closest('li')?.getAttribute('data-world'));
            const press = (key: string) => {
                const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
                document.activeElement!.dispatchEvent(event);
                return event;
            };
            const focused = () => document.activeElement?.closest('li')?.getAttribute('data-world');

            it('is one tab stop, resting on the recommended world', async () => {
                const { root, fixture } = await setup({ directory: [ZOSMA, CHERTAN, DENEBOLA, ALGIEBA] });
                document.body.appendChild(fixture.nativeElement);
                onTestFinished(() => fixture.nativeElement.remove());
                expect(tabStops(root)).toEqual(['chertan']);
                expect(root.querySelector('.lobby ul')!.getAttribute('data-pmd-arrow-owner')).toBe('');
            });

            it('walks Up and Down through every world, full and closed too, Home and End to the ends', async () => {
                const { root, fixture, settle, session } = await setup({ directory: [ZOSMA, CHERTAN, DENEBOLA, ALGIEBA] });
                document.body.appendChild(fixture.nativeElement);
                onTestFinished(() => fixture.nativeElement.remove());
                entry(root, 'chertan')!.querySelector('button')!.focus();
                const walk: (string | null | undefined)[] = [];
                for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'Home', 'ArrowUp', 'End']) {
                    expect(press(key).defaultPrevented).toBe(true);
                    await settle();
                    walk.push(focused());
                    // The tab stop moves with the cursor, so there is always exactly one.
                    expect(tabStops(root)).toEqual([focused()]);
                }
                // Down clamps at Algieba (closed) rather than wrapping; Up at Zosma (full).
                expect(walk).toEqual(['denebola', 'algieba', 'algieba', 'denebola', 'zosma', 'zosma', 'algieba']);
                expect(session.joinWorld).not.toHaveBeenCalled();
            });

            it('hands Left and Right on to the dialog’s walk, so a pad can leave the list', async () => {
                const { root, fixture } = await setup({ directory: [ZOSMA, CHERTAN] });
                document.body.appendChild(fixture.nativeElement);
                onTestFinished(() => fixture.nativeElement.remove());
                const dialogs = TestBed.inject(DialogService) as unknown as { walkFocus: ReturnType<typeof vi.fn> };
                entry(root, 'chertan')!.querySelector('button')!.focus();
                press('ArrowRight');
                expect(dialogs.walkFocus).toHaveBeenCalledWith(1);
            });

            it('leaves Enter and Space to the focused button, whose click joins only a world with room', async () => {
                const { root, fixture, session } = await setup({ directory: [ZOSMA, CHERTAN] });
                document.body.appendChild(fixture.nativeElement);
                onTestFinished(() => fixture.nativeElement.remove());
                entry(root, 'chertan')!.querySelector('button')!.focus();
                expect(press('Enter').defaultPrevented).toBe(false);
                expect(press(' ').defaultPrevented).toBe(false);
                // A browser turns them into a click on the native button.
                (document.activeElement as HTMLButtonElement).click();
                expect(session.joinWorld).toHaveBeenCalledWith('chertan');
            });

            it('does not move the player when a refresh moves the recommendation', async () => {
                const { root, fixture, settle, directory } = await setup({ directory: [{ ...ZOSMA, population: 23, open: true }, CHERTAN] });
                document.body.appendChild(fixture.nativeElement);
                onTestFinished(() => fixture.nativeElement.remove());
                expect(tabStops(root)).toEqual(['zosma']);
                entry(root, 'zosma')!.querySelector('button')!.focus();
                // Zosma fills while the player is on it: the cursor stays.
                directory.worlds.set([ZOSMA, CHERTAN]);
                await settle();
                expect(focused()).toBe('zosma');
                expect(tabStops(root)).toEqual(['zosma']);
                // Focus elsewhere, and the next refresh brings the tab stop to the recommended world.
                (document.activeElement as HTMLElement).blur();
                directory.worlds.set([ZOSMA, { ...CHERTAN, population: 5 }]);
                await settle();
                expect(tabStops(root)).toEqual(['chertan']);
            });
        });

        it('asks the directory again while the row is up, and stops when it goes', async () => {
            vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
            onTestFinished(() => {
                vi.useRealTimers();
            });
            let directory: WorldDirectory = [{ ...ZOSMA, population: 49, open: true }];
            const { root, load, settle, fixture } = await setup({ before: fake => {
                fake.load.mockImplementation(async () => {
                    fake.worlds.set(directory);
                    return directory;
                });
            } });
            const calls = load.mock.calls.length;
            expect(entry(root, 'chertan')).toBeNull();
            // Zosma fills and Chertan opens while the dialog is open.
            directory = [ZOSMA, CHERTAN];
            vi.advanceTimersByTime(BALANCE.worldAvailability.lobbyRefreshMs);
            await settle();
            expect(load).toHaveBeenCalledTimes(calls + 1);
            expect(entry(root, 'chertan')).not.toBeNull();
            expect(entry(root, 'zosma')!.querySelector('button.full')).not.toBeNull();
            fixture.destroy();
            vi.advanceTimersByTime(BALANCE.worldAvailability.lobbyRefreshMs * 3);
            expect(load).toHaveBeenCalledTimes(calls + 1);
        });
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
        const { directory, settle, root, button, entry } = await setup();
        expect(root.querySelector('.stale')).toBeNull();
        directory.stale.set(true);
        await settle();
        expect(entry('zosma')!.querySelector('.count .number')?.textContent?.trim()).toBe('23');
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
        const { status, directory, settle, entry } = await setup({ directory: null });
        expect(status()).toContain('story.zosma.row.unavailable');
        directory.worlds.set([{ ...ZOSMA, population: 7, open: true }]);
        await settle();
        expect(entry('zosma')!.querySelector('.count .number')?.textContent?.trim()).toBe('7');
    });
});
