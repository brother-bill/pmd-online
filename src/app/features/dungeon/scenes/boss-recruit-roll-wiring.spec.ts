import { afterEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';

import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { bossRecruitChance, bossRecruitRoll } from '../lib/progression';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';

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
        session: { selfId, isActive: () => true },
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

/**
 * A shiny guardian beaten on a revisit always asks (owner, 2026-12-06,
 * #5810): a boss cannot be rescued, so a failed roll lost the shiny for
 * good. Its coat is a hash of the shared run seed, recorded when the arena
 * stands it up (`guardianShiny`), so the whole party is asked.
 */
describe('boss revisit recruit — a shiny guardian always asks (#5810)', () => {
    function shinyClient(runSeed: number, opts: { shiny: boolean; accept: boolean; owned?: boolean }) {
        const offers: string[] = [];
        const added: { species: string; opts: Record<string, unknown> }[] = [];
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            trans: { instant: (key: string) => key },
            session: { selfId: 'host', isActive: () => true },
            run: { runSeed: () => runSeed, bossLevel: () => 20 },
            saveService: {
                hasBossRecruit: async () => opts.owned === true,
                getProfile: async () => ({ rankPoints: 0 }),
                getLeader: async () => ({ heldItem: '' }),
                canAddToRoster: async () => true,
                addToRoster: async (species: string, _level: number, o: Record<string, unknown>) => {
                    added.push({ species, opts: o });
                    return {};
                },
            },
            dialogService: {
                confirm: async (o: { title: string }) => {
                    offers.push(o.title);
                    return opts.accept;
                },
                open: () => ({ closed: of(undefined) }),
            },
            dungeonTurnStore: { addMessage: () => undefined },
        }) as unknown as DungeonScene;
        const floor = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
        (floor as unknown as { guardianShiny: boolean }).guardianShiny = opts.shiny;
        return { recruit: () => floor.maybeRecruitBoss(DEF), offers, added };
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

    it('still one per species: a shiny of a boss already recruited does not ask', async () => {
        const [seed] = refusedSeeds(1);
        const owned = shinyClient(seed, { shiny: true, accept: true, owned: true });
        await owned.recruit();
        expect(owned.offers).toEqual([]);
        expect(owned.added).toEqual([]);
    });
});
