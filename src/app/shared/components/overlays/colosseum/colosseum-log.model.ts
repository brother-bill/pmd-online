import type { ColosseumSide } from '../../../lib/colosseum/colosseum-types';
import type { ShownEvent as ColosseumEvent, ShownHit } from '../../../../core/services/colosseum/colosseum-shown';

/**
 * The Colosseum's battle log (owner 2026-10-26: "who used what on whom, the
 * damage, the knock-outs, the kit"). The scene turns each played turn's
 * events into keyed lines and the HUD resolves them at render time, the
 * dungeon log's rule (doc 30 §1.7): a language switch re-translates the
 * scrollback. Params are names and numbers; species and move names come
 * from the registries, as in the dungeon.
 */

/** Line kinds, each `story.colosseum.log.<kind>`. */
export const LOG_KINDS = [
    'turn',
    'hit',
    'miss',
    'status',
    'used',
    'healed',
    'hurtBy',
    'statusBy',
    'recoil',
    'tick',
    'regen',
    'faint',
    'ko',
    'kit',
    'item',
    'itemHit',
    'hopBell',
    'hopClaim',
    'hopRelease',
    'endWin',
    'endDraw',
    'endLimit',
] as const;
/**
 * A kit effect firing in the bout (a Focus Sash holding, a revive, a
 * reinforcement arriving): its text is `story.colosseum.kitEvent.<effect>`
 * (`kitEventKey`), with the effect in the line's params.
 */
export type LogKind = (typeof LOG_KINDS)[number] | 'kitEvent';

/** Chips after a line: `story.colosseum.log.tag.<tag>`. */
export const LOG_TAGS = ['crit', 'super', 'weak'] as const;
export type LogTag = (typeof LOG_TAGS)[number];

export interface ColosseumLogLine {
    /** Unique within a bout (the list's track key). */
    seq: number;
    turn: number;
    kind: LogKind;
    params: Record<string, string | number>;
    /** The side of the line's subject (its colour chip), if it has one. */
    side?: ColosseumSide;
    tags?: LogTag[];
}

export interface LogFighter {
    /** Species, plus "#n" when the side fields more than one of it. */
    label: string;
    side: ColosseumSide;
}

/**
 * A label per fighter. One Tyranitar is "Tyranitar"; three Machop on a
 * side are "Machop #1".."#3", numbered in roster order, so a line can be
 * traced to a body even at 30 a side.
 */
export function logRoster(
    opening: readonly { id: string; speciesName: string }[],
    sides: ReadonlyMap<string, ColosseumSide>,
): Map<string, LogFighter> {
    const counts = new Map<string, number>();
    for (const e of opening) {
        const key = `${sides.get(e.id)}:${e.speciesName}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const seen = new Map<string, number>();
    const out = new Map<string, LogFighter>();
    for (const e of opening) {
        const side = sides.get(e.id) ?? 'red';
        const key = `${side}:${e.speciesName}`;
        const n = (seen.get(key) ?? 0) + 1;
        seen.set(key, n);
        out.set(e.id, { label: (counts.get(key) ?? 1) > 1 ? `${e.speciesName} #${n}` : e.speciesName, side });
    }
    return out;
}

/**
 * The moment a line lands on the field (owner 2026-10-27: "the battle log
 * isn't updating all that quickly in real time"): the turn's start, an
 * event of the turn (a strike's hit frame, a faint, a tick), or one hit of
 * a strike (`<event>:<hit>`, when that target's number shows). Indices are
 * into the turn's events as `annotateTurn` hands them to the presenter, so
 * the presenter's own per-hit timeline (`PlayHooks.onShown`) releases each
 * line as its blow lands, at every speed (`LogPacer`).
 */
export type LogCue = string;

/** The cue every turn's header line carries: the turn starting to play. */
export const TURN_START_CUE: LogCue = 'start';

/** The cue for event `ev` of a turn, or for hit `hit` of that strike. */
export function logCue(ev: number, hit?: number): LogCue {
    return hit === undefined ? String(ev) : `${ev}:${hit}`;
}

export interface CuedLogLine {
    line: ColosseumLogLine;
    cue: LogCue;
}

/** A line builder that numbers lines for the bout. */
export class LogWriter {
    private seq = 0;

    constructor(private readonly roster: ReadonlyMap<string, LogFighter>) {}

    private name(id: string): string {
        return this.roster.get(id)?.label ?? id;
    }

    private sideOf(id: string): ColosseumSide | undefined {
        return this.roster.get(id)?.side;
    }

    line(turn: number, kind: LogKind, params: Record<string, string | number> = {}, side?: ColosseumSide, tags?: LogTag[]): ColosseumLogLine {
        return { seq: this.seq++, turn, kind, params, ...(side ? { side } : {}), ...(tags?.length ? { tags } : {}) };
    }

    /**
     * What one hit did back to its attacker (doc 64 §11.4): hurt or
     * statused by the target's ability, recoil, a drain. A stage change has
     * no line of its own.
     */
    private reaction(n: number, who: string, side: ColosseumSide | undefined, target: string, h: ShownHit): ColosseumLogLine[] {
        const out: ColosseumLogLine[] = [];
        const ability = h.selfAbility;
        if (h.selfDmg) {
            out.push(
                ability
                    ? this.line(n, 'hurtBy', { who, target, ability, dmg: h.selfDmg }, side)
                    : this.line(n, 'recoil', { who, dmg: h.selfDmg }, side),
            );
        }
        if (h.selfStatus?.length && ability) out.push(this.line(n, 'statusBy', { who, target, ability }, side));
        if (h.selfHealed) out.push(this.line(n, 'healed', { who, n: h.selfHealed }, side));
        return out;
    }

    /** One turn's lines (`turnCued` without the moments). */
    turn(events: readonly ColosseumEvent[], turnNumber?: number): ColosseumLogLine[] {
        return this.turnCued(events, turnNumber).map(c => c.line);
    }

    /**
     * One turn's lines, each with the moment it lands on the field (`LogCue`).
     * Strikes read "who used what on whom: damage", one line per target; a
     * strike that touches no foe ("used") still says what was used. What a
     * hit did back to the attacker (Rough Skin, Static, recoil) follows
     * that hit's line, on the same moment. Kit
     * regen and condition damage are their own lines; a knock-out names who
     * did it when the sim knows.
     */
    turnCued(events: readonly ColosseumEvent[], turnNumber?: number): CuedLogLine[] {
        const turnEvent = events.find(e => e.k === 'turn');
        const n = turnEvent && turnEvent.k === 'turn' ? turnEvent.n : (turnNumber ?? 0);
        const out: CuedLogLine[] = [{ line: this.line(n, 'turn', { n }), cue: TURN_START_CUE }];
        // A line with no moment of its own (a heal, a kit effect, the end)
        // lands with the line written before it.
        const push = (line: ColosseumLogLine, cue?: LogCue) => out.push({ line, cue: cue ?? out[out.length - 1]!.cue });
        events.forEach((e, ev) => {
            switch (e.k) {
                case 'strike': {
                    const who = this.name(e.id);
                    const side = this.sideOf(e.id);
                    const struck = e.hits.filter(h => h.id !== e.id || h.dmg > 0);
                    if (struck.length === 0) {
                        push(this.line(n, 'used', { who, move: e.move }, side), logCue(ev));
                        for (const h of e.hits) {
                            if (h.healed) push(this.line(n, 'healed', { who: this.name(h.id), n: h.healed }, this.sideOf(h.id)));
                        }
                        break;
                    }
                    for (const h of struck) {
                        const target = this.name(h.id);
                        const cue = logCue(ev, e.hits.indexOf(h));
                        if (h.miss) {
                            push(this.line(n, 'miss', { who, move: e.move, target }, side), cue);
                            continue;
                        }
                        if (h.dmg <= 0) {
                            // A status move (Leer, Growl): it landed, and did no damage.
                            push(this.line(n, 'status', { who, move: e.move, target }, side), cue);
                            if (h.healed) push(this.line(n, 'healed', { who: target, n: h.healed }, this.sideOf(h.id)));
                            continue;
                        }
                        const tags: LogTag[] = [];
                        if (h.crit) tags.push('crit');
                        if (h.eff !== undefined && h.eff > 1) tags.push('super');
                        if (h.eff !== undefined && h.eff < 1) tags.push('weak');
                        push(this.line(n, 'hit', { who, move: e.move, target, dmg: h.dmg }, side, tags), cue);
                        if (h.healed) push(this.line(n, 'healed', { who: target, n: h.healed }, this.sideOf(h.id)));
                        for (const line of this.reaction(n, who, side, target, h)) push(line);
                    }
                    break;
                }
                case 'tick':
                    if (e.healed) push(this.line(n, 'regen', { who: this.name(e.id), n: e.healed }, this.sideOf(e.id)), logCue(ev));
                    if (e.dmg > 0) push(this.line(n, 'tick', { who: this.name(e.id), dmg: e.dmg }, this.sideOf(e.id)), logCue(ev));
                    break;
                case 'faint':
                    push(
                        e.by
                            ? this.line(n, 'ko', { who: this.name(e.id), by: this.name(e.by) }, this.sideOf(e.id))
                            : this.line(n, 'faint', { who: this.name(e.id) }, this.sideOf(e.id)),
                        logCue(ev),
                    );
                    break;
                case 'kit':
                    push(this.line(n, 'kitEvent', { who: this.name(e.id), effect: e.effect }, this.sideOf(e.id)));
                    break;
                case 'item':
                    // A seed or an orb lands before anyone moves: with the
                    // turn's header. `item` is the token id; the panel names it.
                    push(this.line(n, 'item', { side: e.side, item: e.item }, e.side), TURN_START_CUE);
                    for (const fx of e.effects) {
                        if (fx.dmg) push(this.line(n, 'itemHit', { who: this.name(fx.id), dmg: fx.dmg }, this.sideOf(fx.id)));
                        if (fx.healed) push(this.line(n, 'healed', { who: this.name(fx.id), n: fx.healed }, this.sideOf(fx.id)));
                    }
                    break;
                case 'end':
                    if (e.winner) push(this.line(n, 'endWin', { side: e.winner }, e.winner));
                    else push(this.line(n, e.reason === 'turnLimit' ? 'endLimit' : 'endDraw'));
                    break;
                default:
                    break;
            }
        });
        // A turn where nothing landed (everyone stepped) is only its header.
        return out.length > 1 ? out : [];
    }
}
