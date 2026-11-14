/**
 * The Zosma café's two Angular Aria listboxes (`ngListbox`) inside a CDK
 * dialog, made to answer the pad as they answer the keyboard.
 *
 * `DialogService` already forwards the d-pad to an arrow owner as real
 * arrow keydowns (the listbox carries `data-pmd-arrow-owner`), so the
 * listbox's own navigation serves both. Two things do not carry over:
 *
 * - **Leaving it.** A listbox stops at its last option (`wrap` off, so a
 *   screen reader hears the end), which would trap a pad that has no Tab.
 *   An arrow past either end walks the dialog's focus on instead
 *   (`DialogService.walkFocus`), exactly as a cursor list hands back.
 * - **A.** The pad's A is `element.click()` on the focused option, and
 *   the listbox selects on `pointerdown` and on Enter or Space, never on a
 *   click. A click with `detail === 0` (no pointer made it, so nothing
 *   selected already) is handed to `toggle` with the option's value.
 *
 * Listeners are added in code rather than in the template so the listbox
 * stays the `ngListbox` host and nothing turns its `<li>`s into home-made
 * controls (`pmd/no-raw-interactive`). Returns the cleanup.
 */
export function bridgeListboxPad(
    listbox: HTMLElement,
    walkFocus: (direction: 1 | -1) => void,
    toggle?: (value: string) => void,
): () => void {
    const options = (): HTMLElement[] => Array.from(listbox.querySelectorAll<HTMLElement>('[role="option"]'));
    const onKeydown = (event: KeyboardEvent): void => {
        const forward = event.key === 'ArrowDown';
        if (!forward && event.key !== 'ArrowUp') return;
        const list = options();
        const at = list.findIndex(option => option === event.target || option.contains(event.target as Node));
        if (at < 0) return;
        if ((forward && at === list.length - 1) || (!forward && at === 0)) {
            event.preventDefault();
            event.stopPropagation();
            walkFocus(forward ? 1 : -1);
        }
    };
    const onClick = (event: MouseEvent): void => {
        if (!toggle || event.detail !== 0) return;
        const option = (event.target as HTMLElement | null)?.closest<HTMLElement>('[role="option"]');
        const value = option?.dataset['value'];
        if (option && value !== undefined && option.getAttribute('aria-disabled') !== 'true') toggle(value);
    };
    listbox.addEventListener('keydown', onKeydown, { capture: true });
    listbox.addEventListener('click', onClick);
    return () => {
        listbox.removeEventListener('keydown', onKeydown, { capture: true });
        listbox.removeEventListener('click', onClick);
    };
}
