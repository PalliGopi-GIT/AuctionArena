# Contributing

Use Node 22 and npm. Make focused changes on a feature branch. Add tests for auction rules and persistence changes, and run the relevant local checks. Use isolated test rooms. Keep credentials, private data, generated reports and local state out of Git.

Describe behavior changes, tests and known failures in the pull request. Preserve screenshot baselines unless a visual change has been approved.

Use `npm run format:check` and `npm run lint` before submitting a pull request. To omit the bulk formatting revisions from local blame output, run `git config blame.ignoreRevsFile .git-blame-ignore-revs`.
