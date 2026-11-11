/**
 * `pmd/no-raw-frame-listener` — a scene's frame listener goes through
 * `BaseScene.onFrame`, never a raw `this.events.on('update', …)` (audit
 * PMD-03, 2026-11).
 *
 * A scene is created ONCE (`addInjectableSceneIfNotExists`) and every handoff
 * keeps it (`remove: false`), so each later visit runs `onCreate` again on
 * the SAME emitter. Phaser's own shutdown takes off only its transition
 * events, and `BaseScene` cleared nothing else until `handleDestroy`. So a
 * raw `update` listener added in `onCreate` stayed for good: after N trips
 * into a dungeon every frame ran N copies of the party-presence sync, the
 * darkness mask and the weather overlay, which then animated N times as
 * fast. `onFrame` records the listener and `handleShutdown` removes it; its
 * return value takes it off early, for a poll that ends before the visit.
 *
 * Reported: `this.events` / `this.sys.events` `.on` / `.addListener` /
 * `.once` with a frame event, written as a string (`'preupdate'`,
 * `'update'`, `'postupdate'`) or as Phaser's constant
 * (`Phaser.Scenes.Events.UPDATE`, `PRE_UPDATE`, `POST_UPDATE`). A `once`
 * counts too: one registered on the way out of a visit fires on the first
 * frame of the next one.
 *
 * Not reported: an emitter handed to a helper (`scene.events.on(...)` in a
 * layer class), which the helper owns and unhooks in its own `destroy`; and
 * `onFrame`'s own call, whose event is a variable.
 */

const FRAME_EVENTS = new Set(['preupdate', 'update', 'postupdate']);
const FRAME_CONSTANTS = new Set(['PRE_UPDATE', 'UPDATE', 'POST_UPDATE']);
const SUBSCRIBE = new Set(['on', 'addListener', 'once']);

function propertyName(member) {
    if (!member.computed && member.property.type === 'Identifier') return member.property.name;
    if (member.computed && member.property.type === 'Literal') return member.property.value;
    return undefined;
}

/** `this.events` or `this.sys.events`. */
function isSceneEmitter(node) {
    if (node.type !== 'MemberExpression' || propertyName(node) !== 'events') return false;
    const owner = node.object;
    if (owner.type === 'ThisExpression') return true;
    return owner.type === 'MemberExpression' && propertyName(owner) === 'sys' && owner.object.type === 'ThisExpression';
}

/** `'update'`, `` `update` ``, or `….Events.UPDATE` (Phaser's constant). */
function frameEventName(node) {
    if (!node) return undefined;
    if (node.type === 'Literal' && typeof node.value === 'string') {
        return FRAME_EVENTS.has(node.value) ? node.value : undefined;
    }
    if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
        const value = node.quasis[0].value.cooked;
        return FRAME_EVENTS.has(value) ? value : undefined;
    }
    if (node.type === 'MemberExpression') {
        const name = propertyName(node);
        if (!FRAME_CONSTANTS.has(name)) return undefined;
        const events = node.object;
        if (events.type === 'MemberExpression' && propertyName(events) === 'Events') return name;
    }
    return undefined;
}

export default {
    meta: {
        type: 'problem',
        docs: {
            description:
                "Disallow raw scene frame listeners (`this.events.on('update', …)`); use `BaseScene.onFrame`, which removes them at shutdown.",
        },
        schema: [],
        messages: {
            rawFrameListener:
                "A raw `this.events.{{method}}({{event}}, …)` outlives the visit: the scene is reused, so every later visit adds another copy. Use `this.onFrame({{suggest}}, fn)` (BaseScene), which removes it at shutdown and returns a function that removes it early.",
        },
    },
    create(context) {
        return {
            CallExpression(node) {
                const callee = node.callee;
                if (callee.type !== 'MemberExpression') return;
                const method = propertyName(callee);
                if (!SUBSCRIBE.has(method) || !isSceneEmitter(callee.object)) return;
                const event = frameEventName(node.arguments[0]);
                if (!event) return;
                const suggest = { PRE_UPDATE: "'preupdate'", UPDATE: "'update'", POST_UPDATE: "'postupdate'" }[event] ?? `'${event}'`;
                context.report({
                    node,
                    messageId: 'rawFrameListener',
                    data: { method, event: context.sourceCode.getText(node.arguments[0]), suggest },
                });
            },
        };
    },
};
