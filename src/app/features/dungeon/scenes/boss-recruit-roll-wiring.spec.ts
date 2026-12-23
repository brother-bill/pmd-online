import { afterEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';

import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { bossRecruitChance, bossRecruitRoll } from '../lib/progression';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDefaultMoveset } from '../lib/turn-system';
import type { PrizeToHold } from '../../../shared/lib/registry/registry-types';

/**
 * The boss revisit offer is rolled from the shared run seed (#1958) — the
 * wiring half of `bossRecruitRoll`'s spec in `recruitment.spec.ts`, driven
 * through the prototype over a stand-in as `run-entrants-wiring.spec.ts`
 * does. Two clients of one party run the same clear: the host and a peer,
 * each with its own save, the same run seed and the same dungeon. Whether
 * the boss asks to join must come out the same on both screens.
 */

const DEF = { id: 'tiny-woods', boss: { species: 'skarmory' } } as unknown as DungeonDef;

function client(selfId: string, runSeed: number, heldItem = '') {
    const offers: string[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            trans: { instant: (key: string) => key },
        // A party of two in the run: the other member's presence says dungeon.
        session: { selfId, isActive: () => true, peers: () => [{ peerId: selfId === 'host' ? 'peer' : 'host', location: 'dungeon' }] },
        run: { runSeed: () => runSeed, bossLevel: () => 20 },
        saveService: {
            hasBossRecruit: async () => false,
            getProfile: async () => ({ rankPoints: 0 }),
            getLeader: async () => ({ heldItem }),
            canAddToRoster: async () => true,
        },
        // Declining stops the flow before any roster write or moveset fetch
        dialogService: {
            confirm: async (opts: { title: string }) => {
                offers.push(opts.title);
                return false;
            },
        },
        dungeonTurnStore: { addMessage: () => undefined },
    }) as unknown as DungeonScene;
    const recruit = () =>
        (scene as unknown as { bossFloor: BossFloor }).bossFloor.maybeRecruitBoss(DEF);
    return { recruit, offered: () => offers.length > 0 };
}

describe('boss revisit recruit — one roll for the whole party (#1958)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('host and peer on the same run seed reach the same outcome, and Math.random is never asked', async () => {
        const random = vi.spyOn(Math, 'random');
        let offered = 0;
        const runs = 200;
        for (let seed = 1; seed <= runs; seed++) {
            const host = client('host', seed * 7919);
            const peer = client('peer', seed * 7919);
            await host.recruit();
            await peer.recruit();
            expect(peer.offered()).toBe(host.offered());
            if (host.offered()) offered++;
        }
        expect(random).not.toHaveBeenCalled();
        // Both outcomes occur — the roll is not stuck either way
        expect(offered).toBeGreaterThan(0);
        expect(offered).toBeLessThan(runs);
    });

    it('a replay of the same run seed is offered the same answer', async () => {
        for (const seed of [3, 41, 977, 123456789]) {
            const first = client('host', seed);
            const again = client('host', seed);
            await first.recruit();
            await again.recruit();
            expect(again.offered()).toBe(first.offered());
        }
    });

    it('keeps the threshold personal: a higher chance is offered whenever a lower one is', async () => {
        // The Friend Bow is the HOLDER's bonus, not the party's (doc 03 §2):
        // the shared roll makes the outcomes nested rather than independent.
        expect(bossRecruitChance({ itemBonus: 0.1 })).toBeGreaterThan(bossRecruitChance());
        let onlyBow = 0;
        for (let seed = 1; seed <= 200; seed++) {
            const plain = client('peer', seed * 104729);
            const bow = client('host', seed * 104729, 'friend_bow');
            await plain.recruit();
            await bow.recruit();
            if (plain.offered()) expect(bow.offered()).toBe(true);
            if (bow.offered() && !plain.offered()) onlyBow++;
        }
        // …and the bow still buys something
        expect(onlyBow).toBeGreaterThan(0);
    });
});

function shinyClient(
    runSeed: number,
    opts: { shiny: boolean; accept: boolean; owned?: boolean; full?: boolean; peers?: { peerId: string; location: string }[] },
) {
    const offers: string[] = [];
    const log: { key: string; params: unknown }[] = [];
    // No `peers`: solo, no session at all. With `peers`: an active session,
    // and in a party when one of them is an entrant (presence in a dungeon,
    // `entrantPeers`).
    const session = opts.peers
        ? { selfId: 'host', isActive: () => true, peers: () => opts.peers }
        : { selfId: 'host', isActive: () => false, peers: () => [] };
    const added: { species: string; opts: Record<string, unknown> }[] = [];
    const held: PrizeToHold[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        trans: { instant: (key: string) => key },
        session,
        run: { runSeed: () => runSeed, bossLevel: () => 20 },
        saveService: {
            hasBossRecruit: async () => opts.owned === true,
            getProfile: async () => ({ rankPoints: 0 }),
            getLeader: async () => ({ heldItem: '' }),
            canAddToRoster: async () => opts.full !== true,
            addToRoster: async (species: string, _level: number, o: Record<string, unknown>) => {
                added.push({ species, opts: o });
                return {};
            },
        },
        guildRegistry: { holdPrize: async (prize: PrizeToHold) => void held.push(prize) },
        dialogService: {
            confirm: async (o: { title: string }) => {
                offers.push(o.title);
                return opts.accept;
            },
            open: () => ({ closed: of(undefined) }),
        },
        dungeonTurnStore: { addMessage: (key: string, params: unknown) => void log.push({ key, params }) },
    }) as unknown as DungeonScene;
    const floor = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
    (floor as unknown as { guardianShiny: boolean }).guardianShiny = opts.shiny;
    return { recruit: () => floor.maybeRecruitBoss(DEF), offers, added, held, log };
}

/** Run seeds whose shared roll refuses even the best boss chance. */
function refusedSeeds(count: number): number[] {
    const seeds: number[] = [];
    for (let seed = 1; seeds.length < count; seed++) {
        const roll = bossRecruitRoll(seed * 7919, DEF.id);
        if (roll >= bossRecruitChance({ rankBonus: 1, itemBonus: 1 })) seeds.push(seed * 7919);
    }
    return seeds;
}

/** A run seed whose shared roll asks even at the plain boss chance. */
function offeredSeed(): number {
    for (let seed = 1; ; seed++) {
        if (bossRecruitRoll(seed * 7919, DEF.id) < bossRecruitChance()) return seed * 7919;
    }
}

const ENTRANT = { peerId: 'peer', location: 'dungeon' };


/**
 * A shiny guardian beaten on a revisit always asks (owner, 2026-12-06,
 * #5810): a boss cannot be rescued, so a failed roll lost the shiny for
 * good. Its coat is a hash of the shared run seed, recorded when the arena
 * stands it up (`guardianShiny`), so the whole party is asked.
 */
describe('boss revisit recruit — a shiny guardian always asks (#5810)', () => {

    it('on a seed whose roll refuses, a plain guardian stays silent and a shiny one asks with the shiny title', async () => {
        for (const seed of refusedSeeds(5)) {
            const plain = shinyClient(seed, { shiny: false, accept: false });
            await plain.recruit();
            expect(plain.offers).toEqual([]);

            const shiny = shinyClient(seed, { shiny: true, accept: false });
            await shiny.recruit();
            expect(shiny.offers).toEqual(['story.dungeon.recruit.title-shiny']);
        }
    });

    it('a shiny guardian that is accepted joins shiny, a boss recruit', async () => {
        const [seed] = refusedSeeds(1);
        const shiny = shinyClient(seed, { shiny: true, accept: true });
        await shiny.recruit();
        expect(shiny.added).toHaveLength(1);
        expect(shiny.added[0].species).toBe('skarmory');
        expect(shiny.added[0].opts).toMatchObject({ isBossRecruit: true, shiny: true, origin: 'boss' });
    });

    it('a party member stays silent on a refused roll, owned or not: no line either', async () => {
        const [seed] = refusedSeeds(1);
        const owned = shinyClient(seed, { shiny: false, accept: true, owned: true, peers: [ENTRANT] });
        await owned.recruit();
        expect(owned.offers).toEqual([]);
        expect(owned.log).toEqual([]);
    });
});

/**
 * Owning one already (owner, 2026-12-20, #7036; doc 03 §2): solo, a boss
 * asks anyway, in either coat. In a party, a member who already has one is
 * not asked and the log says why; the members without one are asked as
 * before. A shiny guardian is used so every case reaches the offer.
 */
describe('boss revisit recruit — owning one already (#7036)', () => {
    const OWNED_LINE = { key: 'dungeon.log.recruit.boss-owned-party', params: { name: 'skarmory' } };

    for (const shiny of [false, true]) {
        it(`solo, a ${shiny ? 'shiny' : 'plain'} boss already owned still asks`, async () => {
            const seed = shiny ? refusedSeeds(1)[0] : offeredSeed();
            const solo = shinyClient(seed, { shiny, accept: true, owned: true });
            await solo.recruit();
            expect(solo.offers).toHaveLength(1);
            expect(solo.added).toHaveLength(1);
            expect(solo.added[0].opts).toMatchObject({ isBossRecruit: true, origin: 'boss' });
            expect(solo.log).toEqual([]);
        });
    }

    it('in a party, a member who owns one is not asked, and the log says why', async () => {
        const owner = shinyClient(offeredSeed(), { shiny: false, accept: true, owned: true, peers: [ENTRANT] });
        await owner.recruit();
        expect(owner.offers).toEqual([]);
        expect(owner.added).toEqual([]);
        expect(owner.log).toEqual([OWNED_LINE]);
    });

    it('in a party, a member without one is asked as before', async () => {
        const fresh = shinyClient(offeredSeed(), { shiny: false, accept: true, owned: false, peers: [ENTRANT] });
        await fresh.recruit();
        expect(fresh.offers).toEqual(['story.dungeon.boss.recruit.title']);
        expect(fresh.added).toHaveLength(1);
        expect(fresh.log).toEqual([]);
    });

    it('a party whose other members stayed in town counts as solo here', async () => {
        // The other member stayed in town: in the party, not in this run.
        const scene = shinyClient(offeredSeed(), {
            shiny: false,
            accept: false,
            owned: true,
            peers: [{ peerId: 'peer', location: 'square' }],
        });
        await scene.recruit();
        expect(scene.offers).toHaveLength(1);
    });
});

/**
 * A full roster on a revisit (doc 93 §5.3): a shiny guardian's coat is this
 * run's seed, so it is held at the Guild Register. A plain boss may ask
 * again, so it is not.
 */
describe('boss revisit recruit — a full roster', () => {
    const CAP_PARAMS = { species: 'skarmory', cap: BALANCE.rosterCap };

    it('holds a shiny guardian as a boss recruit with no prize source, and asks nothing', async () => {
        const [seed] = refusedSeeds(1);
        const full = shinyClient(seed, { shiny: true, accept: true, full: true });
        await full.recruit();
        expect(full.offers).toEqual([]);
        expect(full.added).toEqual([]);
        expect(full.held).toEqual([{
            species: 'skarmory',
            level: 20,
            moves: await getDefaultMoveset('skarmory', 20),
            shiny: true,
            isBossRecruit: true,
            origin: 'boss',
            prizeSource: null,
        }]);
        expect(full.log).toEqual([{ key: 'story.register.cap.prize_held', params: CAP_PARAMS }]);
    });

    it('does not hold a plain guardian: it may ask again', async () => {
        const full = shinyClient(offeredSeed(), { shiny: false, accept: true, full: true });
        await full.recruit();
        expect(full.offers).toEqual([]);
        expect(full.held).toEqual([]);
        expect(full.log).toEqual([{ key: 'story.register.cap.boss', params: CAP_PARAMS }]);
    });

    it('stays behind the roll and the owned-in-a-party gate', async () => {
        const [seed] = refusedSeeds(1);
        const refused = shinyClient(seed, { shiny: false, accept: true, full: true });
        await refused.recruit();
        expect(refused.log).toEqual([]);

        const owner = shinyClient(seed, { shiny: true, accept: true, full: true, owned: true, peers: [ENTRANT] });
        await owner.recruit();
        expect(owner.held).toEqual([]);
        expect(owner.log.map(line => line.key)).toEqual(['dungeon.log.recruit.boss-owned-party']);
    });

    it('with room a shiny guardian is asked for, not held', async () => {
        const [seed] = refusedSeeds(1);
        const room = shinyClient(seed, { shiny: true, accept: true });
        await room.recruit();
        expect(room.offers).toHaveLength(1);
        expect(room.added).toHaveLength(1);
        expect(room.held).toEqual([]);
    });
});
