import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { SaveService } from '../../../../core/services/save/save.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import type { PmdProfile, PmdProgress, PmdRosterEntry } from '../../../../core/services/database/database.service';
import { FakeCollection } from '../../../../core/services/database/database.testing';
import {
    calculatePMDDamage,
    getPMDMove,
    getPMDSpriteInfo,
    pmdDefaultMoveset,
    portraitVariantsFor,
} from '../../../../shared/lib/pokemon-data';
import { animationsForMoves } from '../../../../shared/config/sprite-animation-sets';
import { createEntityStats, createRosterStats, getDefaultMoveset } from '../../../dungeon/lib/turn-system/entity-stats-factory';
import { REGULAR_ATTACK_MOVE } from '../../../dungeon/lib/turn-system/combat-resolver';
import { TUTORIAL_FLOOR, tutorialCast } from '../../config/tutorial.config';
import { PARTNER_CANDIDATES } from '../../config/partner-registry';
import { STARTER_HOMES_AWAITING_ART, starterHomeTheme } from '../../../../shared/config/home/starter-home.config';
import { homeStructureFor, isTentFamily } from '../../../../shared/config/home/house-registry';
import { naturesOffering } from './quiz-simulation';
import { QUIZ_NATURES, QUIZ_STARTER_SPECIES } from './quiz-sitting';

/**
 * Every species the quiz can make a hero of works as one (owner 2026-12-02:
 * "all starter pokemon are correctly and fairly available"; and "why can't the
 * other partners be starters too?"): all thirty the choice offers, the
 * nineteen of the pairs table and the eleven partners only "Neither, let me
 * choose" reaches, each walked through the first run's own calls. The quiz's
 * `completeQuiz` over the real `SaveService`, then what the tutorial floor
 * builds from that roster entry: the leader's sprite id and portrait, its
 * stats (`createRosterStats`, as `DungeonScene` makes them on a fresh entry),
 * its moves (`getDefaultMoveset`, as `PlayerEntityAdapter.initMoves`) and the
 * animation set they load, the two authored tutorial fights, the partner pick
 * that follows, and the home it stands at the camp. The floor's layout,
 * loot and encounters do not read the hero (`tutorial-floor-wiring.spec.ts`).
 *
 * `quiz-sitting.spec.ts` pins the list of thirty, so a species dropped from
 * it fails there and leaves this sweep. A free pick takes the first nature, as
 * any verdict would do: the nature never changes what the hero is.
 */
type Row = Record<string, unknown>;

function realSave() {
    const profile = {
        id: 'main', teamName: 'Rescue Team', money: 0, rankPoints: 0, storyFlags: {},
        updatedAt: '2026-12-02T00:00:00.000Z',
    } as PmdProfile;
    const progress: PmdProgress = { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: profile.updatedAt };
    const collections = {
        pmdRoster: new FakeCollection<PmdRosterEntry & Row>('id', []),
        pmdProfile: new FakeCollection<PmdProfile & Row>('id', [profile as PmdProfile & Row]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: { saveGeneration: 1, collections: async () => collections,
                listRunStates: async () => [], getProgress: async () => progress } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    return TestBed.inject(SaveService);
}

afterEach(() => TestBed.resetTestingModule());

/** Explorers of Sky's dex ends at Arceus: its learnset table covers gens 1-4 (`pmd-learnset.ts`). */
const LAST_EXPLORERS_DEX = 493;

/**
 * Heroes whose starting-level kit has no damaging move. Cubone learns Growl at
 * 1, Tail Whip at 3 and Bone Club at 7 in Explorers' table, so at Lv 5 it
 * fights with the regular attack until its first level-ups, exactly as a
 * Cubone partner always has.
 */
const REGULAR_ATTACK_ONLY: ReadonlySet<string> = new Set(['Cubone']);

describe('every quiz hero works as the hero (owner 2026-12-02)', () => {
    it('sweeps all thirty', () => {
        expect(QUIZ_STARTER_SPECIES).toHaveLength(30);
    });

    it.each(QUIZ_STARTER_SPECIES.map(species => [species]))('%s', async species => {
        const nature = naturesOffering(species)[0] ?? QUIZ_NATURES[0];

        // The quiz's own call: the starter joins as the hero, at the starting level.
        const save = realSave();
        const hero = await save.completeQuiz(nature, species);
        const profile = await save.getProfile();
        expect(profile.heroRosterId).toBe(hero.id);
        expect(profile.quizNature).toBe(nature);
        expect(hero).toMatchObject({ species, level: BALANCE.starterLevel, origin: 'quiz', partySlot: 0, xp: 0 });
        expect((await save.getLeader())?.id).toBe(hero.id);

        // Its own sprite and portrait, never the Substitute's.
        const sprite = getPMDSpriteInfo(species);
        expect(sprite.hasSprite, `${species} has no overworld sprite`).toBe(true);
        expect(hero.dexNo).toBeGreaterThan(0);
        expect(sprite.spriteId).toBe(String(hero.dexNo).padStart(4, '0'));
        expect(portraitVariantsFor(species)?.dexId).toBe(sprite.spriteId);

        // The leader the tutorial floor builds from that entry.
        const stats = createRosterStats(hero);
        expect(stats.level).toBe(BALANCE.starterLevel);
        expect(stats.maxHp).toBeGreaterThan(0);
        expect(stats.hp).toBe(stats.maxHp);
        // Its Explorers starting kit where Explorers has one (gen 1-4); a
        // gen 5-6 hero's comes from @pkmn's learnset, as a partner's does.
        // Every move is one the game implements.
        if (hero.dexNo <= LAST_EXPLORERS_DEX) {
            expect(pmdDefaultMoveset(species, BALANCE.starterLevel), `${species} has no Explorers kit`).not.toBeNull();
        } else {
            expect(pmdDefaultMoveset(species, BALANCE.starterLevel), species).toBeNull();
        }
        const moves = await getDefaultMoveset(species, BALANCE.starterLevel);
        expect(moves.length).toBeGreaterThan(0);
        for (const move of moves) expect(getPMDMove(move), `${species}: ${move}`).toBeTruthy();
        expect(animationsForMoves(moves).length).toBeGreaterThan(0);
        const kitDamaging = moves.filter(move => getPMDMove(move)?.category !== 'Status');
        // A kit with no damaging move is named, never found by accident: the
        // hero still fights with the regular attack (spacebar / A), which
        // every Pokémon has.
        expect(kitDamaging.length === 0, `${species} cannot attack with a move`).toBe(REGULAR_ATTACK_ONLY.has(species));
        const damaging = kitDamaging.length > 0 ? kitDamaging : [REGULAR_ATTACK_MOVE];

        // The two authored fights: the hero can hurt each enemy, and lives
        // through even a critical opening hit from either.
        for (const enemy of TUTORIAL_FLOOR.enemies) {
            const best = Math.max(...damaging.map(move =>
                Math.max(...calculatePMDDamage(species, enemy.species, move, {
                    attackerLevel: stats.level, defenderLevel: enemy.level, isTeamMember: true,
                }).damageRolls)));
            expect(best, `${species} vs ${enemy.species}`).toBeGreaterThan(0);
            const enemyMoves = await getDefaultMoveset(enemy.species, enemy.level);
            for (const move of enemyMoves.filter(m => getPMDMove(m)?.category !== 'Status')) {
                const hit = calculatePMDDamage(enemy.species, species, move, {
                    attackerLevel: enemy.level, defenderLevel: stats.level, isTeamMember: false, isCritical: true,
                });
                expect(Math.max(...hit.damageRolls), `${enemy.species} ${move} → ${species}`).toBeLessThan(createEntityStats(species, BALANCE.starterLevel).maxHp);
            }
        }
        // Not the tutorial's own cast, so the floor never shows two of it.
        expect([tutorialCast().parent.species, tutorialCast().child.species]).not.toContain(species);

        // The partner pick that follows still has a choice.
        expect(PARTNER_CANDIDATES.filter(candidate => candidate !== species).length).toBeGreaterThan(1);

        // Its home: its own tent at the camp and its own house from the deed,
        // or the plain ones for a line whose art has not landed (named).
        const theme = starterHomeTheme(species);
        const tent = homeStructureFor('house', 0, theme);
        const house = homeStructureFor('house', 1, theme);
        expect(isTentFamily(tent.id)).toBe(true);
        if (theme) {
            expect(tent.id).toBe(`tent_${theme}`);
            expect(house.sheet).toContain(`House_Hero_`);
        } else {
            expect(STARTER_HOMES_AWAITING_ART as readonly string[]).toContain(species);
            expect([tent.id, house.id]).toEqual(['tent', 'house']);
        }
    });
});
