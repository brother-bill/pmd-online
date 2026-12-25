/**
 * The script of `/wiki/moves/` (doc 101 §8, ticket 7): the filters over the
 * list of every move. The build strips its types and writes it as
 * `/static/move-filters.<hash>.js`, loaded with `<script type="module" src>`
 * (`SitePage.script`), so it may import nothing: the learner file's shape is
 * restated below, and `move-filters.spec.ts` feeds it the real one so tsc
 * holds the two equal.
 *
 * `move-list.ts` writes the form, hidden, above the whole list. This shows
 * the form and hides the rows that do not match. What a row says is read from
 * its own cells, so the filters cannot disagree with the list.
 *
 * - **The address.** The filters are the page's query (`?type=fire&how=tm`,
 *   each field's `name`), read on load and rewritten on every change, so the
 *   address bar always holds a link to what is shown. Anything else in the
 *   query, and the fragment, stays.
 * - **The count.** One polite status line says how many moves are left and by
 *   which filters. Typing waits for a pause first, so a screen reader hears
 *   one count, not one a letter.
 * - **Learned by.** Who learns what is a file of its own (`data-learners`),
 *   fetched once, when that filter or "How it learns it" is first used. A
 *   Pokémon counts once its whole name is typed (case, accents, spaces and
 *   hyphens aside); a name nobody has is said so and filters nothing.
 */

/** What the learner file holds (`LearnerFile` in `move-learners.ts`). */
export interface Learners {
    version: number;
    pokemon: string[];
    moves: [name: string, level: number[], tm: number[], egg: number[]][];
}

/** The ways "How it learns it" offers: each one's list in a learner row, and its words in the count. */
const WAYS: Readonly<Record<string, { list: 1 | 2 | 3; words: string }>> = {
    level: { list: 1, words: 'by level' },
    tm: { list: 2, words: 'from a TM' },
    egg: { list: 3, words: 'as an egg move' },
};

/** Every sentence the script can show, beside the count. */
export const MESSAGES = {
    loading: 'Loading who learns each move…',
    failed: 'Who learns each move could not load. Check your connection and try again.',
    unknown: (name: string) => `No Pokémon here is called “${name}”.`,
};

/** How long typing must pause before it filters, in ms. */
export const TYPING_PAUSE_MS = 300;

/** A name as the filters match it: lowercase letters and digits only, accents folded. */
export function nameKey(text: string): string {
    return text
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** A name as the address spells it: `Mr. Mime` is `mr-mime`. */
export function addressName(text: string): string {
    return text
        .normalize('NFKD')
        .replace(/[\u0300-\u036f'’]/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '');
}

/** The count: `17 moves of 892: Fire, learned by Charmander.` */
export function countLine(shown: number, total: number, filters: readonly string[]): string {
    if (filters.length === 0) return `All ${total} moves.`;
    const by = filters.join(', ');
    if (shown === 0) return `No moves match: ${by}.`;
    return `${shown} ${shown === 1 ? 'move' : 'moves'} of ${total}: ${by}.`;
}

/** True when a list of gaps (`toGaps`) holds a position. */
function holds(gaps: readonly number[], position: number): boolean {
    let at = 0;
    for (const gap of gaps) {
        at += gap;
        if (at >= position) return at === position;
    }
    return false;
}

/** The names of the moves one Pokémon learns, or any Pokémon when `position` is null, in one way or in any. */
export function learnedNames(learners: Learners, position: number | null, how: string): Set<string> {
    const lists = how ? [WAYS[how].list] : ([1, 2, 3] as const);
    return new Set(
        learners.moves
            .filter(move => lists.some(list => (position === null ? move[list].length > 0 : holds(move[list], position))))
            .map(([name]) => name),
    );
}

/** The learner file, or null when the text is not one. */
export function readLearners(value: unknown): Learners | null {
    if (typeof value !== 'object' || value === null) return null;
    const { version, pokemon, moves } = value as Partial<Learners>;
    return version === 1 && Array.isArray(pokemon) && Array.isArray(moves) ? { version, pokemon, moves } : null;
}

/** Fetches the learner file. */
export type LoadLearners = (url: string) => Promise<unknown>;

type Field = HTMLInputElement | HTMLSelectElement;

/** Wires the page in `win`; does nothing on a page without `[data-move-filters]`. */
export function installMoveFilters(win: Window, load: LoadLearners, pauseMs = TYPING_PAUSE_MS): void {
    const doc = win.document;
    const root = doc.querySelector<HTMLElement>('[data-move-filters]');
    const form = root?.querySelector('form');
    const status = root?.querySelector<HTMLElement>('[data-move-count]');
    const clear = root?.querySelector<HTMLButtonElement>('[data-move-clear]');
    const table = doc.querySelector<HTMLTableElement>('table.site-move-list');
    if (!root || !form || !status || !clear || !table) return;

    const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const select = (name: string) => form.elements.namedItem(name) as HTMLSelectElement;
    const typed = { name: input('name'), learnedBy: input('learned-by') };
    const picked = { type: select('type'), category: select('category'), power: select('power'), range: select('range'), how: select('how') };
    const fields: Field[] = [...Object.values(typed), ...Object.values(picked)];

    const headings = [...table.tHead!.rows[0].cells].map(th => th.textContent);
    const cell = (row: HTMLTableRowElement, heading: string) => row.cells[headings.indexOf(heading)].textContent ?? '';
    const rows = [...table.tBodies[0].rows].map(row => {
        const name = row.querySelector('a')?.textContent ?? '';
        return { row, name, key: nameKey(name), type: cell(row, 'Type'), category: cell(row, 'Category'), power: cell(row, 'Power'), range: cell(row, 'Range') };
    });

    // ─── Who learns what ───

    let learners: Learners | null = null;
    let loading: Promise<Learners | null> | null = null;
    /** The file, fetched once. A failure is forgotten, so the next use tries again. */
    const fetchLearners = (): Promise<Learners | null> => {
        loading ??= load(root.getAttribute('data-learners') ?? '')
            .then(readLearners, () => null)
            .then(file => {
                if (!file) loading = null;
                else if (!learners) {
                    learners = file;
                    const names = file.pokemon.map(name => {
                        const option = doc.createElement('option');
                        option.value = name;
                        return option;
                    });
                    typed.learnedBy.list?.replaceChildren(...names);
                }
                return file;
            });
        return loading;
    };
    const positionOf = (file: Learners, name: string) => file.pokemon.findIndex(pokemon => nameKey(pokemon) === nameKey(name));

    // ─── The address ───

    const readAddress = (): void => {
        const query = new URLSearchParams(win.location.search);
        for (const field of fields) {
            const value = query.get(field.name) ?? '';
            field.value = value;
            // A select given a value it does not offer shows nothing at all.
            if (field.value !== value) field.value = '';
        }
    };
    const writeAddress = (values: ReadonlyMap<Field, string>): void => {
        const url = new URL(win.location.href);
        for (const field of fields) {
            const value = values.get(field);
            if (value) url.searchParams.set(field.name, value);
            else url.searchParams.delete(field.name);
        }
        if (url.href === win.location.href) return;
        try {
            win.history.replaceState(win.history.state, '', url);
        } catch {
            // Safari refuses more than 100 of these in 30 seconds. The list is still filtered.
        }
    };

    // ─── Filtering ───

    let latest = 0;
    /** Filters the list by the fields as they are now. `write` puts them in the address too. */
    const apply = async (write: boolean): Promise<void> => {
        const run = ++latest;
        const pokemon = typed.learnedBy.value.trim();
        const how = picked.how.value;
        let file: Learners | null = null;
        if (pokemon || how) {
            if (!learners) status.textContent = MESSAGES.loading;
            file = await fetchLearners();
            if (run !== latest) return;
        }

        const values = new Map<Field, string>();
        const words: string[] = [];
        const notes: string[] = [];
        const tests: ((entry: (typeof rows)[number]) => boolean)[] = [];
        for (const field of [picked.type, picked.category, picked.power, picked.range]) {
            const option = field.selectedOptions[0];
            if (!field.value || !option) continue;
            values.set(field, field.value);
            const label = option.textContent ?? '';
            const column = field.name as 'type' | 'category' | 'power' | 'range';
            words.push(column === 'power' || column === 'range' ? `${column} ${label}` : label);
            const { min, max } = option.dataset;
            // The bands of a power are numbers; every other option is a cell's own word.
            if (min === undefined) tests.push(entry => entry[column] === (option.dataset['cell'] ?? label));
            else tests.push(entry => Number(entry.power) >= Number(min) && Number(entry.power) <= Number(max ?? Infinity));
        }
        const name = typed.name.value.trim();
        if (nameKey(name)) {
            values.set(typed.name, name);
            words.push(`name “${name}”`);
            tests.push(entry => entry.key.includes(nameKey(name)));
        }
        let unknown = false;
        if (pokemon || how) {
            const position = pokemon && file ? positionOf(file, pokemon) : null;
            unknown = position === -1;
            if (!file) notes.push(MESSAGES.failed);
            else if (unknown) notes.push(MESSAGES.unknown(pokemon));
            // A file that did not load keeps its filters in the address: the link is still right.
            if (pokemon && !unknown) values.set(typed.learnedBy, addressName(pokemon));
            if (how) values.set(picked.how, how);
            if (file && (how || !unknown)) {
                const who = position === null || unknown ? null : file.pokemon[position];
                words.push(['learned', who && `by ${who}`, how && WAYS[how].words].filter(Boolean).join(' '));
                const names = learnedNames(file, unknown ? null : position, how);
                tests.push(entry => names.has(entry.name));
                // Never under the reader's own typing.
                if (who && doc.activeElement !== typed.learnedBy) typed.learnedBy.value = who;
            }
        }
        typed.learnedBy.setAttribute('aria-invalid', String(unknown));
        if (unknown) typed.learnedBy.setAttribute('aria-describedby', status.id);
        else typed.learnedBy.removeAttribute('aria-describedby');

        let shown = 0;
        for (const entry of rows) {
            const match = tests.every(test => test(entry));
            entry.row.hidden = !match;
            if (match) shown++;
        }
        // An empty table is only its headings, and its box a tab stop with nothing in it.
        (table.closest<HTMLElement>('.site-table') ?? table).hidden = shown === 0;
        status.textContent = [...notes, countLine(shown, rows.length, words)].join(' ');
        if (write) writeAddress(values);
    };

    // ─── What the reader does ───

    let pause: ReturnType<typeof setTimeout> | undefined;
    const now = (): void => {
        clearTimeout(pause);
        void apply(true);
    };
    const fromAddress = (): void => {
        clearTimeout(pause);
        readAddress();
        void apply(false);
    };
    /** Half a Pokémon's name is not a mistake yet: it waits for Enter, or for the field to be left. */
    const afterTyping = async (field: Field): Promise<void> => {
        if (field === typed.learnedBy && field.value.trim()) {
            const file = await fetchLearners();
            if (file && field.value.trim() && positionOf(file, field.value) < 0) return;
        }
        await apply(true);
    };
    for (const field of fields) field.addEventListener('change', now);
    for (const field of Object.values(typed)) {
        field.addEventListener('input', () => {
            clearTimeout(pause);
            pause = setTimeout(() => void afterTyping(field), pauseMs);
        });
        field.addEventListener('keydown', event => {
            if ((event as KeyboardEvent).key === 'Enter' && !(event as KeyboardEvent).isComposing) now();
        });
    }
    // The names to pick from are in the file, so it is wanted as soon as the field is.
    typed.learnedBy.addEventListener('focus', () => void fetchLearners());
    form.addEventListener('submit', event => {
        event.preventDefault();
        now();
    });
    clear.addEventListener('click', () => {
        for (const field of fields) field.value = '';
        now();
    });
    win.addEventListener('popstate', fromAddress);
    // A browser may put back what the fields held before a reload, after this has run; the address is what counts.
    win.addEventListener('pageshow', fromAddress);

    root.hidden = false;
    fromAddress();
}

if (typeof document !== 'undefined' && typeof fetch === 'function') {
    installMoveFilters(window, url =>
        fetch(url, { credentials: 'same-origin' }).then(response => {
            if (!response.ok) throw new Error(`${response.status}`);
            return response.json();
        }),
    );
}
