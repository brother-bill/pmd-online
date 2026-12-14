import type {
    CreditsRollAct,
    CreditsRollData,
    CreditsRollLine,
    CreditsRollVow,
} from '../../../../../core/dialogs/credits-roll.dialog';
import type { CreditText, CreditsData } from '../../../../../shared/lib/credits/notice-credits';

/**
 * One block of the name list. `headingKey` is a pack key (the Settings
 * credits' own headings), `heading` a notice section's heading, which is
 * English data like every name under it. `continued` is a later page of the
 * same list: it shows no heading of its own.
 */
export interface CreditsRollNames {
    readonly headingKey?: string;
    readonly heading?: string;
    readonly names: readonly string[];
    readonly continued: boolean;
    /** Artists SpriteCollab knows only by a Discord ID, said after the last page of their list. */
    readonly unnamed?: number;
}

/** One block of the roll, in the order it rolls; a page when motion is reduced. */
export type CreditsRollPanel =
    | { readonly kind: 'title' }
    | { readonly kind: 'told'; readonly line: CreditsRollLine }
    | { readonly kind: 'act'; readonly act: CreditsRollAct }
    | { readonly kind: 'vows'; readonly vows: readonly CreditsRollVow[] }
    | { readonly kind: 'names'; readonly list: CreditsRollNames }
    | { readonly kind: 'end' };

/** A credit's text with its links dropped: the roll shows names, never a link. */
function plain(text: CreditText): string {
    return text.map(span => span.text).join('').trim();
}

/** `names` in pages of at most `size`, the first carrying the heading. */
function paged(
    list: Omit<CreditsRollNames, 'names' | 'continued' | 'unnamed'>,
    names: readonly string[],
    size: number,
    unnamed = 0,
): CreditsRollNames[] {
    const step = Math.max(1, Math.floor(size));
    const pages: CreditsRollNames[] = [];
    for (let at = 0; at < names.length; at += step) {
        pages.push({ ...list, names: names.slice(at, at + step), continued: at > 0 });
    }
    if (unnamed > 0) {
        if (pages.length === 0) pages.push({ ...list, names: [], continued: false });
        const last = pages.length - 1;
        pages[last] = { ...pages[last], unnamed };
    }
    return pages;
}

/**
 * The name list out of the generated credits (the same data Settings →
 * Credits shows): the sprite and portrait artists, everyone credited on a
 * file by role, then each notice section whose works name an author, as
 * "work — author". Licenses, sources and versions stay in Settings, which
 * the roll's last panel points to.
 */
export function creditsRollNames(credits: CreditsData, namesPerPanel: number): CreditsRollNames[] {
    const lists: CreditsRollNames[] = [
        ...paged(
            { headingKey: 'story.settings.credits.spriteArtists' },
            credits.spriteArtists.names,
            namesPerPanel,
            credits.spriteArtists.unnamed,
        ),
        ...paged(
            { headingKey: 'story.settings.credits.fileCredits' },
            credits.assetRoles.map(role => `${role.role}: ${role.names.join(', ')}`),
            namesPerPanel,
        ),
    ];
    for (const section of credits.notices) {
        const authored = section.blocks.flatMap(block =>
            block.kind === 'entries'
                ? block.entries.flatMap(entry => {
                      const author = entry.fields.find(field => /^author/i.test(field.label));
                      return author ? [`${plain(entry.work)} — ${plain(author.value)}`] : [];
                  })
                : [],
        );
        lists.push(...paged({ heading: section.heading }, authored, namesPerPanel));
    }
    return lists;
}

/**
 * The roll, in order (doc 71 A4-6a): the title, the Partner's first line,
 * each finished act's stills, the second line, the vows, the third line,
 * the name list and the end. A block with nothing in it is left out and
 * the lines keep their order; a fourth line or more would follow the third.
 */
export function creditsRollPanels(data: CreditsRollData, credits: CreditsData, namesPerPanel: number): CreditsRollPanel[] {
    const told = (index: number): CreditsRollPanel[] => {
        const line = data.told[index];
        return line ? [{ kind: 'told', line }] : [];
    };
    return [
        { kind: 'title' },
        ...told(0),
        ...data.acts.filter(act => act.stills.length > 0).map((act): CreditsRollPanel => ({ kind: 'act', act })),
        ...told(1),
        ...(data.vows.length > 0 ? [{ kind: 'vows', vows: data.vows } as const] : []),
        ...told(2),
        ...data.told.slice(3).map((line): CreditsRollPanel => ({ kind: 'told', line })),
        ...creditsRollNames(credits, namesPerPanel).map((list): CreditsRollPanel => ({ kind: 'names', list })),
        { kind: 'end' },
    ];
}
