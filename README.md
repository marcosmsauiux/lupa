# Lupa

A subscription web app that teaches people to read a company before buying its
stock, and refuses to tell them what to buy.

Next.js App Router, Supabase, TypeScript. A sales page, a diagnostic quiz, an
installable app, an operator console, and a full subscription lifecycle with no
payment gateway in the repository: billing sits behind a provider contract, and
the provider that ships here runs in memory, so the whole paid flow can be
exercised locally.

## Why it exists

Retail investors in Brazil are sold tips. Someone hands them a ticker, they buy,
the price drops, and they learn nothing, which guarantees they will need the next
tip. The product that would fix that is not a better tip. It is the habit of
looking at a company and forming your own opinion, in writing.

So Lupa never outputs a recommendation. It asks for the numbers, shows what each
one means, and then asks the user to write two things: why this company, and what
would make them sell. Those notes are the product. The app stores a dated history
of them, so six months later you can read what you believed and compare it to
what happened.

Which creates the design constraint the whole codebase bends around: **those notes
belong to the user, not to me**. The database enforces that, not the application
code.

## The engineering worth reading

### One table reachable by the browser, and the database says so

The app saves user notes directly from the browser to Postgres. Every other
table in the schema is unreachable from any client key.

`lupa_state` is granted to `authenticated` per column, with row level security
forced and four policies that all compare `user_id` to `auth.uid()`. The other
twelve tables have RLS enabled, forced, and **no policy at all**, plus
`revoke all from public, anon, authenticated`. A table with RLS forced and no
policy is not "mostly private", it is invisible: subscriptions, payment events,
transactions and audit logs can only be read with the service key, which never
leaves the server.

The isolation test asserts this against a real Postgres (via PGlite), not against
my intentions: anonymous read denied, user A cannot see or update user B's row,
and `anon` is rejected outright. See `tests/lupa/core.test.mjs`.

### Concurrent saves fail loudly instead of overwriting

The same person has the app open on a phone and a laptop. Two saves of the same
notes race, and the loser's writing disappears without a trace. That is a data
loss bug that looks like nothing.

So the revision is enforced by a trigger, in the database:

```sql
if new.user_id <> old.user_id or new.revision <> old.revision + 1 then
  raise exception 'invalid revision' using errcode = '23514';
end if;
```

An update has to be exactly `revision + 1`. A stale client gets a rejection, the
bridge reloads, and the user is told, rather than silently losing a paragraph.
The same trigger makes `user_id` immutable, so no update can walk a row into
someone else's account.

### Billing behind a contract, with a provider you can run

This product has been through three payment gateways. What survived every
migration was the access decision; what got rewritten each time was the
integration. So the integration is the part that is isolated.

`src/lib/billing/provider.ts` is the whole contract: create a customer, open a
subscription, read its payments, hand back a checkout URL, verify a webhook,
translate an event into the product's own vocabulary. Nothing in the product
knows a gateway's name, and a test asserts that by grepping the product files
for gateway names.

The provider included here, `src/lib/billing/fake.ts`, implements that contract
in memory. It is not a mock: the product talks to it through the same functions,
its events arrive through the real webhook with real token verification and the
real idempotency check. Only the trigger is manual, a button on `/dev/checkout`
instead of a credit card. That makes every uncomfortable outcome a button:
confirm, renew, go overdue, refund, chargeback, cancel. The production adapter is
not part of this repository, and the contract is its documentation.

### The access decision is separate from what the gateway says

Two columns, deliberately not merged:

| column | meaning |
|---|---|
| `billing_status` | what the provider says about the money |
| `access_status` | what the product decides about access |

Collapsing them produces the two classic subscription bugs: cutting off someone
who paid, and keeping someone who was refunded. Keeping them apart is what makes
these rules expressible, in `billing-core.ts`, as pure functions with no database
and no network:

- A manual override beats everything, in both directions. Courtesy access for
  someone who never paid, and an immediate block for an account in dispute,
  without touching the subscription.
- The end of the paid period beats the provider's status. Cancel on the 2nd
  having paid through the 30th, and you keep your access until the 30th.
- A refund or a chargeback cuts immediately, paid period or not.

### The webhook writes and leaves

```
POST /api/webhooks/billing  ->  verify token on the raw bytes
                            ->  insert into payment_events  (unique provider + event id)
                            ->  200
                            ->  after():  process, update subscription, email, notify
```

The webhook does no work. A provider that does not get a fast 200 retries, and a
retry landing on top of half-finished processing is how a customer gets charged
twice. Idempotency is a database constraint, not a code path: the unique index on
`(provider, provider_event_id)` stops a repeat before any logic runs, and that
row doubles as the retry queue the daily cron drains.

An event that cannot be attributed to a user is marked `ignored`, never dropped.
The same endpoint can receive events for things it does not own, and silence is
what makes a billing problem impossible to investigate later.

### The operator console exists because billing goes wrong

A paid product needs answers to "she paid and has no access" at 9pm. So
`/lupaadmin` can, with every action written to an audit log with its author and
its reason: read a person's full event history, reprocess a failed event,
reconcile a subscription against the provider, grant or block access by hand,
resend the first-access link, and ask the email provider what actually happened
to that message, including where its link pointed.

### Content Security Policy with no inline script

The app is a preserved HTML file served by the server with a bridge injected into
it, which is exactly the shape that usually ends in `unsafe-inline`. Instead
every injected script carries a per response nonce, the policy names that nonce,
and `script-src-attr 'none'` kills inline handlers. A test walks the rendered
HTML, counts the nonce'd scripts, asserts there is no `onclick=`, and runs every
script block through `new Function` so a syntax error fails the build instead of
the browser. User data interpolated into that HTML goes through an escape on both
sides, and the test feeds it `</script><script>alert(1)</script>` as a name.

### Installable, and honest about staleness

A real service worker and manifest, separate install scopes for the app and the
console, `updateViaCache: 'none'`, and a version check against
`/api/app-version` that reloads when the running build is old. The worker never
caches an authenticated API response and never caches a navigation, so an
installed app cannot serve one person's data to the next session.

## Stack

| Layer | Choice | Why |
|---|---|---|
| Framework | Next.js App Router | route handlers return HTML and JSON from one place |
| Database | Postgres via Supabase | RLS is the isolation mechanism, so it has to be real |
| Auth | Supabase Auth, own cookie | short session renewed in `proxy.ts` |
| Validation | Zod | one schema per state key, rejecting unknown keys |
| Billing | provider contract plus local provider | see above |
| Email | Resend | deduplicated by `dedupe_key`, failures recorded |
| Push | web-push with VAPID | no third party notification service |
| Tests | `node:test`, PGlite, Playwright | RLS tested against real Postgres |

## Running it locally

```bash
npm install
cp .env.example .env.local   # fill in the Supabase values and LUPA_SITE_URL
npm run dev                  # http://127.0.0.1:3000/conhecalupa
```

Apply `supabase/migrations/001_lupa.sql` once in the SQL editor of a Supabase
project. It is a single migration and provider agnostic.

With `BILLING_PROVIDER=fake`, which is the default, you can walk the entire paid
flow without any payment account:

1. `/conhecalupa` is the sales page, `/conhecalupa/quiz` the diagnostic.
2. Subscribe at `/lupaapp/assinatura`.
3. The local checkout opens at `/dev/checkout`. Press **Confirmar pagamento**.
4. The event goes through the real webhook. Access is released, the welcome
   email is attempted, and the sale shows up in `/lupaadmin`.
5. Come back to `/dev/checkout` and press **Reembolsar** or **Estornar** to watch
   access being revoked, or **Cancelar** to watch the paid period being honoured.

`/dev/checkout` returns 404 whenever the active provider is not the local one, so
it simply does not exist in an environment that charges real money.

## Layout

```
src/
  proxy.ts                  renews the session before a Server Component renders
  app/
    conhecalupa/            sales page and quiz
    lupaapp/                the app, subscription, login, PWA scope
    lupaadmin/              operator console, own PWA scope
    api/lupa/               auth, state, events, checkout, admin
    api/webhooks/billing/   writes the event and leaves
    api/cron/subscriptions/ expires, retries, reconciles
    dev/checkout/           local checkout, local provider only
  lib/
    billing/
      provider.ts           the contract, and the production adapter's spec
      fake.ts               in-memory provider, the one that ships
      index.ts              which provider this environment uses
    lupa/
      billing-core.ts       access decision, pure functions
      subscriptions.ts      the only writer of the billing tables
      access.ts             the decision applied to a request
      state.ts              one Zod schema per state key
      render.ts, html.ts    HTML preservation, nonce, CSP
      account.ts            provisioning and transactional email
assets/lupa/                the preserved sales page, quiz and app, plus bridge.js
supabase/migrations/        one migration, provider agnostic
tests/lupa/                 state, RLS on real Postgres, billing, CSP, browser
```

## Tests and CI

```bash
npm run check         # typecheck, lint, tests
npm test              # node:test
npm run test:browser  # Playwright, isolated fixture
```

The RLS tests run the real migration against a real Postgres and then try to
break the isolation from the outside. The browser test drives the actual app
against an isolated fixture: production has no demo user and no authentication
bypass.

The CI workflow lives at [docs/ci-workflow.yml](docs/ci-workflow.yml). Copy it to
`.github/workflows/ci.yml` to enable it. It runs typecheck, lint and tests, and
fails the build if a secret or an env file ever becomes tracked, if a value is
filled into `.env.example`, or if a credential shaped string shows up in a
tracked file. The invariant is meant to be enforced by CI, not by memory.

## License

MIT. See [LICENSE](LICENSE).
