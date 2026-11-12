/**
 * Team Talk word filter (doc 23, binding: doc 19 §6). Applied on SEND and
 * on RECEIVE — the receive pass is the one that matters for safety (a
 * modified client can skip its own send filter, it cannot skip ours).
 *
 * The list and the matching live in `@singularity/pmd-contracts`
 * (`chat-filter.ts`, audit WORLD-03), because the Zosma relay runs the same
 * filter over every world free-text line before fanning it out (doc 50
 * §10.4). One word list, so the client and the relay cannot disagree about
 * what a line looks like, which is also what lets a report's hash match
 * (`WorldRoom.report`). A change to the list is a contract change.
 *
 * This module stays as the app's import path, so the four callers (the chat
 * log, `parse.ts`, team names and the café sign) did not move.
 */
export { filterChatText } from '@singularity/pmd-contracts';
