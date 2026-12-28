/** A name or what is typed in a search box, as the two are compared: an apostrophe is left out, straight or a phone's curly one. */
export function searchText(text: string): string {
    return text.toLowerCase().replace(/['’]/g, '');
}
