import { portraitOf, speciesPortrait, type PortraitSubject } from '../../../../shared/lib/portraits/species-portrait';
import type { StorySpeakerInfo } from '../../../story/lib/story-script';

/**
 * Nib's stash labels as a panel (doc 70 §14 item 7: "a list panel of
 * labeled keepsakes (portrait + label)"): what A3-3b and A3-4a put up over
 * the hideout painting while the labels are read, and what
 * `StashLabelsOverlayComponent` draws. The story box still says each label
 * as a narrator line; the panel is the shelf they are read off.
 *
 * Every client plays its own copy of a story scene, so nothing here goes
 * over the wire. The district's story host takes the panel down when a
 * scene ends, however it ends.
 */

/** One labeled keepsake: the label's own story key, and whose face (null: the label names nobody with one). */
export interface StashLabelRow {
    /** The label's line key (`story.act3.stash.label.*`), resolved by the overlay. */
    readonly key: string;
    /** Its params (`{{partner}}`). */
    readonly params?: Readonly<Record<string, string>>;
    readonly portrait: PortraitSubject | null;
}

/** The panel on screen: its rows, and the one being read (null: none singled out). */
export interface StashLabelsView {
    readonly rows: readonly StashLabelRow[];
    readonly highlight: number | null;
}

/**
 * What a cutscene's context offers its scene. Each call returns at once (the
 * overlay fades on its own); `show` replaces any panel up, `highlight` marks
 * one row of the panel up (nothing when none is), and `hide` takes it down.
 */
export interface StashLabelsStage {
    show(rows: readonly StashLabelRow[], highlight?: number | null): void;
    highlight(index: number | null): void;
    hide(): void;
}

/** The panel's heading, read before its rows. */
export const STASH_LABELS_TITLE_KEY = 'story.act3.stash.panel.title';

/** The four labels, in the order the narrator reads them (A3-3b's `labels` block). */
export const STASH_LABEL_KEYS = [
    'story.act3.stash.label.1',
    'story.act3.stash.label.2',
    'story.act3.stash.label.3',
    'story.act3.stash.label.4',
] as const;

/**
 * The stash's rows. Latias's and Whiscash's keepsakes show those species'
 * base faces: the label names the owner, not a Pokémon anybody has (the
 * Latias of A3-3c is the story's NPC). The old dear on Canal Street has no
 * species, so her row has no face. The cushion is the Partner's, so it wears
 * the Partner's own coat (`portraitOf`), and names them by `{{partner}}`.
 */
export function stashLabelRows(partner: Pick<StorySpeakerInfo, 'species' | 'shiny' | 'name'>): StashLabelRow[] {
    const [latias, whiscash, canal, cushion] = STASH_LABEL_KEYS;
    return [
        { key: latias, portrait: speciesPortrait('Latias') },
        { key: whiscash, portrait: speciesPortrait('Whiscash') },
        { key: canal, portrait: null },
        { key: cushion, params: { partner: partner.name }, portrait: portraitOf(partner) },
    ];
}

/**
 * The cues that keep a label's row singled out while its line is up, as
 * `cueLines`' index-keyed cues: a line whose key is a label highlights that
 * label's row. Keyed by the line, not its place, as `storyMapCues` is. No
 * stage, no cues.
 */
export function stashLabelCues(
    stage: StashLabelsStage | undefined,
    table: readonly { readonly key: string }[],
): Record<number, () => void> {
    const cues: Record<number, () => void> = {};
    if (!stage) return cues;
    for (const [i, line] of table.entries()) {
        const row = (STASH_LABEL_KEYS as readonly string[]).indexOf(line.key);
        if (row >= 0) cues[i] = () => stage.highlight(row);
    }
    return cues;
}
