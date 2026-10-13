import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { bossRecruitChance } from '../../../shared/lib/dungeon/progression';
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
        (
            (DungeonScene.prototype as unknown as Record<string, (def: DungeonDef) => Promise<void>>)[
                'maybeRecruitBoss'
            ]
        ).call(scene, DEF);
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
        expect(bossRecruitChance({ friendBowBonus: 0.1 })).toBeGreaterThan(bossRecruitChance());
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
