# Community layouts

`/layout/` shows the custom keyboard layouts people shared. Contributors edit and delete their own there, signed in with GitHub.

## Where a layout lives

| What | Where |
|---|---|
| The first submission | `taigikeyboard`, `docs/community-layouts/<issue>.md`; it never changes afterwards |
| Every later edit, and a delete | here, `layout-edits/<issue>.json` |

Maintainer, 2026-12-24. The form on `/layout/` opens `taigikeyboard`'s issue form, a workflow there turns the issue into a pull request, and merging it deploys this site.

The build (`make layouts-data`) takes the records, `layout/records.json`, and applies the edits to them. An edit file is the whole edited layout, name, description and share code, or `{"deleted": true}`. Whose layout it is and when it was sent always come from the record: it carries the numeric GitHub id, since a login can change hands.

## Editing and deleting

```
browser (this site)                  Cloudflare Worker (worker/)          GitHub
"Sign in with GitHub" ────────────▶  /login, /callback ────────────────▶ authorize; GET /user
                      ◀── cookie ──  signed session (id, login), 24 h     user token revoked
edit / delete ────────────────────▶  /edit, /delete, /withdraw
                                     one commit, one pull request ──────▶ ci.yml, job `build`
                                     layout-delete/ only: auto-merge ───▶ merged when it passes
                                                                          push to main → deploy
```

- **Who** — a contributor changes only their own layouts. The Worker checks it, and `tools/layouts/validate.mjs` checks it again in CI, from the base revision's code.
- **What merges by itself** — an edit waits for the maintainer. A delete takes effect once `build` passes, which the ruleset `require-checks` requires. The Worker turns on auto-merge for `layout-delete/` branches only, and the check passes such a branch only when it is one commit deleting one layout of its author's. The Worker never merges anything itself.
- **Limits** — five waiting edits per contributor, 100 in all, 20 pull requests per contributor in 24 hours, and a Cloudflare rate limit per account.
- **Repeats** — an edit into a layout that is already on the site or waiting is refused. Of identical submissions the site shows the earliest. A layout that was deleted or edited into another may be submitted again.
- **Stuck deletes** — one that conflicts, that GitHub would not auto-merge, or that is still open after 15 minutes (a failed check) shows "Not deleted yet"; deleting again makes a new commit on the current `main` and starts over.
- **Credit** — the contributor is the commit author and named in `Co-authored-by`.

Rerun `build` before merging an edit that has waited: a layout published since may be the same, and the later of the two would drop off the site. Merge at the commit you reviewed, since its contributor can send another at any time: `gh pr merge <number> --merge --match-head-commit <sha>`. To bring back a deleted layout, remove its file from `layout-edits/`.

The buttons and messages for submitting, editing and deleting are in English in every language for now (`_data/layout_actions.yml`).

## Setup

GitHub App `taigikeyboard layout`, owned by the organization:

| Field | Value |
|---|---|
| Callback URL | `https://layout-api.taigikeyboard.tw/callback` |
| Webhook | off |
| Repository permissions | Contents: read and write; Pull requests: read and write |
| Where can it be installed | Any account: only members of the owning organization can sign in to a private App |
| Installed on | this repository only |

The Worker, in `worker/`: `npm ci`, then `npx wrangler deploy`. Its secrets are `GITHUB_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY` (PKCS#8) and `SESSION_KEY`, set with `npx wrangler secret put <name>`; they never go into a file that is committed.
