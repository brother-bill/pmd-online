import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BALANCE } from '../../config/balance.config';
import { enNode } from '../../../../testing/en-pack';

/**
 * Roster-cap coverage audit (doc 28 §4).
 *
 * The cap only works if EVERY door onto the roster asks about it. A missed
 * one is not a cosmetic gap — it's a Pokémon that agreed to join and then
 * quietly wasn't there, or a mint the server refuses while the client thinks
 * it succeeded. There is no runtime seam that can prove "every door", so this
 * checks the doors themselves: each `addToRoster` call site outside
 * SaveService must be preceded by a `canAddToRoster` guard, and each refusal
 * must name its remedy through a `story.register.cap.*` key rather than
 * failing silently.
 *
 * When a new acquisition point lands (the fishing spot in doc 27, the vault
 * withdrawal in doc 24 — neither exists in this codebase yet), it either adds
 * its guard or it fails here.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';

const read = (relative: string) => readFileSync(join(ROOT, relative), 'utf-8');

const DUNGEON_SCENE = 'src/app/features/dungeon/scenes/dungeon.scene.ts';
/** The boss floor's half of the scene: the raid and Pit prizes. */
const BOSS_FLOOR = 'src/app/features/dungeon/scenes/boss-floor.ts';
/** Any ordinary boss's offer to join, the Pit's mini bosses among them. */
const BOSS_OFFER = 'src/app/features/dungeon/scenes/boss-recruit-offer.ts';
const QUIZ_SCENE = 'src/app/features/story/scenes/personality-quiz/personality-quiz.scene.ts';
const SAVE_SERVICE = 'src/app/core/services/save/save.service.ts';
const PARTY_SESSION = 'src/app/features/multiplayer/services/party-session.service.ts';

describe('roster cap coverage (doc 28 §4)', () => {
    const dungeon = read(DUNGEON_SCENE) + read(BOSS_FLOOR) + read(BOSS_OFFER);

    it('mirrors the contracts cap and page size in one place', () => {
        expect(BALANCE.rosterCap).toBe(1000);
        expect(BALANCE.rosterPageSize).toBe(50);
        // Nobody hard-codes the number next to a refusal
        expect(dungeon).not.toMatch(/roster.{0,20}1000/i);
    });

    it('guards every acquisition point in the dungeon', () => {
        // Four doors onto the roster: wild recruit, boss recruit, the weekly
        // raid prize, and the Pit's trial prize. Each `addToRoster` splits the
        // file, so N writes leave N+1 segments — a new one without a guard
        // moves this count and fails.
        expect(dungeon.split('addToRoster')).toHaveLength(5);
        const guards = dungeon.match(/canAddToRoster\(\)/g) ?? [];
        expect(guards.length).toBeGreaterThanOrEqual(4);
    });

    it('refuses with a keyed line that names the remedy, at each point', () => {
        for (const key of [
            'story.register.cap.wild',
            'story.register.cap.boss',
            'story.register.cap.raid_held',
            'story.register.cap.prize_held',
        ]) {
            expect(dungeon).toContain(key);
            const line = enNode(key);
            expect(typeof line).toBe('string');
            // "your roster is full" is only half a message — say what to do
            expect(String(line)).toMatch(/set .*free|claim it there|make space/i);
            expect(String(line)).toContain('{{species}}');
        }
    });

    it('never drops the raid prize — it is held, not refused', () => {
        // The one acquisition that must survive a full roster: twenty floors
        // and a raid boss earned it.
        expect(dungeon).toContain('holdPrize');
        const heldLine = String(enNode('story.register.cap.raid_held'));
        expect(heldLine).toMatch(/waiting|claim/i);
        // …and the week must NOT be marked claimed on that path, or the
        // prize would be unreachable forever.
        const raidClaim = dungeon.slice(
            dungeon.indexOf('async maybeClaimRaidReward('),
            dungeon.indexOf('async maybeRecruitBoss('),
        );
        const holdIndex = raidClaim.indexOf('holdPrize');
        const markIndex = raidClaim.indexOf('markRaidClaimed');
        expect(holdIndex).toBeGreaterThan(-1);
        expect(markIndex).toBeGreaterThan(holdIndex);
        // The hold branch returns before ever reaching markRaidClaimed
        expect(raidClaim.slice(holdIndex, markIndex)).toContain('return;');
    });

    it('stamps an origin at every acquisition point so the register can file it', () => {
        for (const origin of ["origin: 'wild'", "origin: 'boss'", "origin: 'raid'"]) {
            expect(dungeon).toContain(origin);
        }
        const save = read(SAVE_SERVICE);
        expect(save).toContain("origin: 'quiz'");
        expect(save).toContain("origin: 'partner'");
    });

    it('files the quiz starter and the partner with the register', () => {
        const quiz = read(QUIZ_SCENE);
        // The mint names the starter's OWN nature when it has one, and a free
        // pick outside the pair (#2171) is filed all the same, with no nature:
        // the register picks one that suits it (#5850, `starterMintNatures`).
        expect(quiz).toContain(
            "register(starter, 'quiz', starter.quizNature ? { nature: starter.quizNature } : {})",
        );
        expect(quiz).not.toContain('if (!starter.quizNature) return;');
        expect(quiz).toContain("register(entry, 'partner')");
        // Fire-and-queue: the quiz must not await the network mid-reveal
        expect(quiz).toMatch(/void this\.guildRegistry\.register\(starter, 'quiz',/);
    });
});

describe('presence seal flag (doc 28 §2)', () => {
    const presence = read(PARTY_SESSION);

    it('carries `vf` as a flat 0/1, like every other presence field', () => {
        // Presence is a fixed-shape flat JSON record; a nested object here
        // would break older peers' parsing.
        expect(presence).toMatch(/vf\?: number;/); // PeerPresence (optional)
        expect(presence).toMatch(/vf: number;/); // PresencePayload (required)
        expect(presence).toMatch(/vf: 0,/); // default — absent reads as unsealed
        expect(presence).toContain("| 'vf'"); // pushable through updateLocalStatus
    });

    it('documents that a peer asserting it proves nothing (MP-1)', () => {
        const doc = presence.slice(0, presence.indexOf('vf?: number;'));
        expect(doc).toContain('MP-1');
    });
});
