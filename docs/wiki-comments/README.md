# Wiki comments (archive)

The `/wiki` page had a comment section from 2026-09-21 to 2026-12-09. The
owner retired it on 2026-12-09 and pointed the page at the #feedback forum on
the game's Discord server instead ("Discuss on Discord"). Every open comment
was answered before the section closed, and the follow-up work was filed as
tickets.

[`comments.json`](comments.json) keeps every comment, so nothing is lost if
the comments ever leave api-time. It was taken on 2026-12-09 from the two
public routes the wiki read them through, as a guest:

- `GET /api/pmd/wiki/comments`, the top-level comments, newest first;
- `GET /api/pmd/wiki/comments/{rootId}/replies`, each thread, oldest first.

Each entry in `threads` is a top-level comment as api-time served it, with
its replies in `replies`. `isMine` and the viewer's own vote are left out
(they are per viewer, and a guest has neither). Deleted comments are not
served by either route, so they are not in the file. Names are the players'
public pseudonyms, as the page showed them.

To take it again (while api-time still serves the routes):

```bash
node scripts/export-wiki-comments.mjs            # writes docs/wiki-comments/comments.json
node scripts/export-wiki-comments.mjs --api <base> --out <file>
```

The comment routes, their table and the vote routes for a comment live in
api-time, which is a separate repository. This app no longer calls them;
the patch notes' votes use their own routes.
