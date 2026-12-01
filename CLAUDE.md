# CLAUDE.md (mosaic-kernel)

This is the Mosaic Space Kernel repository. Space types run on it by pinning a commit: today that is
[Mosaic-Foundation/civic-hub](https://github.com/Mosaic-Foundation/civic-hub), through its `kernel.json`. Read this
before changing any file. Background: `README.md`, `docs/RULES.md`, `docs/SPLIT-TRIAL.md`.

## Which repository to edit

| The change touches | Edit in |
| --- | --- |
| Engine, UI, SDK, conformance, any plugin (`packages/`, `features/`), migrations, catalog entries, tests | mosaic-kernel (here) |
| Civic Hub words, colours, sample templates, seeds (`spaces/civic/`) | civic-hub |
| Generated `config/` files, hubs, jurisdictions, legal pages | civic-hub |
| Vendors behind the adapters (`src/hosting/`), Vercel functions and routes (`api/`, `vercel.json`) | civic-hub |
| CI workflows, release scripts, runbooks for the hub | civic-hub (this repository has its own CI) |
| Which kernel a hub runs | civic-hub, `kernel.json` `commit` |

"Kernel repo" is not the same as "kernel". The kernel proper is identity, security and interoperability
(`docs/RULES.md`). This repository also holds the engine, the web app, the SDK, conformance and every plugin, because
no plugin has been named civic-only yet. All plugins stay here until after the Floyd launch (Adam, Dec 1 2026).

**Test copies.** `config/`, `spaces/civic/`, `api/` and `vercel.json` here are copies so this repository's tests run on
their own. civic-hub never reads them: its own copies are the ones deployed. A change that alters them (for example a
plugin's file list in `config/plugins/server.ts` after `npm run plugins:sync`) needs the same regenerated files
committed in civic-hub too.

## The loop for a kernel change

1. Branch here (`~/Developer/mosaic-kernel` on Adam's Mac). Run the unit, API and E2E tests here.
   `npm run catalog:add` for a plugin version runs here, never in civic-hub. A package change and its catalog entry
   go in the same PR.
2. Open the PR here. Adam merges it.
3. In civic-hub, on a branch: set `kernel.json` `commit` to the **merge commit on `main`** here, then
   `node scripts/kernel-sync.mjs && npm ci`.
4. If `npm run plugins:sync` changes anything there, commit the regenerated `config/` and `vercel.json` in civic-hub.
5. civic-hub PR. Adam merges, then `./scripts/release.sh dev` and approves new plugin versions in the dev console.

## Traps

- **Pin only merged commits.** A civic-hub PR must not merge while `kernel.json` points at a branch commit here.
- **Two PRs here that both change the lockfile conflict.** Merge one, then update the other from `main`.
- **Root file collisions.** civic-hub's sync skips its deployment slots and its `kernelOnly` list, nothing else. Before
  adding a top-level file here whose name civic-hub also uses, add it to `kernelOnly` in civic-hub's `kernel.json`
  first, or the sync overwrites civic-hub's file. (This `CLAUDE.md` is on that list.)
