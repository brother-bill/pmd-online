/** A binding token as `aria-keyshortcuts` spells it: `'shift+p'` → `Shift+P`, `'arrowup'` → `ArrowUp`. */
export function ariaKeyShortcut(token: string): string {
    const names: Readonly<Record<string, string>> = {
        ctrl: 'Control', alt: 'Alt', shift: 'Shift', space: 'Space', enter: 'Enter', escape: 'Escape',
        arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight',
        backspace: 'Backspace', pageup: 'PageUp', pagedown: 'PageDown',
    };
    return token
        .split('+')
        .map(part => names[part] ?? (part.length === 1 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
        .join('+');
}

/** `aria-keyshortcuts` for an action's bound keys, or null with none. */
export function keyShortcuts(keys: readonly string[]): string | null {
    return keys.length ? keys.map(ariaKeyShortcut).join(' ') : null;
}
