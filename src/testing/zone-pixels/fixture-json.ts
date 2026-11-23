/**
 * The zone pixel fixtures' one format: four-space JSON, as the repo's other
 * fixtures, except that an array holding only numbers, strings, booleans or
 * nulls stays on one line, so a run-length mask is one line rather than tens
 * of thousands. Ends with a newline.
 */
export function stringifyFixture(value: unknown): string {
    return `${write(JSON.parse(JSON.stringify(value)) as unknown, '')}\n`;
}

function write(value: unknown, indent: string): string {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    const inner = `${indent}    `;
    if (Array.isArray(value)) {
        if (value.length === 0) return '[]';
        if (value.every(item => item === null || typeof item !== 'object')) return `[${value.map(item => JSON.stringify(item)).join(', ')}]`;
        return `[\n${value.map(item => `${inner}${write(item, inner)}`).join(',\n')}\n${indent}]`;
    }
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    return `{\n${entries.map(([key, item]) => `${inner}${JSON.stringify(key)}: ${write(item, inner)}`).join(',\n')}\n${indent}}`;
}
