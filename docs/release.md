# Before you share the code

Sharing the repository is not the same as hosting the app. A public repo shows the source and the git history. A host shows whatever households people type in after that.

## Personal data in this repository

There is no bank export, tax return, or real address book in the tree.

- Git history on `main` is committed as `davisjw <2166258+davisjw@users.noreply.github.com>`. That is GitHub's noreply address. It encodes the numeric GitHub user id. It is not a mailbox.
- The sample household is fiction: the Calders, merchants such as PG&E and a studio, `*.example` client emails, and a rental at 418 Maple Street, Portland. Those strings are in `src/lib/honey/seed.ts` and the tests.
- The product conversation that shaped version 2 is not in this tree.
- `AGENTS.md` and the files under `public/__grok/` and `scripts/grok-*` are instructions and chrome from the Grok app builder. They are not your household. They will confuse someone cloning the repo, and they name that platform.
- Branches `v0.1`, `v0.5`, and `v1`, and tags `v0.5`, `v1`, and `v2`, are not in this repository. They live in the private archive [HoneyJar-archive](https://github.com/davisjw/HoneyJar-archive).
- These branches also exist and will be public: `release-docs`, `scale`, `share-ready`, and every `cursor/*` branch. A pattern search of those trees found no private key and no `XAI_API_KEY` value. Several of them still have commits that are not on `main`, including unfinished secret-storage work. They were left in place so that work is not thrown away. Delete a branch on GitHub if you do not want it seen.

A household you typed into a deployed database is not in git. It becomes public only if that database is public, or if you paste an API response into the repo.

## Security before a public repo or a public host

Do these before you flip the repository to public, and again before anyone else can sign in on a server you run.

1. **No OAuth client is baked in.** Google and X run only when `GROK_AUTH_CLIENT_ID` and `GROK_AUTH_CLIENT_SECRET` are set on the host. Email and password do not use them. Do not put a broker secret back into `src/lib/auth/preview.ts`.
2. **Host secrets stay out of git.** `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `XAI_API_KEY`, `GROK_AUTH_CLIENT_SECRET`, and `HONEYJAR_OLD_SECRETS` must not be committed. They are not in git today. In production mode a missing, short, or development-default `BETTER_AUTH_SECRET` stops startup (item 6). Outside production mode, if `BETTER_AUTH_SECRET` is unset or it is `honeyjar-dev-secret-change-me`, the first start writes a random key under `data/auth` and rewrites receipt files sealed with that public default before the default is dropped. Set `BETTER_AUTH_SECRET` yourself when you want to choose that key. The Postgres password in `compose.postgres.yaml` is still `honeyjar`, which is fine on `127.0.0.1` and public with this repo.
3. **An API key is the whole set of jars.** `/api/v1` allows any origin. The token is a bearer header. A write key can read the books and post a transaction. A read-only key can read and cannot post. There are no finer scopes. A key can expire, and each server process allows 60 requests a minute. Keys are created and revoked in Customize. MCP lists `add_transaction` only for a write key.
4. **The advisor sends numbers away.** Grok and OpenAI receive the brief described in [features.md](features.md). The OpenAI key is stored on the profile as an `hjs1:` envelope (purpose `openai-key`). It is not shown back to the browser. A leftover plaintext value still opens until `npm run secrets:migrate` seals it. Production mode runs that migration at startup. If the secret changed and the old value is not in `HONEYJAR_OLD_SECRETS`, the advisor does not send the stored value. It says `The stored OpenAI key can't be decrypted. Re-enter your OpenAI key in Customize.`
5. **The vault does not cover the books.** Document bodies saved after a passphrase is set are encrypted in the browser. Transactions, balances, and bills stay ordinary database rows. Receipt files are sealed on disk (HJF1). The OpenAI key is the envelope in item 4, not a vault body.
6. **Do not deploy without Postgres and a real auth secret.** With no `DATABASE_URL`, every household sits in `data/pglite` on that one machine. Deleting the directory, or starting a second copy, does not share those books. Production mode is `HONEYJAR_ENV=production` only. `NODE_ENV` does not select it. In that mode a missing `BETTER_AUTH_SECRET`, one shorter than 32 bytes, or `honeyjar-dev-secret-change-me` stops startup. On Node the process exits. A serverless host answers every request with 500 and the same text, and does not sign or encrypt with a fallback secret. See [upgrade.md](upgrade.md). The server key file is `data/auth/secret` (`HONEYJAR_AUTH_DIR` overrides the directory). When that file exists and is not the development default, a restart reads it. It does not mint a new key, and it does not sign people out. Sessions die when that file is changed or removed. `BETTER_AUTH_SECRET` is copied into the file on the first start, when the file is missing or still holds the development default. After that, the file wins for sessions and for new receipt files. The environment variable is still checked on every production start. OpenAI envelopes follow `BETTER_AUTH_SECRET`, which can differ from the file after the variable changes. Auth refuses to run disabled when `DATABASE_URL` is set, which is what you want.
7. **A lost password has three ways back.** Change it while signed in. Or use the recovery code from Customize (shown once, then only the hash is stored). Or, if `SMTP_HOST` and `SMTP_FROM` are set, email a reset link. There is still no email verification.

## What would help this hold up

- A license. [LICENSE](../LICENSE) is Apache 2.0. [NOTICE](../NOTICE) is the attribution a derived app has to keep where its users can read it. That is not a requirement to publish the source of a hosted fork.
- Pull requests and pushes to `main` run [the test workflow](../.github/workflows/ci.yml). The test workflow runs `npm run test:app` and `npm run typecheck`. It does not run `scripts/**/*.test.mjs`. Those checks expect the Grok builder tree, including `.grok/`, and that directory is not in this repository. `npm audit --audit-level=high` is the other job. [CodeQL](https://docs.github.com/en/code-security/code-scanning/introduction-to-code-scanning/about-code-scanning) also runs on those pull requests and pushes through GitHub code scanning. This repository has no `.github/workflows/codeql.yml`. Report a vulnerability the way [SECURITY.md](../SECURITY.md) says, not in a public issue. Code scanning has to be turned on in the repository settings before CodeQL can upload results. On a private repository that setting is part of GitHub Code Security. It is free once the repository is public.
- The README and these docs, kept true when a screen changes. [architecture.md](architecture.md) is the note for someone changing the code. [features.md](features.md) is what the app does now.
- A hosted instance only after the items above. Source on its own is enough for someone technical to run it.
- A one-line backup story: `pg_dump` of `DATABASE_URL`. Customize can export a zip of the jars this sign-in owns, and can import that zip back. That zip is not a copy of the database. Taxes can export a schedule. That is not a backup either.
- A place to file issues. Bug and change forms are in [.github/ISSUE_TEMPLATE](../.github/ISSUE_TEMPLATE). Pull requests use [.github/PULL_REQUEST_TEMPLATE.md](../.github/PULL_REQUEST_TEMPLATE.md). [CONTRIBUTING.md](../CONTRIBUTING.md) is the short path. The tax screen is a planner, not a return.

## Not built, and easy to forget

- No bank connection, and no plan to store a bank password.
- The public API reads people, utility meters and readings, document names (not bodies), and each jar. It still does not return vault bodies.
- MCP `list_transactions` and `list_jars` take `from`, `to`, and `limit`. `list_jars` also takes `id`.
- Customize can export the owned jars as a zip and import that zip, replacing the books on that sign-in. It can delete the sign-in after the household name is typed. There is still no audit of every edit. The activity list covers sign-in, password changes, recovery codes, export, import, delete, API keys, and invites.
- Page budgets in `npm test` catch an expensive screen. They do not catch a hostile API client.
- `package.json` is marked `"private": true`. That only stops `npm publish`. It does not stop GitHub from showing the code.
