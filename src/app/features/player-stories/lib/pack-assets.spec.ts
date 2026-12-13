import { describe, expect, it } from 'vitest';
import { SCENE_PACK_FORMAT, SCENE_PACK_VERSION, type ScenePack, type ScenePackBlock } from '@singularity/pmd-contracts';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { packAnimationNeeds, scenesStaging } from './pack-assets';

/**
 * A pack's sprites, declared before its first block (doc 90 §2, "Assets"):
 * the walk set for every body it can stage, plus each one-shot it plays on
 * that body, never a full load; and which scenes put the hero or the
 * Partner on a painted stage.
 */

function pack(scenes: { id: string; blocks: ScenePackBlock[] }[], cast: ScenePack['cast'] = []): ScenePack {
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id: '00000000-0000-4000-8000-000000000000',
        title: { text: 'T' },
        lang: 'en',
        cast,
        premises: [],
        images: [],
        acts: [{ id: 'a', title: { text: 'A' }, scenes: scenes.map(scene => ({ ...scene, title: { text: scene.id }, stage: { blank: true } })) }],
        start: { act: 'a', scene: scenes[0]!.id },
    };
}

const walk = [...CUTSCENE_WALK_ANIMATIONS].sort();

describe('packAnimationNeeds', () => {
    it('declares the walk set for each body, and each one-shot on the body it is played on, nested ones included', () => {
        const needs = packAnimationNeeds(
            pack(
                [{
                    id: 's',
                    blocks: [
                        { kind: 'direction', do: 'anim', who: 'nib', name: 'Hop', fallback: 'Nod' },
                        { kind: 'branch', when: { flag: 'f' }, then: [{ kind: 'direction', do: 'anim', who: 'hero', name: 'Pose' }] },
                        { kind: 'choice', id: 'c', prompt: { text: 'P' }, options: [{ id: 'o', label: { text: 'O' }, replies: [{ kind: 'direction', do: 'cameo', species: 'Lugia', at: { x: 1, y: 1 } }] }] },
                        { kind: 'direction', do: 'set', flag: 'f' },
                    ],
                }],
                [
                    { id: 'nib', species: 'Bidoof' },
                    { id: 'far', species: 'Mew', offstage: true },
                ],
            ),
            { hero: 'Pikachu', partner: 'Eevee' },
        );
        const bySpecies = Object.fromEntries(needs.map(need => [need.species, need.animations]));
        expect(Object.keys(bySpecies).sort()).toEqual(['Bidoof', 'Eevee', 'Lugia', 'Pikachu']);
        expect(bySpecies['Bidoof']).toEqual([...new Set([...walk, 'Hop', 'Nod'])].sort());
        expect(bySpecies['Pikachu']).toEqual([...new Set([...walk, 'Pose'])].sort());
        expect(bySpecies['Eevee']).toEqual(walk);
        expect(bySpecies['Lugia']).toEqual(walk);
    });

    it('shares one declaration when two bodies are one species', () => {
        const needs = packAnimationNeeds(pack([{ id: 's', blocks: [] }], [{ id: 'twin', species: 'Pikachu' }]), { hero: 'Pikachu', partner: 'Eevee' });
        expect(needs.filter(need => need.species === 'Pikachu')).toHaveLength(1);
    });
});

describe('scenesStaging', () => {
    it('lists the scenes whose directions move, turn, mark, pose or take off a lead', () => {
        const staging = pack([
            { id: 'walks', blocks: [{ kind: 'direction', do: 'walk', who: 'hero', to: { at: 'center' } }] },
            { id: 'faced', blocks: [{ kind: 'direction', do: 'face', who: 'nib', to: 'partner' }] },
            { id: 'only-talks', blocks: [{ kind: 'line', who: 'hero', say: { text: 'Hi' } }] },
            { id: 'nested', blocks: [{ kind: 'branch', when: { flag: 'f' }, then: [{ kind: 'direction', do: 'emote', who: 'partner', glyph: '!' }] }] },
            { id: 'rises', blocks: [{ kind: 'direction', do: 'ascend', who: 'hero' }] },
        ]);
        expect([...scenesStaging(staging, 'hero')].sort()).toEqual(['rises', 'walks']);
        expect([...scenesStaging(staging, 'partner')].sort()).toEqual(['faced', 'nested']);
    });
});
