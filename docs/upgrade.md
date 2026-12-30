# Upgrade

Do this before the first start with `HONEYJAR_ENV=production` on an install that already has receipt files or a saved OpenAI key. Docker Compose defaults to that mode and will not start the app service when `BETTER_AUTH_SECRET` is missing. The refusal rules are in [Production mode](install.md#production-mode).

1. Set `HONEYJAR_ENV=production` and a real `BETTER_AUTH_SECRET`. It has to be at least 32 bytes, and it must not be `honeyjar-dev-secret-change-me`. Generate one with `openssl rand -base64 32`. If this install already had its own secret, keep that same value.
2. Back up the `honeyjar-files` volume and the database before the first production start.
3. Re-encrypt existing receipt files and stored OpenAI keys. Both commands are in this tree.

```bash
npm run files:rekey -- --dry-run
npm run secrets:migrate -- --dry-run
```

Drop `-- --dry-run` to write. `files:rekey` rewrites receipt files to HJF1 under the current server key (`data/auth/secret`). A `BETTER_AUTH_SECRET` you set after that file exists does not change the key this command writes. `secrets:migrate` seals leftover plaintext `profiles.openai_key` values as `hjs1:` envelopes under the current `BETTER_AUTH_SECRET`, and re-wraps an envelope sealed with an older secret. In production mode that OpenAI migration also runs at startup. `files:rekey` does not. Each command logs counts only (`examined`, `rewritten`, `unchanged`, `failed`) and exits 1 when `failed` is not 0. A second successful run reports `rewritten=0`.

`files:rekey` checks the production secret before it reads files. A missing, short, or development-default `BETTER_AUTH_SECRET` stops it in production mode. `secrets:migrate` does not run that check. Run it with the same `BETTER_AUTH_SECRET` the server will use.

## Rotating a secret

`HONEYJAR_OLD_SECRETS` is the previous master secret, or several separated by commas. Entries are trimmed. Empty entries are dropped. A secret that itself contains a comma cannot be listed.

OpenAI envelopes follow `BETTER_AUTH_SECRET`. Set `HONEYJAR_OLD_SECRETS` to the secret you are leaving, set `BETTER_AUTH_SECRET` to the new value, then run `npm run secrets:migrate`. Receipt files follow `data/auth/secret`. Changing `BETTER_AUTH_SECRET` after that file exists does not change the key new receipts use. To rewrite receipt files that an older secret still opens, set `HONEYJAR_OLD_SECRETS` and run `npm run files:rekey`. That does not replace `data/auth/secret`.

Compose does not pass `HONEYJAR_OLD_SECRETS` through unless you add it to the app service. For one command:

```bash
docker compose exec -e HONEYJAR_OLD_SECRETS='the-previous-secret' app npm run secrets:migrate -- --dry-run
docker compose exec -e HONEYJAR_OLD_SECRETS='the-previous-secret' app npm run files:rekey -- --dry-run
```

`app` is the service name in `compose.yaml`. After a second run reports `rewritten=0`, unset `HONEYJAR_OLD_SECRETS`. If the OpenAI secret changed and the old value is not in that list, the advisor does not send the stored value. It says `The stored OpenAI key can't be decrypted. Re-enter your OpenAI key in Customize.`
