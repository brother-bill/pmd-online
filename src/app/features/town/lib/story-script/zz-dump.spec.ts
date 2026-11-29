import { writeFileSync } from 'node:fs';
import { STORY_SCRIPT, scriptRows } from './story-script-catalog';
import en from '../../../../../../public/i18n/en.json';
const get = (k: string): string => k.split('.').reduce<any>((o, p) => o?.[p], en) ?? `[[${k}]]`;
it('dump', () => {
    const out: string[] = [];
    for (const section of STORY_SCRIPT) {
        out.push(`\n######## ${section.id} — ${section.title}`);
        for (const scene of section.scenes) {
            out.push(`\n=== [${scene.id}] ${scene.title} — ${scene.where}${scene.beatId ? ' beat=' + scene.beatId : ''}${scene.status === 'planned' ? ' PLANNED: ' + scene.synopsis : ''}`);
            for (const r of scriptRows(scene.entries)) {
                const pad = '  '.repeat(r.depth);
                if (r.kind === 'line' || r.kind === 'prompt') out.push(`${pad}${r.speaker}: ${get(r.key)}  <${r.key}>`);
                else if (r.kind === 'option') out.push(`${pad}> ${get(r.key)} (${r.id})`);
                else out.push(`${pad}(${r.text})`);
            }
        }
    }
    writeFileSync('/tmp/dump/script.txt', out.join('\n'));
});
