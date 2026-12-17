# AGENTS.md

Instructions for agents working on @zaplytic/astro-forms.

## Decisions and scope

Ask the owner before every decision, large or small. Briefly explain the
options and trade-offs, recommend one and wait for the answer. If unsure,
ask. Follow decisions already made without asking for the same approval again.

- Ask about naming, file layout, architecture, implementation choices,
  public APIs, validation, storage, migrations, notification delivery and retries.
- Ask before changing dependencies, configuration, scripts, hooks or CI.
- Ask before deleting or overwriting files, refactoring, cleaning up unrelated
  code or expanding scope. Preserve the owner's uncommitted work.
- Never publish a package, deploy, apply remote migrations, send live messages
  or change external resources without explicit authorization.

## Git

Check the current branch before starting work. Use development. If another
branch is checked out, stop and ask the owner. Leave switching to the owner
unless specifically instructed. Ask before creating branches, merging, pushing
or opening pull requests.

Only commit when explicitly asked. Never amend without explicit permission.
Never bypass hooks or signing settings. If a check fails, report it and agree
on a fix. Run the full local CI before committing and report actual results.

Use a lowercase type, a required lowercase scope in parentheses and a short
English description. An optional body follows one blank line and explains
the reason for the change. For example

```text
feat(worker): retry transient notification failures

Schedule another delivery attempt when Meta rate limits a request.
Keep uncertain outcomes available for manual review.
```

Never add AI attribution or Co-Authored-By trailers to commits or pull
requests. Never use em dashes (U+2014) anywhere in this repository,
including code, documentation, comments and commit messages.

## Project

- Maintain a single TypeScript npm package. Astro is a peer dependency.
  Use npm and let npm generate lockfiles. Never edit them by hand.
- Keep Astro integration code separate from validation, Turnstile, D1
  storage and WhatsApp delivery. Keep optional components unstyled and
  framework independent.
- Keep secrets in Cloudflare runtime bindings. Never log credentials or
  personal data. Keep recipients and templates under server control.
- Preserve the shared D1 table, site and form scoping, common contact columns
  and JSON metadata. Persist submissions before queueing notifications.
  Protect against duplicate sends and distinguish Meta acceptance from delivery.
- Check current official documentation before changing platform integrations.
  Keep the example and public documentation consistent with approved changes.

## Tests and checks

Add or change tests only when explicitly requested. When asked, cover every
affected behavior comprehensively, including happy paths, edge cases, invalid
input, failures, security boundaries, retries and duplicates as applicable.
Ask about test design, data and tooling before implementation. Mock external
providers. Never skip, remove or weaken tests to make checks pass.

Use Node 26 and npm. Run npm ci from the repository root. Install Lefthook
locally and run lefthook install after cloning or changing lefthook.yml.

- npm run typecheck checks TypeScript without emitting files.
- npm test builds the package and runs the existing test suite.
- node scripts/ci.mjs checks repository text, builds and tests the package,
  installs a fresh tarball in a temporary example copy, then builds the Astro
  site and runs the local Worker smoke test.
- Pre-commit checks development, staged text and TypeScript. Commit-msg
  checks the subject, optional body separator and forbidden attribution and
  punctuation. Pre-push and GitHub Actions pushes to main and development
  run the same CI script.
