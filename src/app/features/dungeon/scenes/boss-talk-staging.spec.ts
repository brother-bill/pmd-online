import { describe, expect, it } from 'vitest';
import type { Direction8 } from '../../../shared/types/grid';
import { TalkStaging } from '../../../shared/lib/cutscene-stage/talk-staging';
import type { TalkBody, TalkSpeaker } from '../../../shared/lib/cutscene-stage/talk-staging';
import { BossFloor } from './boss-floor';
import type { BossFloorHost } from './boss-floor';
import type { BossCutsceneContext } from './boss-cutscene';

/**
 * Talk staging on a boss floor (`talk-staging.ts`, `BossFloor.bossTalkBodies`).
 *
 * The hero and the Partner are combat entities: the fight after the scene
 * starts from the way they face. Turning the hero to a Partner who spoke
 * beside it, and leaving it there, put the tile "in front" of the hero off
 * the boss's line (PR 1978: `lugia-finale.spec.ts` could no longer stage
 * Lugia in front of the hero). So both are persistent bodies, handed back
 * at `talk.end()` facing the way the scene itself left them.
 */

const bossProto = BossFloor.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;

function sprite(x: number, y: number) {
    return { x, y, visible: true, alpha: 1, active: true, scene: {}, displayWidth: 32, displayHeight: 32, originX: 0.5, originY: 1 };
}

function rig() {
    const hero = { sprite: sprite(100, 100), direction: 'up' as Direction8, face(direction: Direction8) { hero.direction = direction; } };
    const allySprite = sprite(124, 100);
    const ally = {
        speciesName: 'Pikachu',
        direction: 'up' as Direction8,
        cinematicTarget: () => allySprite,
        cinematicFace(direction: Direction8) { ally.direction = direction; },
    };
    const host = {
        stage: { tweens: { isTweening: () => false } },
        player: hero,
        entityGrid: { getAllAllies: () => [ally] },
    } as unknown as BossFloorHost;
    const boss = new BossFloor(host);
    const ctx = {
        script: { cast: { hero: { species: 'Charmander' }, partner: { species: 'Pikachu' } } },
        playerDexNo: 4,
        boss: { species: 'Lugia', dexNo: 249 },
    } as unknown as BossCutsceneContext;
    let speaker: TalkSpeaker | null = null;
    const bodies = () => bossProto['bossTalkBodies'].call(boss, ctx) as TalkBody[];
    const talk = new TalkStaging({ bodies, speaker: () => speaker, hero: () => ({ who: 'hero', dexNo: 4 }) });
    const say = (next: TalkSpeaker | null) => {
        speaker = next;
        talk.step();
    };
    return { hero, ally, bodies, talk, say };
}

describe('talk staging on a boss floor', () => {
    it('lists the hero and the Partner as bodies the fight needs back', () => {
        const { bodies } = rig();
        const listed = bodies();
        expect(listed.map(body => body.who)).toEqual(['hero', 'partner']);
        expect(listed.every(body => body.persistent)).toBe(true);
    });

    it('turns the hero and the Partner to each other while they talk, and hands them back facing the boss', () => {
        const { hero, ally, talk, say } = rig();
        // Both walked in facing the boss, up the arena.
        say({ who: 'partner', species: 'Pikachu' });
        expect(ally.direction).toBe('left');
        expect(hero.direction).toBe('right');
        say({ who: 'hero', species: 'Charmander' });
        say(null);
        talk.end();
        expect(hero.direction).toBe('up');
        expect(ally.direction).toBe('up');
    });

    it('keeps a facing the scene gave after talk staging turned the body', () => {
        const { hero, talk, say } = rig();
        say({ who: 'partner', species: 'Pikachu' });
        expect(hero.direction).toBe('right');
        // A Keeper scene's `{ face: 'hero', to: … }`, after the line.
        hero.face('down');
        talk.step();
        talk.end();
        expect(hero.direction).toBe('down');
    });
});
