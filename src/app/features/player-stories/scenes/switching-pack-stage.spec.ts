import { describe, expect, it } from 'vitest';
import type { ScenePackAct, ScenePackScene } from '@singularity/pmd-contracts';
import { SwitchingPackStage, type StandingStage } from './switching-pack-stage';

/**
 * A sitting across stages (doc 90 §1.4, PS-6): painted scenes share the
 * stage over the scene stood in, a run of scenes on one map shares one map
 * stage, the stage before is struck before the next goes up, and a map that
 * never came up ends the sitting.
 */

const act = { id: 'a', title: { text: 'A' }, scenes: [] } as unknown as ScenePackAct;
const painted = (id: string): ScenePackScene => ({ id, title: { text: id }, stage: { blank: true }, blocks: [] });
const onMap = (id: string, map: string): ScenePackScene => ({ id, title: { text: id }, stage: { map }, blocks: [] });

function setup(opts: { failMap?: string } = {}) {
    const log: string[] = [];
    let here = 'origin';
    let built = 0;
    const standing = (name: string): StandingStage => {
        let up = true;
        return {
            stage: {
                setScene: async (_act, scene) => (log.push(`${name}: ${scene.id}`), { missingPicture: null }),
                direct: async block => void log.push(`${name}: ${block.do}`),
                strike: async () => void ((up = false), log.push(`${name}: strike`)),
            },
            isActive: () => up,
        };
    };
    const stage = new SwitchingPackStage({
        sceneNow: () => here,
        painted: async () => standing(`painted#${++built} on ${here}`),
        map: async entryId => {
            log.push(`travel ${entryId}`);
            if (entryId === opts.failMap) return null;
            here = entryId;
            return standing(`map#${++built} ${entryId}`);
        },
    });
    return { stage, log };
}

describe('SwitchingPackStage', () => {
    it('travels only when the map changes, and puts a painted stage up over wherever the sitting stands', async () => {
        const { stage, log } = setup();
        await stage.setScene(act, painted('open'));
        await stage.setScene(act, painted('still'));
        await stage.setScene(act, onMap('square', 'town:square'));
        await stage.direct({ kind: 'direction', do: 'flash', times: 1 });
        await stage.setScene(act, onMap('square-again', 'town:square'));
        await stage.setScene(act, onMap('north', 'town:guild-grounds'));
        await stage.setScene(act, painted('dream'));
        await stage.strike();
        expect(log).toEqual([
            'painted#1 on origin: open',
            'painted#1 on origin: still',
            'painted#1 on origin: strike',
            'travel town:square',
            'map#2 town:square: square',
            'map#2 town:square: flash',
            'map#2 town:square: square-again',
            'map#2 town:square: strike',
            'travel town:guild-grounds',
            'map#3 town:guild-grounds: north',
            'map#3 town:guild-grounds: strike',
            'painted#4 on town:guild-grounds: dream',
            'painted#4 on town:guild-grounds: strike',
        ]);
        expect(stage.isActive()).toBe(false);
    });

    it('ends the sitting when a map never comes up', async () => {
        const { stage, log } = setup({ failMap: 'town:landing' });
        await stage.setScene(act, painted('open'));
        expect(stage.isActive()).toBe(true);
        await stage.setScene(act, onMap('pond', 'town:landing'));
        expect(stage.isActive()).toBe(false);
        await stage.setScene(act, painted('never'));
        await stage.strike();
        expect(log).toEqual(['painted#1 on origin: open', 'painted#1 on origin: strike', 'travel town:landing']);
    });
});
