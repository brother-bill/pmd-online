import { TestBed } from '@angular/core/testing';
import { from } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';

import { BALANCE } from '../../../shared/config/balance.config';
import { getFurniturePiece } from '../../../shared/config/furniture-registry';
import { FISHING_JUNK } from '../../../shared/config/fishing/fishing.config';
import type { FishingCatch } from '../lib/fishing-roll';
import { rankForRp } from '../../dungeon/lib/progression';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { SaveService } from '../../../core/services/save/save.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { FishingService } from './fishing.service';
import { RegistryService } from '../../../core/services/registry/registry.service';
import { esInstant } from '../../../../testing/es-pack';

/**
 * "The catch message plays, the item is nowhere" (owner, 2026-09-23).
 *
 * Every item the pond can hand over, landed through the REAL save and grant
 * services over the in-memory database, and then looked for where a player
 * would look: the bag, Kangaskhan Storage, or the pond's "Whiscash is
 * holding it" list. `reload()` rebuilds every service over the same rows,
 * which is what a page reload does.
 *
 * What this reproduced before the fix, case by case:
 * - a berry on a full bag, panel dismissed: in neither place, not owed.
 * - a berry on a full 99-stack: the same.
 * - a piece on a bag full by SLOTS but short on distinct rows: owed, with
 *   the storeroom empty — the grant planner counted rows, the bag counted
 *   slots, and the planner chose a bag that refused it.
 * - an owed piece after a slot was freed: still owed until a hub visit.
 */

/** Rank 1 (0 RP): the smallest bag and storeroom. */
const TIER1 = rankForRp(0);

const fill = (n: number, prefix: string, qty = 1) =>
    Array.from({ length: n }, (_, i) => ({ itemId: `${prefix}_${i}`, qty }));

interface Seams {
    pendingCatch: FishingCatch | null;
    resolveLanding(): Promise<void>;
}

interface Seed {
    bag?: Record<string, unknown>[];
    storage?: Record<string, unknown>[];
}

function setup(seed: Seed = {}, answers: unknown[] = [], instant: typeof esInstant = key => key) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: seed.bag ?? [],
        storage: seed.storage ?? [],
    });
    /** Every make-room panel opened, with what it offered. */
    const opened: { incoming: { itemId: string }[] }[] = [];
    const build = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: fake.service },
                { provide: TranslationService, useValue: { instant } },
                {
                    provide: DialogService,
                    useValue: {
                        open: (_component: unknown, config: { data: (typeof opened)[number] }) => {
                            opened.push(config.data);
                            return { closed: from(Promise.resolve(answers.shift())) };
                        },
                    },
                },
                {
                    provide: ProgressService,
                    useValue: {
                        whenLoaded: async () => undefined,
                        isCleared: () => false,
                        clearedIds: () => new Set<string>(),
                    },
                },
                {
                    provide: StoryStateService,
                    useValue: { hasBeat: async () => false, markBeat: async () => undefined },
                },
                { provide: PartySessionService, useValue: { updateLocalStatus: () => undefined } },
                { provide: RegistryService, useValue: { release: async () => undefined } },
            ],
        });
        const fishing = TestBed.inject(FishingService);
        return {
            fishing,
            save: TestBed.inject(SaveService),
            grants: TestBed.inject(ItemGrantService),
            opened,
            reload: build,
            async land(caught: FishingCatch): Promise<void> {
                const seams = fishing as unknown as Seams;
                seams.pendingCatch = caught;
                await seams.resolveLanding();
            },
            /** Where one item is right now, as the player could find it. */
            async where(itemId: string) {
                return {
                    bag: (await this.save.getBag()).find(r => r.itemId === itemId)?.qty ?? 0,
                    storage: (await this.save.getStorage()).find(r => r.itemId === itemId)?.qty ?? 0,
                    held: (await fishing.heldForYou())
                        .filter(h => h.itemId === itemId)
                        .reduce((sum, h) => sum + h.qty, 0),
                };
            },
        };
    };
    return build();
}

const BERRY = FISHING_JUNK.find(j => j.kind === 'berry')!;
const PIECE = FISHING_JUNK.find(j => j.kind === 'furniture')!;
const PIECE_ID = PIECE.furnitureId!;
const berry = (itemId = 'pecha_berry'): FishingCatch => ({ kind: 'junk', junk: BERRY, berryItemId: itemId });
const piece: FishingCatch = { kind: 'junk', junk: PIECE, berryItemId: null };

/**
 * Bag and the storage limits a catch can reach at their cap (doc 57):
 * Kangaskhan's with Power Bands, each a space since they do not stack (a
 * pile of berries is one stack, 2026-12-06), home storage's — where a
 * furniture piece goes — with 500 Hammers, a tool being one stack a piece.
 * (Wood would not do it: materials have their own shelf, §7.)
 */
const FULL: Seed = {
    bag: fill(TIER1.bagSlots, 'filler'),
    storage: [
        { itemId: 'power_band', qty: TIER1.storageCap },
        { itemId: 'hammer', qty: BALANCE.homeStorageStacksByTier[0] },
    ],
};

describe('Fishing — every item catch lands somewhere the player can see', () => {
    describe('a berry', () => {
        it('with room goes in the bag, and the card says so only after the write', async () => {
            const h = setup();
            await h.land(berry());
            expect(await h.where('pecha_berry')).toEqual({ bag: 1, storage: 0, held: 0 });
            expect(h.fishing.lastCatch()?.landedIn).toBe('bag');
            expect(h.fishing.messages()).toEqual([BERRY.nameKey]);
            // A reload keeps it.
            expect(await h.reload().where('pecha_berry')).toEqual({ bag: 1, storage: 0, held: 0 });
        });

        it('on a full bag goes to storage — no panel mid-cast', async () => {
            const h = setup({ bag: fill(TIER1.bagSlots, 'filler') });
            await h.land(berry());
            expect(await h.where('pecha_berry')).toEqual({ bag: 0, storage: 1, held: 0 });
            expect(h.fishing.lastCatch()?.landedIn).toBe('storage');
            expect(h.fishing.messages()).toEqual(['story.fishing.junk.berryStored']);
            expect(h.opened).toEqual([]);
        });

        it('on a full 99-stack of itself counts the slot it needs', async () => {
            const h = setup({
                bag: [...fill(TIER1.bagSlots - 1, 'filler'), { itemId: 'pecha_berry', qty: BALANCE.itemStackCap }],
            });
            await h.land(berry());
            expect(await h.where('pecha_berry')).toEqual({
                bag: BALANCE.itemStackCap,
                storage: 1,
                held: 0,
            });
        });

        it('with nowhere to go is HELD — owed, named, survives a reload', async () => {
            const h = setup(FULL);
            await h.land(berry());
            expect(h.fishing.lastCatch()?.landedIn).toBe('held');
            expect(h.fishing.messages()).toEqual(['story.fishing.junk.held']);
            const reloaded = h.reload();
            expect(await reloaded.where('pecha_berry')).toEqual({ bag: 0, storage: 0, held: 1 });
        });
    });

    describe('a furniture piece', () => {
        it('goes to home storage even with room in the bag (doc 53 §1.5)', async () => {
            const h = setup();
            await h.land(piece);
            expect(await h.where(PIECE_ID)).toEqual({ bag: 0, storage: 1, held: 0 });
            expect(h.fishing.lastCatch()?.landedIn).toBe('storage');
            expect(h.fishing.messages()).toEqual(['story.fishing.junk.furniture.stored']);
            expect(await h.reload().where(PIECE_ID)).toEqual({ bag: 0, storage: 1, held: 0 });
        });

        it('with home storage full goes in the bag, not owed', async () => {
            const h = setup({ storage: FULL.storage });
            await h.land(piece);
            expect(await h.where(PIECE_ID)).toEqual({ bag: 1, storage: 0, held: 0 });
            expect(h.fishing.lastCatch()?.landedIn).toBe('bag');
            expect(h.fishing.messages()).toEqual([PIECE.nameKey]);
        });

        it('with a full bag AND storeroom is held, and a freed slot delivers it', async () => {
            const h = setup(FULL);
            await h.land(piece);
            expect(h.fishing.lastCatch()?.landedIn).toBe('held');
            expect(h.fishing.messages()).toEqual(['story.fishing.junk.held']);

            const reloaded = h.reload();
            expect(await reloaded.where(PIECE_ID)).toEqual({ bag: 0, storage: 0, held: 1 });
            // The storage counter's drain after a deposit — no pond visit.
            await reloaded.save.removeFromBag('filler_0', 1);
            const delivered = await reloaded.grants.drain();
            expect(delivered.map(d => [d.itemId, d.destination])).toEqual([[PIECE_ID, 'bag']]);
            expect(await reloaded.where(PIECE_ID)).toEqual({ bag: 1, storage: 0, held: 0 });
        });

        it('a duplicate is traded for pearls and hands over no second copy', async () => {
            const h = setup();
            await h.land(piece);
            await h.land(piece);
            expect(await h.where(PIECE_ID)).toEqual({ bag: 0, storage: 1, held: 0 });
            expect(h.fishing.messages()).toEqual(['story.fishing.junk.furniture.stored', 'story.fishing.junk.furnitureDup']);
            expect((await h.save.getProfile()).money).toBe(BALANCE.fishPearlMoney);
        });
    });

    describe('leaving the pond', () => {
        it('delivers a held catch on the way out if room appeared meanwhile', async () => {
            const h = setup(FULL);
            await h.land(berry());
            expect(h.opened).toEqual([]);
            await h.save.removeFromBag('filler_3', 1);
            // leave's drain places it silently — the panel is only for what
            // is still homeless.
            await h.fishing.leave();
            expect(h.fishing.active()).toBe(false);
            expect(h.opened).toEqual([]);
            expect(await h.where('pecha_berry')).toEqual({ bag: 1, storage: 0, held: 0 });
        });

        it('a dismissed panel leaves the catch held, never written off', async () => {
            const h = setup(FULL, [undefined]);
            await h.land(piece);
            await h.fishing.leave();
            expect(h.opened).toHaveLength(1);
            expect(h.opened[0].incoming.map(i => i.itemId)).toEqual([PIECE_ID]);
            expect(await h.reload().where(PIECE_ID)).toEqual({ bag: 0, storage: 0, held: 1 });
        });

        it('asks nothing when nothing was held', async () => {
            const h = setup();
            await h.land(berry());
            await h.fishing.leave();
            expect(h.opened).toEqual([]);
        });
    });
});

/**
 * Keep or let it go (Discord 2026-12-08: every pond catch asked the square
 * for a camp). Through the real save: a released catch is off the roster, so
 * it is nobody the camp plea can find.
 */
describe('Fishing — a Pokémon catch can be let go', () => {
    const magikarp: FishingCatch = {
        kind: 'pokemon',
        entry: { species: 'Magikarp', dexNo: 129, bst: 200, baseSizeCm: 90, stage: 'basic', opensAtLevel: 0 },
        tier: 'common',
        shiny: false,
        sizeCm: 95,
        isContest: false,
    };

    it('lets it go off the roster, and keeps one that was kept', async () => {
        const pond = setup();
        await pond.land(magikarp);
        expect(pond.fishing.lastCatch()?.choice).toBe('open');
        expect((await pond.save.getRoster()).map(r => r.species)).toEqual(['Magikarp']);

        expect(await pond.fishing.releaseCatch()).toBe(true);
        expect(await pond.save.getRoster()).toEqual([]);

        await pond.land(magikarp);
        expect(pond.fishing.keepCatch()).toBe(true);
        pond.fishing.end();
        expect((await pond.save.getRoster()).map(r => r.species)).toEqual(['Magikarp']);
    });

    describe('in Spanish, every name is the Spanish one (#7288)', () => {
        const MATERIAL = FISHING_JUNK.find(j => j.kind === 'material')!;

        it('a berry, on the card and in the log', async () => {
            const h = setup({}, [], esInstant);
            await h.land(berry());
            expect(h.fishing.lastCatch()?.label).toBe('Baya Meloc');
            expect(h.fishing.messages()).toEqual(['¡Has pescado: Baya Meloc! Va a la bolsa.']);
        });

        it('a crafting material, on the card and in the log', async () => {
            const h = setup({}, [], esInstant);
            await h.land({ kind: 'junk', junk: MATERIAL, berryItemId: 'wood' });
            expect(h.fishing.lastCatch()?.label).toBe(`Madera ×${MATERIAL.qty}`);
            expect(h.fishing.messages()[0]).toContain(`Madera ×${MATERIAL.qty}`);
        });

        it('a furniture piece, on the card and in the log', async () => {
            const name = esInstant(getFurniturePiece(PIECE_ID)!.nameKey);
            const h = setup({}, [], esInstant);
            await h.land(piece);
            expect(h.fishing.lastCatch()?.label).toBe(name);
            expect(h.fishing.messages()[0]).toContain(name);
        });

        it('what Whiscash is holding', async () => {
            const h = setup(FULL, [], esInstant);
            await h.land(berry());
            expect((await h.fishing.heldForYou()).map(row => row.name)).toEqual(['Baya Meloc']);
        });
    });
});
