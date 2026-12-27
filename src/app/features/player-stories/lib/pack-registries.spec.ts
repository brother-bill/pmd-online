import { describe, expect, it } from 'vitest';
import { EN_PACK } from '../../../../testing/en-pack';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { keeperSceneAnimations } from '../../dungeon/scenes/cutscene-assets';
import { isKeeperDirection, keeperSceneBeats, keeperSceneKeys, type KeeperBeat, type KeeperSceneSpec } from '../../dungeon/scenes/keeper-scene';
import { ACT1_KEEPER_SCENES } from '../../dungeon/scenes/keeper-scenes.act1';
import { ACT2_KEEPER_SCENES } from '../../dungeon/scenes/keeper-scenes.act2';
import { ACT3_KEEPER_SCENES } from '../../dungeon/scenes/keeper-scenes.act3';
import { ACT4_KEEPER_SCENES } from '../../dungeon/scenes/keeper-scenes.act4';
import { mapPreviewEntry } from '../../../shared/config/maps/map-preview-registry';
import { KEEPER_ONE_SHOT_ANIMATIONS, SCENE_PACK_ANIMATIONS, gameScenePackRegistries, isScenePackEmotion, mapStageAnchorsOf, packHasKey } from './pack-registries';

/**
 * The game's registries as a pack is checked against them. The Keeper
 * scenes are the story's own staged scenes and the source of most of doc 90
 * §5's templates (PS-2 converts them, PS-9 shelves them), so every name they
 * use must resolve here: a template the validator refused would be a
 * template nobody could play.
 */

const KEEPER_SCENES: Readonly<Record<string, KeeperSceneSpec>> = {
    ...ACT1_KEEPER_SCENES,
    ...ACT2_KEEPER_SCENES,
    ...ACT3_KEEPER_SCENES,
    ...ACT4_KEEPER_SCENES,
};
const REGISTRIES = gameScenePackRegistries({ english: EN_PACK });

/** Every beat a Keeper scene can play, forme changes included. */
function everyBeat(spec: KeeperSceneSpec): KeeperBeat[] {
    return [...keeperSceneBeats(spec), ...(spec.formeChanges ?? []).flatMap(change => change.beats.filter((entry): entry is KeeperBeat => !('when' in entry)))];
}

describe('gameScenePackRegistries', () => {
    it('has the 156 Keeper scenes to read', () => {
        expect(Object.keys(KEEPER_SCENES)).toHaveLength(156);
    });

    it('holds the one-shot list equal to what the Keeper scenes play', () => {
        const played = new Set<string>();
        for (const spec of Object.values(KEEPER_SCENES)) {
            const declared = keeperSceneAnimations(spec, 'Pichu');
            for (const name of [...declared.hero, ...declared.partner, ...declared.stage.flatMap(body => body.animations)]) played.add(name);
        }
        for (const name of CUTSCENE_WALK_ANIMATIONS) played.delete(name);
        expect([...played].sort()).toEqual(KEEPER_ONE_SHOT_ANIMATIONS.filter(name => !CUTSCENE_WALK_ANIMATIONS.includes(name)));
        for (const name of CUTSCENE_WALK_ANIMATIONS) expect(SCENE_PACK_ANIMATIONS).toContain(name);
    });

    it('resolves every name a Keeper scene uses', () => {
        const misses: string[] = [];
        const miss = (scene: string, what: string, name: string, ok: boolean) => {
            if (!ok) misses.push(`${scene}: ${what} "${name}"`);
        };
        for (const [id, spec] of Object.entries(KEEPER_SCENES)) {
            for (const member of spec.cast ?? []) miss(id, 'species', member.species, REGISTRIES.isSpecies(member.species));
            if (spec.entranceSfx) miss(id, 'sound', spec.entranceSfx, REGISTRIES.sounds.has(spec.entranceSfx));
            for (const key of keeperSceneKeys(spec)) miss(id, 'key', key, REGISTRIES.hasKey(key));
            for (const beat of everyBeat(spec)) {
                if (!isKeeperDirection(beat)) {
                    if (beat.emotion) miss(id, 'emotion', beat.emotion, REGISTRIES.isEmotion(beat.emotion));
                    continue;
                }
                if ('anim' in beat) {
                    miss(id, 'animation', beat.name, REGISTRIES.animations.has(beat.name));
                    if (beat.fallback) miss(id, 'animation', beat.fallback, REGISTRIES.animations.has(beat.fallback));
                }
                if ('music' in beat && beat.music) miss(id, 'track', beat.music, REGISTRIES.track(beat.music) === 'ok');
                if ('sfx' in beat) miss(id, 'sound', beat.sfx, REGISTRIES.sounds.has(beat.sfx));
                if ('prop' in beat) miss(id, 'prop', beat.prop, REGISTRIES.props.has(beat.prop));
                if ('black' in beat && beat.backdrop) miss(id, 'painting', beat.backdrop, REGISTRIES.backdrops.has(beat.backdrop));
                if ('rings' in beat) miss(id, 'ring look', beat.rings, REGISTRIES.ringLooks.has(beat.rings));
                if ('cameo' in beat) miss(id, 'species', beat.cameo.species, REGISTRIES.isSpecies(beat.cameo.species));
            }
        }
        expect(misses).toEqual([]);
    });

    it('spells species as the game does', () => {
        for (const name of ['Ho-Oh', 'Nidoran-F', 'Farfetch’d', 'Deoxys-Attack', 'Pecharunt']) expect(REGISTRIES.isSpecies(name), name).toBe(true);
        for (const name of ['ho-oh', 'Nidoran♀', 'Pikablu', '', '__proto__']) expect(REGISTRIES.isSpecies(name), name).toBe(false);
    });
});

describe('a story on a camp removed on 2026-12-25', () => {
    it.each([['camps:snow', 'camps:cliff'], ['camps:canyon', 'camps:cliff'], ['camps:garden', 'camps:forest']])('%s still checks, and plays on %s', (id, now) => {
        expect(REGISTRIES.maps.has(id)).toBe(true);
        expect(mapPreviewEntry(id)?.id).toBe(now);
        expect(mapStageAnchorsOf(id)).toContain('sign');
    });
});

describe('isScenePackEmotion', () => {
    it('takes the standard faces and the aliases the portrait lookup maps', () => {
        for (const name of ['Normal', 'Teary-Eyed', 'Thinking', 'Doubtful', 'Shocked']) expect(isScenePackEmotion(name), name).toBe(true);
        for (const name of ['Smug', 'constructor', '__proto__', 'toString']) expect(isScenePackEmotion(name), name).toBe(false);
    });
});

describe('packHasKey', () => {
    const pack = { story: { a: { '1': 'One' }, b: 'Bee' } };

    it('finds a dotted path to a string, never to a namespace', () => {
        expect(packHasKey(pack, 'story.a.1')).toBe(true);
        expect(packHasKey(pack, 'story.b')).toBe(true);
        expect(packHasKey(pack, 'story.a')).toBe(false);
        expect(packHasKey(pack, 'story.b.length')).toBe(false);
        expect(packHasKey(pack, 'story.c')).toBe(false);
    });

    it('reads own properties only', () => {
        for (const key of ['__proto__', 'constructor', 'story.toString', 'story.a.hasOwnProperty', 'story.__proto__.b']) expect(packHasKey(pack, key), key).toBe(false);
    });
});
