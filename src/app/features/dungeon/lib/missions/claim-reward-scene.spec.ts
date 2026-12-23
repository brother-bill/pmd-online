import type { Mission } from '@singularity/pmd-contracts';
import { DAILY_THANKS_KEYS, claimRewardScene, dailyThanksKey } from './claim-reward-scene';

/** Who thanks in a turn-in's reward scene, and what is handed over. */

function mission(over: Partial<Mission>): Mission {
    return {
        id: 'm1',
        kind: 'story',
        type: 'find-item',
        dungeonId: 'tiny-woods',
        targetFloor: 3,
        client: 'Whismur',
        difficulty: 1,
        reward: { money: 300, rp: 20 },
        ...over,
    };
}

describe('claimRewardScene', () => {
    it("a daily job: its client thanks in a line picked by the job's id, then money → item → treasure → rank points (owner 2026-12-19)", () => {
        const scene = claimRewardScene(
            mission({ id: 'daily-2026-12-19-3', kind: 'daily', client: 'Pikachu', reward: { money: 250, rp: 15, item: 'oran_berry' } }),
            undefined,
            undefined,
            { treasure: 'fire_stone' },
        );
        expect(scene.narration).toBeUndefined();
        expect(scene.thankers).toEqual([{ species: 'Pikachu', lines: [{ key: dailyThanksKey('daily-2026-12-19-3') }] }]);
        expect(scene.rewards).toEqual([
            { kind: 'money', amount: 250 },
            { kind: 'item', itemId: 'oran_berry' },
            { kind: 'item', itemId: 'fire_stone' },
            { kind: 'rp', amount: 15 },
        ]);
    });

    it("hands a top-rank notice's type Dust over after the items and before the rank points (doc 88 §5)", () => {
        const job = mission({ kind: 'daily', reward: { money: 250, rp: 15, item: 'oran_berry' } });
        expect(claimRewardScene(job, undefined, undefined, { treasure: 'fire_stone', dust: 'grass_dust' }).rewards).toEqual([
            { kind: 'money', amount: 250 },
            { kind: 'item', itemId: 'oran_berry' },
            { kind: 'item', itemId: 'fire_stone' },
            { kind: 'item', itemId: 'grass_dust' },
            { kind: 'rp', amount: 15 },
        ]);
        expect(claimRewardScene(job, undefined, undefined, { dust: null }).rewards).toEqual(claimRewardScene(job).rewards);
        // A rescue another team reached first hands over its points alone.
        const rescue = mission({ kind: 'player-rescue', target: 'Pikachu', reward: { money: 250, rp: 15 } });
        expect(claimRewardScene(rescue, undefined, undefined, { pointsOnly: true, dust: 'grass_dust' }).rewards).toEqual([{ kind: 'rp', amount: 15 }]);
    });

    it('a daily rescue job stages the one rescued beside its client', () => {
        const scene = claimRewardScene(mission({ kind: 'daily', type: 'rescue', client: 'Pikachu', target: 'Eevee' }));
        expect(scene.thankers).toEqual([
            { species: 'Pikachu', lines: [{ key: dailyThanksKey('m1') }] },
            { species: 'Eevee', lines: [{ key: 'story.reward.thanks.rescued.1', emotion: 'Joyous' }] },
        ]);
    });

    it('the daily thank-you is the same for the same job and varies across jobs', () => {
        expect(dailyThanksKey('daily-a')).toBe(dailyThanksKey('daily-a'));
        const used = new Set(Array.from({ length: 40 }, (_, i) => dailyThanksKey(`daily-2026-12-19-${i}`)));
        expect(used.size).toBe(DAILY_THANKS_KEYS.length);
    });

    it('a story quest: its outro first, its client thanks, money → item → rank points', () => {
        const scene = claimRewardScene(
            mission({ reward: { money: 300, rp: 20, item: 'oran_berry' } }),
            ['Whismur: "You found them!"'],
        );
        expect(scene.narration).toEqual(['Whismur: "You found them!"']);
        expect(scene.thankers).toEqual([
            { species: 'Whismur', lines: [{ key: 'story.reward.thanks.client.1' }] },
        ]);
        expect(scene.rewards).toEqual([
            { kind: 'money', amount: 300 },
            { kind: 'item', itemId: 'oran_berry' },
            { kind: 'rp', amount: 20 },
        ]);
        expect(scene.grant).toBeUndefined();
    });

    it('a rescue quest stages the one brought home beside the client', () => {
        const scene = claimRewardScene(
            mission({ type: 'rescue', client: 'Growlithe', target: 'Arcanine' }),
        );
        expect(scene.thankers.map(t => t.species)).toEqual(['Growlithe', 'Arcanine']);
    });

    it('an outlaw is nobody to thank', () => {
        const scene = claimRewardScene(
            mission({ type: 'defeat-outlaw', client: 'Magnemite', target: 'Poochyena' }),
        );
        expect(scene.thankers.map(t => t.species)).toEqual(['Magnemite']);
    });

    it('a player rescue: the fallen leader thanks, the attached thank-you rides after the job item', () => {
        const scene = claimRewardScene(
            mission({
                kind: 'player-rescue',
                type: 'rescue',
                client: 'Team Sparks',
                target: 'Pikachu',
                reward: { money: 0, rp: 30, item: 'reviver_seed', bonusItem: 'joy_seed' },
            }),
        );
        expect(scene.thankers).toEqual([
            {
                species: 'Pikachu',
                lines: [
                    { key: 'story.reward.thanks.rescue.1', emotion: 'Joyous' },
                    // The SOS offer is named in the thanks (owner 2026-12-02)
                    { key: 'story.reward.thanks.rescue.offer', params: { item: 'joy_seed' } },
                ],
            },
        ]);
        expect(scene.rewards).toEqual([
            { kind: 'item', itemId: 'reviver_seed' },
            { kind: 'item', itemId: 'joy_seed' },
            { kind: 'rp', amount: 30 },
        ]);
    });

    it('a points-only rescue: says another rescuer reached the team first, and hands over the rank points alone', () => {
        const scene = claimRewardScene(
            mission({
                kind: 'player-rescue',
                type: 'rescue',
                client: 'Team Sparks',
                target: 'Pikachu',
                reward: { money: 0, rp: 30, item: 'reviver_seed', bonusItem: 'joy_seed' },
            }),
            undefined,
            undefined,
            { pointsOnly: true },
        );
        expect(scene.thankers).toEqual([
            {
                species: 'Pikachu',
                lines: [
                    { key: 'story.reward.thanks.rescue.1', emotion: 'Joyous' },
                    { key: 'story.reward.thanks.rescue.points-only' },
                ],
            },
        ]);
        expect(scene.rewards).toEqual([{ kind: 'rp', amount: 30 }]);
    });

    it.each([false, true])('a points-only rescue whose reward is still on offer (rpWithheld %s): thanks alone, and never that another rescuer got it', rpWithheld => {
        const rp = rpWithheld ? 0 : 30;
        const scene = claimRewardScene(
            mission({ kind: 'player-rescue', type: 'rescue', target: 'Pikachu', reward: { money: 0, rp, item: 'reviver_seed' } }),
            undefined,
            undefined,
            { pointsOnly: true, rewardLeft: true, rpWithheld },
        );
        expect(scene.thankers).toEqual([
            { species: 'Pikachu', lines: [{ key: 'story.reward.thanks.rescue.1', emotion: 'Joyous' }] },
        ]);
        expect(scene.rewards).toEqual(rpWithheld ? [] : [{ kind: 'rp', amount: 30 }]);
    });

    it('a points-only rescue past the pair caps (#6390): thanks without promising points, and hands over nothing', () => {
        const scene = claimRewardScene(
            mission({
                kind: 'player-rescue',
                type: 'rescue',
                client: 'Team Sparks',
                target: 'Pikachu',
                reward: { money: 0, rp: 0, item: 'reviver_seed' },
            }),
            undefined,
            undefined,
            { pointsOnly: true, rpWithheld: true },
        );
        expect(scene.thankers[0].lines).toEqual([
            { key: 'story.reward.thanks.rescue.1', emotion: 'Joyous' },
            { key: 'story.reward.thanks.rescue.no-points' },
        ]);
        expect(scene.rewards).toEqual([]);
    });

    it('a full rescue past the pair caps hands over its items and no rank points', () => {
        const scene = claimRewardScene(
            mission({
                kind: 'player-rescue',
                type: 'rescue',
                target: 'Pikachu',
                reward: { money: 0, rp: 0, item: 'reviver_seed' },
            }),
            undefined,
            undefined,
            { rpWithheld: true },
        );
        expect(scene.thankers[0].lines[1]).toEqual({ key: 'story.reward.thanks.rescue.2' });
        expect(scene.rewards).toEqual([{ kind: 'item', itemId: 'reviver_seed' }]);
    });

    it('pointsOnly means nothing to a job that is not a player rescue', () => {
        const scene = claimRewardScene(
            mission({ reward: { money: 300, rp: 20, item: 'oran_berry' } }),
            undefined,
            undefined,
            { pointsOnly: true },
        );
        expect(scene.rewards).toHaveLength(3);
    });

    it("a code rescue's placeholder target stages nobody, but still hands over", () => {
        const scene = claimRewardScene(
            mission({ kind: 'player-rescue', type: 'rescue', target: 'Substitute' }),
        );
        expect(scene.thankers).toEqual([]);
        expect(scene.rewards).toHaveLength(2);
    });
});
