import type { TypeName } from '@pkmn/data';
import type { DungeonEntity } from '../../dungeon/lib/turn-system/entity-types';
import type { ColosseumEvent, ColosseumHit, ColosseumReactions } from '../lib/colosseum-types';

/**
 * The sim's turn log, annotated with what the screen shows (doc 64 §3.4,
 * "one timeline with the dungeon"). Presenter-side only: the sim and its
 * fingerprint never see these fields, so `simVersion` cannot move.
 *
 * - `hit.hp`: the target's HP once the hit lands (on a multi-hit, only the
 *   target's last hit of the strike carries it);
 * - `hit.order`: the hit's place in an area move's target order (doc 64
 *   §11.3), which the presenter staggers it by;
 * - `hit.self*`: what that hit did back to the attacker (Rough Skin,
 *   Liquid Ooze, Static, a drain: the sim's side record,
 *   `ColosseumSim.reactions`), shown at that hit (§11.4);
 * - `strike.type`: the type the strike had (`ColosseumSim.strikeTypes`),
 *   which its effect is drawn from (`userMoveEffect`);
 * - `strike.self`: the attacker's HP after a strike that changed it in a
 *   way no hit accounts for (recoil after the last target, Explosion), from
 *   what the turn left it on;
 * - `turn.st` / `turn.hp`: every standing fighter's statuses and HP at the
 *   turn's end, so the bars and badge rows end each turn on the sim's truth.
 */
export type ShownHit = ColosseumHit & {
    hp?: number;
    /** The target's place in the strike's area order, from 0 (absent: 0). A multi-hit's repeat on a target keeps its place. */
    order?: number;
    /** The attacker's HP once this hit's reaction settled. */
    selfHp?: number;
    /** What the attacker lost at this hit (absent: none). */
    selfDmg?: number;
    /** What the attacker regained at this hit (a drain). */
    selfHealed?: number;
    /** Statuses the attacker caught at this hit. */
    selfStatus?: string[];
    /** The attacker's stage changes at this hit. */
    selfStages?: Record<string, number>;
    /** The target's ability that did it. */
    selfAbility?: string;
};
type Strike = Extract<ColosseumEvent, { k: 'strike' }>;
type Turn = Extract<ColosseumEvent, { k: 'turn' }>;
export type ShownStrike = Omit<Strike, 'hits'> & { hits: ShownHit[]; self?: number; type?: TypeName };
export type ShownTurnMark = Turn & { st?: Record<string, string[]>; hp?: Record<string, number> };
export type ShownEvent = Exclude<ColosseumEvent, { k: 'strike' } | { k: 'turn' }> | ShownStrike | ShownTurnMark;

type Body = Pick<DungeonEntity, 'id' | 'stats' | 'statuses'>;

/**
 * Annotate one turn's events. `before` is each fighter's HP when the turn
 * began; `after` is the sim's entities once `step()` returned; `reactions`
 * is the sim's side record of what each hit did to its attacker
 * (`ColosseumSim.reactions`, read with that `step()`), and `types` its
 * record of each strike's type. Pure.
 */
export function annotateTurn(
    events: readonly ColosseumEvent[],
    before: ReadonlyMap<string, number>,
    after: readonly Body[],
    reactions: ColosseumReactions = new Map(),
    types: ReadonlyMap<number, TypeName> = new Map(),
): ShownEvent[] {
    const truth = new Map(after.map(e => [e.id, Math.max(0, e.stats.hp)]));
    const max = new Map(after.map(e => [e.id, e.stats.maxHp]));
    const clamp = (id: string, hp: number) => Math.max(0, Math.min(max.get(id) ?? hp, hp));

    // Pass 1: what the log and the hits' reactions explain. What they do not
    // (recoil after the last target, Explosion, a strike outside the area
    // loop) is the attacker's own doing, so it rides on its last strike.
    const run = new Map(before);
    const lastStrike = new Map<string, number>();
    events.forEach((e, i) => {
        if (e.k === 'strike') {
            lastStrike.set(e.id, i);
            const back = reactions.get(i);
            e.hits.forEach((h, j) => {
                if (!h.miss) run.set(h.id, clamp(h.id, (run.get(h.id) ?? 0) - h.dmg + (h.healed ?? 0)));
                const r = back?.get(j);
                if (r?.hp !== undefined) run.set(e.id, clamp(e.id, r.hp));
            });
        } else if (e.k === 'tick') {
            run.set(e.id, clamp(e.id, (run.get(e.id) ?? 0) - e.dmg + (e.healed ?? 0)));
        } else if (e.k === 'item') {
            for (const fx of e.effects) run.set(fx.id, clamp(fx.id, (run.get(fx.id) ?? 0) - (fx.dmg ?? 0) + (fx.healed ?? 0)));
        }
    });
    const residual = new Map<string, number>();
    for (const [id, hp] of truth) {
        const d = hp - (run.get(id) ?? hp);
        if (d !== 0 && lastStrike.has(id)) residual.set(id, d);
    }

    // Pass 2: the same walk, writing each landing's HP.
    const hp = new Map(before);
    return events.map((e, i): ShownEvent => {
        if (e.k === 'strike') {
            const hits: ShownHit[] = e.hits.map(h => ({ ...h }));
            const lastFor = new Map<string, number>();
            const order = new Map<string, number>();
            const back = reactions.get(i);
            hits.forEach((h, j) => {
                if (!order.has(h.id)) order.set(h.id, order.size);
                const at = order.get(h.id)!;
                if (at > 0) h.order = at;
                if (!h.miss) {
                    hp.set(h.id, clamp(h.id, (hp.get(h.id) ?? 0) - h.dmg + (h.healed ?? 0)));
                    lastFor.set(h.id, j);
                }
                const r = back?.get(j);
                if (!r) return;
                if (r.hp !== undefined) {
                    const was = hp.get(e.id) ?? 0;
                    const now = clamp(e.id, r.hp);
                    hp.set(e.id, now);
                    h.selfHp = now;
                    if (now < was) h.selfDmg = was - now;
                    if (now > was) h.selfHealed = now - was;
                }
                if (r.status?.length) h.selfStatus = [...r.status];
                if (r.stages) h.selfStages = { ...r.stages };
                if (r.ability) h.selfAbility = r.ability;
            });
            for (const [id, j] of lastFor) hits[j]!.hp = hp.get(id)!;
            const type = types.get(i);
            const out: ShownStrike = { ...e, hits, ...(type ? { type } : {}) };
            const d = lastStrike.get(e.id) === i ? residual.get(e.id) : undefined;
            if (d !== undefined) {
                hp.set(e.id, clamp(e.id, (hp.get(e.id) ?? 0) + d));
                out.self = hp.get(e.id)!;
                // A hit on itself already named the old value: keep them one.
                const own = lastFor.get(e.id);
                if (own !== undefined) hits[own]!.hp = out.self;
            }
            return out;
        }
        if (e.k === 'tick') {
            hp.set(e.id, clamp(e.id, (hp.get(e.id) ?? 0) - e.dmg + (e.healed ?? 0)));
            return e;
        }
        if (e.k === 'item') {
            // A seed or an orb moves HP itself (no tick beside it).
            for (const fx of e.effects) hp.set(fx.id, clamp(fx.id, (hp.get(fx.id) ?? 0) - (fx.dmg ?? 0) + (fx.healed ?? 0)));
            return e;
        }
        if (e.k === 'turn') {
            const st: Record<string, string[]> = {};
            const hpAt: Record<string, number> = {};
            for (const b of after) {
                if (b.stats.hp <= 0) continue;
                hpAt[b.id] = b.stats.hp;
                if (b.statuses?.length) st[b.id] = b.statuses.map(s => s.type);
            }
            return { ...e, st, hp: hpAt };
        }
        return e;
    });
}
