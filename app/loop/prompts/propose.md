# Brief for an agent working on the loop

You may suggest better settings for how the jukebox orders songs and how long it fades. A person decides.

1. Run `npm run loop:propose`. Read the entry it adds to `CHANGELOG.md`.
2. If you have a reason to believe in other settings, write them as `{ "weights": { "key", "tempo", "energy" }, "fadeSeconds" }` and run it with `--candidate`. Say your reason in the pull request. Every try makes the next one harder to win, so don't fish.
3. If a try won, run it again with `--open-pr`. Then stop. Don't merge, don't run `loop:approve`, and don't ask for the rules to be relaxed.

You may change `app/shared/tuning.json`, the log, saved tunings and the files in this folder, and you may add tests. Anything else is refused by `guard.ts`, which runs from the main branch, not from yours.
