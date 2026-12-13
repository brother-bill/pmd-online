/**
 * `<input>` types that hold no typed text, so a letter pressed on one is a
 * COMMAND rather than a character. Everything NOT here (text, search, number,
 * date, and any unknown type — the DOM reports those as `'text'`) keeps the
 * letter. styles.scss's touch-screen field font floor leaves out the same
 * types (ui-scale.config.spec.ts holds the two lists equal).
 */
export const NON_TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
    'checkbox',
    'radio',
    'range',
    'color',
    'file',
    'button',
    'submit',
    'reset',
    'image',
]);

/**
 * Does this control turn a typed letter into text?
 *
 * Every surface that claims a LETTER as a shortcut has to ask this first, or
 * the shortcut eats a character out of someone's team name. `DialogService`
 * asks it for the walker's W/A/S/D and `PmdTabStripComponent` for the tab
 * shoulders' keyboard pair — one predicate, because a key that is a command
 * in one of them and a character in the other is the bug either way.
 *
 * Deliberately the opposite shape to a list of text-like types: this lists
 * the few types that do NOT take typed characters, so an unknown or
 * unrecognised `type` (which the DOM normalises to `'text'`) lands on the
 * side that keeps the letter. Eating a keystroke in a text field is not
 * recoverable by the player; declining to act on a shortcut is.
 */
export function acceptsTypedText(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    // A select's own typeahead jumps to the option starting with the letter
    if (target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return true;
    if (target.tagName !== 'INPUT') return false;
    return !NON_TEXT_INPUT_TYPES.has((target as HTMLInputElement).type);
}
