import type { DungeonEntity } from '../../../shared/lib/dungeon/turn-system/entity-types';
import type { ColosseumEvent, ColosseumHit } from '../../../shared/lib/colosseum/colosseum-types';

/**
 * The sim's turn log, annotated with what the screen shows (doc 64 §3.4,
 * "one timeline with the dungeon"). Presenter-side only: the sim and its
 * fingerprint never see these fields, so `simVersion` cannot move.
 *
 * - `hit.hp`: the target's HP once the hit lands (on a multi-hit, only the
 *   target's last hit of the strike carries it);
 * - `strike.self`: the attacker's HP after a strike that changed it
 *   (recoil, drain, Liquid Ooze), from what the turn left it on;
 * - `turn.st` / `turn.hp`: every standing fighter's statuses and HP at the
 *   turn's end, so the bars and badge rows end each turn on the sim's truth.
 */
export type ShownHit = ColosseumHit & { hp?: number };
type Strike = Extract<ColosseumEvent, { k: 'strike' }>;
type Turn = Extract<ColosseumEvent, { k: 'turn' }>;
export type ShownStrike = Omit<Strike, 'hits'> & { hits: ShownHit[]; self?: number };
export type ShownTurnMark = Turn & { st?: Record<string, string[]>; hp?: Record<string, number> };
export type ShownEvent = Exclude<ColosseumEvent, { k: 'strike' } | { k: 'turn' }> | ShownStrike | ShownTurnMark;

type Body = Pick<DungeonEntity, 'id' | 'stats' | 'statuses'>;

/**
 * Annotate one turn's events. `before` is each fighter's HP when the turn
 * began; `after` is the sim's entities once `step()` returned. Pure.
 */
export function annotateTurn(events: readonly ColosseumEvent[], before: ReadonlyMap<string, number>, after: readonly Body[]): ShownEvent[] {
    const truth = new Map(after.map(e => [e.id, Math.max(0, e.stats.hp)]));
    const max = new Map(after.map(e => [e.id, e.stats.maxHp]));
    const clamp = (id: string, hp: number) => Math.max(0, Math.min(max.get(id) ?? hp, hp));

    // Pass 1: what the log alone explains. What it does not (recoil, drain,
    // abilities) is the attacker's own doing, so it rides on its last strike.
    const run = new Map(before);
    const lastStrike = new Map<string, number>();
    events.forEach((e, i) => {
        if (e.k === 'strike') {
            lastStrike.set(e.id, i);
            for (const h of e.hits) if (!h.miss) run.set(h.id, clamp(h.id, (run.get(h.id) ?? 0) - h.dmg + (h.healed ?? 0)));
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
            hits.forEach((h, j) => {
                if (!h.miss) {
                    hp.set(h.id, clamp(h.id, (hp.get(h.id) ?? 0) - h.dmg + (h.healed ?? 0)));
                    lastFor.set(h.id, j);
                }
            });
            for (const [id, j] of lastFor) hits[j]!.hp = hp.get(id)!;
            const out: ShownStrike = { ...e, hits };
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
