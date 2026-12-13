import type { ScenePack, ScenePackBlock } from '@singularity/pmd-contracts';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';

/**
 * What a pack's sprites need before its first block (doc 90 §2, "Assets"):
 * every body it can stage, by species, with the cutscene walk set (Idle and
 * Walk) and every one-shot a `{ anim }` plays on that body, never a full
 * variant. The player hands this to `CutsceneStage.ensureLoaded`, as every
 * cutscene declares (`keeperSceneAnimations` for a Keeper scene).
 *
 * Bodies: each cast member not `offstage`, the hero and the Partner (their
 * species are the reader's, handed in), and every cameo's species. A
 * silhouette borrows the hero's or the Partner's sprite, already listed.
 */

/** One species and the animation names the pack plays on it (`CutsceneAnimationNeed`). */
export interface PackAnimationNeed {
    readonly species: string;
    readonly animations: readonly string[];
}

export function packAnimationNeeds(pack: ScenePack, leads: { readonly hero: string; readonly partner: string }): PackAnimationNeed[] {
    const speciesOf = new Map<string, string>([
        ['hero', leads.hero],
        ['partner', leads.partner],
    ]);
    for (const member of pack.cast) if (!member.offstage) speciesOf.set(member.id, member.species);
    const needs = new Map<string, Set<string>>();
    const need = (species: string): Set<string> => {
        let names = needs.get(species);
        if (!names) {
            names = new Set(CUTSCENE_WALK_ANIMATIONS);
            needs.set(species, names);
        }
        return names;
    };
    for (const species of speciesOf.values()) need(species);
    const visit = (blocks: readonly ScenePackBlock[]): void => {
        for (const block of blocks) {
            if (block.kind === 'branch') {
                visit(block.then);
                visit(block.otherwise ?? []);
            } else if (block.kind === 'choice') {
                for (const option of block.options) visit(option.replies);
            } else if (block.kind === 'direction') {
                if (block.do === 'anim') {
                    const species = speciesOf.get(block.who);
                    if (species) {
                        const names = need(species);
                        names.add(block.name);
                        if (block.fallback) names.add(block.fallback);
                    }
                } else if (block.do === 'cameo') need(block.species);
            }
        }
    };
    for (const act of pack.acts) for (const scene of act.scenes) visit(scene.blocks);
    return [...needs].map(([species, names]) => ({ species, animations: [...names].sort() }));
}

/** Does any scene of the pack stage `who` (the hero or the Partner) through a direction: move, turn, mark, pose or take it off? */
export function scenesStaging(pack: ScenePack, who: 'hero' | 'partner'): Set<string> {
    const staged = new Set<string>();
    const names = (blocks: readonly ScenePackBlock[]): boolean =>
        blocks.some(block => {
            if (block.kind === 'branch') return names(block.then) || names(block.otherwise ?? []);
            if (block.kind === 'choice') return block.options.some(option => names(option.replies));
            if (block.kind !== 'direction') return false;
            switch (block.do) {
                case 'walk':
                case 'emote':
                case 'pan':
                case 'anim':
                case 'leave':
                    return block.who === who;
                case 'face':
                    return block.who === who || block.to === who;
                case 'chains':
                    return block.who === who || block.from === who;
                case 'rings':
                    return block.on === who;
                case 'prop':
                    return block.at === who;
                case 'ascend':
                    return who === 'hero';
                default:
                    return false;
            }
        });
    for (const act of pack.acts) for (const scene of act.scenes) if (names(scene.blocks)) staged.add(scene.id);
    return staged;
}
