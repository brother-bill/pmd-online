import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import type { DistrictStationDef } from './district-stations';

/**
 * Walk-up things on a town map that are NOT a counter (ticket #1887).
 *
 * Until this file the only thing that took the `[E]` prompt was a
 * `DistrictStationDef`, and a station is a SERVICE: a keeper, a dialog of
 * its own, a Charter gate. Townsfolk who only say something, and points of
 * interest that only show something, have none of that — so they are their
 * own row, with exactly four things they can do (`InteractableResponse`):
 *
 * - `talk` — one line out of an ordered list, in the story dialog (the DOM
 *   box: keyboard, gamepad and screen reader all reach it);
 * - `emote` — a row of the emote catalogue, on the scene's emote stage;
 * - `service` — open a station that ALREADY exists on the same map, so a
 *   townsfolk can send you to a real counter. Never a new service: anything
 *   that is a service is a station;
 * - `card` — the player card of somebody this body stands in for (a
 *   guildmate in the hall's corner, doc 102 §4), which only the map knows.
 *
 * The rows are declared by the maps (and by a station's `StationSitter`); the
 * scene keeps them in an `InteractableRegistry` per visit and hands any key
 * this file recognises to `runInteractable`, before a subclass's
 * `openStation` ever sees it.
 *
 * Free of Phaser and of Angular like `district-stations.ts`, for the same
 * reason: the decisions — which key is whose, which line plays, whether
 * anything plays at all — are specced here against stubs, without standing
 * up a scene. Interactions are LOCAL: nothing here sends a frame, so there is
 * no party channel and nothing for `parse.ts` to validate.
 */

/** The two families an interactable key is namespaced under. */
export const INTERACTABLE_KINDS = ['npc', 'poi'] as const;
export type InteractableKind = (typeof INTERACTABLE_KINDS)[number];

/** The generic walk-up label for anybody you can talk to. */
export const TALK_TO_KEY = 'story.town.talkTo';

/**
 * An i18n key and its params. A param whose value is a SPECIES name goes in
 * `speciesParams` instead, and is localised at render time through
 * `StoryStateService.speciesName` — the way a station's daily visitor is
 * named, and why a language switch renames them.
 */
export interface InteractableLabel {
    key: string;
    params?: Readonly<Record<string, string>>;
    speciesParams?: Readonly<Record<string, string>>;
}

/** How a talk row picks its line. */
export type TalkLinePick = 'cycle' | 'daily';

/** Whose face the dialog shows: a species and its portrait id. */
export interface InteractableSpeaker {
    /** Species name — the portrait box names them through `speciesName`. */
    species: string;
    /** National dex number, the portrait id. */
    dexNo: number;
    /** Portrait emotion; the dialog falls back when a species lacks it. */
    emotion?: string;
    /**
     * The coat their body wears, so the face matches it (`StorySpeaker.variant`,
     * `PortraitCoat`). Spelled out here: this file imports nothing it need not.
     */
    variant?: { shiny?: boolean; variantId?: string; female?: boolean };
}

/** A choice offered only on its explicit prompt line; never inferred from prose. */
export interface InteractableChoice {
    id: string;
    prompt: string;
    options: readonly { key: string; label: string; reply: string }[];
    /** One extra greeting at the first question this visit for an old saved answer. */
    legacy?: { id: string; is: string; line: string };
}

export interface InteractableTalk {
    kind: 'talk';
    choice?: InteractableChoice;
    /** `story.*` keys, in order. One plays per interaction. */
    lines: readonly string[];
    /**
     * `cycle` (the default): the next line each time they are spoken to,
     * starting over every visit. `daily`: the same line all game day, a
     * different one tomorrow (`dailyLineIndex`).
     */
    pick?: TalkLinePick;
    /** The portrait; omit for a line with no face (a sign, a notice). */
    speaker?: InteractableSpeaker;
    /**
     * Turn to face the leader while talking, then back to their own facing.
     * On by default for anything with a body; `false` for one that should
     * stay as it is (asleep, or bent over a board).
     */
    faceSpeaker?: boolean;
}

export interface InteractableEmote {
    kind: 'emote';
    /** A row of `EMOTE_REGISTRY`; an id it does not know plays nothing. */
    emoteId: string;
}

export interface InteractableService {
    kind: 'service';
    /** A station key on the SAME map; anything else plays nothing. */
    station: string;
}

/** Open the card of whoever or whatever this stands for (a player's, a Guild's): the map answers whose (`InteractableHost.openCard`). */
export interface InteractableCard {
    kind: 'card';
}

export type InteractableResponse = InteractableTalk | InteractableEmote | InteractableService | InteractableCard;

/** One walk-up thing on a map that is not a counter. */
export interface DistrictInteractable {
    /** `npc:<map>:<id>` or `poi:<map>:<id>` — see `interactableKey`. */
    key: string;
    x: number;
    y: number;
    /** The walk-up prompt, without the `[E]`. */
    label: InteractableLabel;
    /** How far over its point the label hangs, for a tall prop. Absent, `PROMPT_LIFT_PX.target`. */
    labelLiftPx?: number;
    /**
     * Where its art is drawn, for one with no body that is bigger than a
     * point (the Landing's lantern wall): a click or a tap anywhere on it
     * means it. Absent, near its point.
     */
    clickBox?: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
    response: InteractableResponse;
}

/**
 * The key for an interactable. Namespaced so it can never be a station's:
 * no station key has a colon in it (`district-interactables.spec.ts` holds
 * every map's table to that), so the two can share the prompt's one
 * `nearestTarget` and still never be mistaken for each other.
 */
export function interactableKey(kind: InteractableKind, map: string, id: string): string {
    return `${kind}:${map}:${id}`;
}

const INTERACTABLE_KEY = new RegExp(`^(${INTERACTABLE_KINDS.join('|')}):[^:]+:.+$`);

/** Is this prompt key an interactable's (and so never a station's)? */
export function isInteractableKey(key: string): boolean {
    return INTERACTABLE_KEY.test(key);
}

/** The label's params, with each species param localised. */
export function resolveLabelParams(
    label: InteractableLabel,
    speciesName: (species: string) => string,
): Record<string, string> {
    const params: Record<string, string> = { ...label.params };
    for (const [name, species] of Object.entries(label.speciesParams ?? {})) {
        params[name] = speciesName(species);
    }
    return params;
}

/**
 * Which line a `daily` row plays on `day` (a `YYYY-MM-DD` game day).
 *
 * Seeded by the key AND the day, so two townsfolk with the same lines do not
 * say the same thing in unison, and every player in the party hears the same
 * line from the same body that day. `hashString`/`mulberry32` from
 * pmd-contracts, never the gameplay RNG: a chat with a neighbour must not
 * spend a draw a dungeon floor is counting on.
 */
export function dailyLineIndex(key: string, day: string, count: number): number {
    if (count <= 0) return -1;
    return Math.floor(mulberry32(hashString(`${key}|${day}`))() * count);
}

/** The line a `cycle` row plays on its `talks`-th interaction this visit. */
export function cycleLineIndex(talks: number, count: number): number {
    if (count <= 0) return -1;
    return ((talks % count) + count) % count;
}

/** The line a talk row plays now, or null when it has none. */
export function pickTalkLine(
    talk: InteractableTalk,
    at: { key: string; talks: number; day: string },
): string | null {
    const count = talk.lines.length;
    const index =
        talk.pick === 'daily'
            ? dailyLineIndex(at.key, at.day, count)
            : cycleLineIndex(at.talks, count);
    return talk.lines[index] ?? null;
}

/**
 * One visit's interactables, and how often each has been talked to.
 *
 * `Body` is whatever the scene draws for one (a sprite and its driver);
 * kept generic so this stays Phaser-free. Cleared with the visit — a scene
 * instance is reused across transitions, and a registry that survived one
 * would offer the last map's townsfolk on this one.
 */
export class InteractableRegistry<Body = unknown> {
    private readonly entries = new Map<string, { def: DistrictInteractable; body?: Body }>();
    private readonly talks = new Map<string, number>();

    /** Register (or replace) one. A key outside the namespace is a content bug. */
    add(def: DistrictInteractable, body?: Body): void {
        if (!isInteractableKey(def.key)) {
            throw new Error(
                `interactable key '${def.key}' is not namespaced (npc:<map>:<id> / poi:<map>:<id>)`,
            );
        }
        this.entries.set(def.key, { def, body });
    }

    remove(key: string): void {
        this.entries.delete(key);
        this.talks.delete(key);
    }

    clear(): void {
        this.entries.clear();
        this.talks.clear();
    }

    get(key: string): DistrictInteractable | undefined {
        return this.entries.get(key)?.def;
    }

    bodyOf(key: string): Body | undefined {
        return this.entries.get(key)?.body;
    }

    get size(): number {
        return this.entries.size;
    }

    /** Every registered body, for whatever has to walk them all. */
    *bodies(): Generator<[string, Body]> {
        for (const [key, entry] of this.entries) {
            if (entry.body !== undefined) yield [key, entry.body];
        }
    }

    /** Walk-up prompt targets, shaped like a station's. */
    targets(): Pick<DistrictInteractable, 'key' | 'x' | 'y' | 'labelLiftPx' | 'clickBox'>[] {
        return [...this.entries.values()].map(({ def }) => ({
            key: def.key,
            x: def.x,
            y: def.y,
            ...(def.labelLiftPx !== undefined ? { labelLiftPx: def.labelLiftPx } : {}),
            ...(def.clickBox ? { clickBox: def.clickBox } : {}),
        }));
    }

    /** How many times `key` has been talked to this visit; counts this one. */
    takeTalk(key: string): number {
        const talks = this.talks.get(key) ?? 0;
        this.talks.set(key, talks + 1);
        return talks;
    }
}

/** What `runInteractable` needs from the scene. */
export interface InteractableHost {
    /**
     * The scene's interaction gate, the one a station walk-up is refused by:
     * `dialogBusy`, `cutsceneActive` or `isUiCaptured()`.
     */
    blocked(): boolean;
    /** Does this map have a station with this key? */
    hasStation(key: string): boolean;
    openStation(key: string): Promise<void>;
    /** Today's game day, `YYYY-MM-DD`. */
    day(): string;
    /** Hold (or release) the walker and every other walk-up for a talk. */
    setBusy(busy: boolean): void;
    /**
     * Turn this interactable's body to face the leader. Resolves the call
     * that turns it back, or null for one with no body.
     */
    faceLeader(key: string): (() => void) | null;
    say(lineKey: string, talk: InteractableTalk, firstTalk?: boolean): Promise<void | Record<string, string>>;
    /** Captured visit/body/busy ownership. The returned predicate must survive awaits. */
    ownsInteraction?(key: string): () => boolean;
    /** Result ownership also captures save/account state; cleanup keeps visit ownership. */
    ownsResult?(key: string): () => boolean;
    /** Persist a validated answer under the same ownership and save queue barrier. */
    recordChoice?(id: string, value: string, owned: () => boolean): Promise<boolean>;
    emote(key: string, emoteId: string): void;
    /** Put up the player card a `card` row stands for; false when there is none. */
    openCard?(key: string): boolean;
}

/**
 * Do what pressing `[E]` at this interactable does. Resolves true when
 * something played; false when the key is unknown, the gate is shut, or the
 * row points at nothing (no lines, a station this map does not have).
 */
export async function runInteractable(
    registry: InteractableRegistry<unknown>,
    key: string,
    host: InteractableHost,
): Promise<boolean> {
    const def = registry.get(key);
    if (!def || host.blocked()) return false;
    const response = def.response;
    switch (response.kind) {
        case 'service':
            if (!host.hasStation(response.station)) return false;
            await host.openStation(response.station);
            return true;
        case 'emote':
            host.emote(key, response.emoteId);
            return true;
        case 'card':
            return host.openCard?.(key) ?? false;
        case 'talk': {
            const talks = registry.takeTalk(key);
            const line = pickTalkLine(response, {
                key,
                talks,
                day: host.day(),
            });
            if (!line) return false;
            const ownsVisit = host.ownsInteraction?.(key) ?? (() => true);
            const ownsResult = host.ownsResult?.(key) ?? ownsVisit;
            const owned = () => {
                if (!ownsResult()) return false;
                const live = registry.get(key);
                // A story revision rebuilds an equivalent definition after saving.
                // The same authored choice/lines on the same owned body may finish;
                // a different set or response must not receive this old answer.
                return live === def || (response.choice !== undefined && live?.response.kind === 'talk' &&
                    live.response.choice === response.choice && live.response.lines === response.lines);
            };
            host.setBusy(true);
            const turnBack = response.faceSpeaker === false ? null : host.faceLeader(key);
            try {
                const result = await host.say(line, response, talks === 0);
                if (!owned()) return true;
                const choice = response.choice;
                if (choice && line === choice.prompt) {
                    const answer = result?.[choice.id];
                    const option = choice.options.find(option => option.key === answer);
                    if (!option || !host.recordChoice) return true;
                    const recorded = await host.recordChoice(choice.id, option.key, owned);
                    if (recorded && owned()) await host.say(option.reply, response);
                }
            } finally {
                if (ownsVisit()) {
                    turnBack?.();
                    host.setBusy(false);
                }
            }
            return true;
        }
    }
}

/**
 * The interactable a station's sitter declares (`StationSitter.talk`), at
 * its seat: named "Talk to <species>", speaking with the sitter's own face
 * unless the row names another. Null for a sitter with nothing to say.
 */
export function sitterInteractable(
    map: string,
    station: DistrictStationDef,
    seat: { x: number; y: number },
): DistrictInteractable | null {
    const sitter = station.sitter;
    if (!sitter?.talk) return null;
    return {
        key: interactableKey('npc', map, station.key),
        x: seat.x,
        y: seat.y,
        label: { key: TALK_TO_KEY, speciesParams: { name: sitter.npcName } },
        response: {
            ...sitter.talk,
            kind: 'talk',
            speaker: sitter.talk.speaker ?? {
                species: sitter.npcName,
                dexNo: Number(sitter.npcId),
            },
        },
    };
}
