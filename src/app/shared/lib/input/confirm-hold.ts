/**
 * What a control acts on, where one button serves a list: the detail pane's
 * Sell is the same DOM button for every item on the shelf, so the element
 * alone cannot say that the item under it has changed. Put it on the button
 * or on anything around it, with a value that names the row.
 */
export const HOLD_SUBJECT_ATTR = 'data-pmd-hold-subject';

/**
 * A control a held confirm may carry on to from its twin in the next dialog:
 * the story box's read-on button, since a scene opens a dialog a beat and
 * holding the button reads on. Only for a press that spends nothing.
 */
export const HOLD_READS_ON_ATTR = 'data-pmd-hold-reads-on';

/** A multi-select list's options are toggles too; a text field that opens a list is not one. */
const TOGGLES = [
    '[aria-pressed]',
    '[aria-expanded]:not(input)',
    'input[type="checkbox"]',
    '[role="checkbox"]',
    '[role="switch"]',
    '[role="menuitemcheckbox"]',
    '[aria-multiselectable="true"] [role="option"]',
].join(', ');

/**
 * Does a press on this control flip it? Then a held confirm is one press: its
 * repeats would flip it on and off for as long as the button is down.
 */
export function isToggle(control: EventTarget | null): boolean {
    return control instanceof Element && control.matches(TOGGLES);
}

interface Pressed {
    readonly control: Element | null;
    readonly subject: string | null;
    readonly readsOn: string | null;
}

/** Pressed on nothing a repeat could go on with. */
const NOWHERE: Pressed = { control: null, subject: null, readsOn: null };

/**
 * A confirm that is HELD presses the control it went down on, and no other.
 *
 * A held Enter repeats as keydown and a held A as "down", and each repeat
 * activates whatever has focus by then. Where an action takes its row away
 * and focus moves to the next one, one long press ran through the whole
 * list: at the shop it sold the bag.
 *
 * Copies of the same thing still go while the button is down, because the
 * control and its subject stay what they were. A toggle (`isToggle`) has no
 * copies, so a repeat never goes on with one. Once a repeat has met another
 * control the press is spent, even if focus comes back: only letting go and
 * pressing again acts.
 *
 * One entry a source (Enter, Space, the pad's A), so two of them down at
 * once do not answer for each other. DOM reads only; `DialogService` owns
 * the events.
 */
export class ConfirmHold {
    private readonly pressed = new Map<string, Pressed>();

    /** A fresh press, on this control or on none. */
    press(source: string, control: Element | null): void {
        this.pressed.set(source, control ? read(control) : NOWHERE);
    }

    /** A repeat of it: is this still the control it was pressed on? */
    continues(source: string, control: Element): boolean {
        const from = this.pressed.get(source);
        if (from && !isToggle(control) && same(from, read(control))) return true;
        this.pressed.set(source, NOWHERE);
        return false;
    }

    /** Was the press that is ending made on another control? False when none was seen. */
    endsElsewhere(source: string, control: Element): boolean {
        const from = this.pressed.get(source);
        return !!from && !same(from, read(control));
    }

    release(source: string): void {
        this.pressed.delete(source);
    }
}

function read(control: Element): Pressed {
    return {
        control,
        subject: control.closest(`[${HOLD_SUBJECT_ATTR}]`)?.getAttribute(HOLD_SUBJECT_ATTR) ?? null,
        readsOn: control.getAttribute(HOLD_READS_ON_ATTR),
    };
}

function same(from: Pressed, now: Pressed): boolean {
    if (from.readsOn !== null && from.readsOn === now.readsOn) return true;
    return from.control === now.control && from.subject === now.subject;
}
