# InfluenceVest

**A marketplace that lets investors fund individual content creators against enforceable, on-chain repayment terms — matched by brand fit, not cold outreach.**

---

## The problem

The creator economy has a capital access problem on both sides.

Creators with proven audiences and strong brand identities often can't grow past a ceiling — better equipment, a small team, higher production quality — because they don't fit traditional financing. They aren't businesses with balance sheets a bank can underwrite, and they're too early for most brand-sponsorship revenue to be predictable.

Investors, meanwhile, have no structured way to put capital behind an individual creator. Informal deals ("I'll send you $5K, pay me back when you can") have no enforcement mechanism and no way to find creators who actually match the investor's audience or brand.

InfluenceVest solves both sides at once: a structured way for creators to raise capital from investors who match their brand identity, and enforceable, transparent repayment terms backed by on-chain escrow instead of trust.

## Who it's for

- **Creators** in the 10K–500K follower range — large enough to have a real, analyzable content identity and engagement history, too small to be a priority for traditional brand-deal pipelines or talent agencies.
- **Investors** looking for an alternative, creator-level asset class outside public equity or credit — individuals or small funds who want exposure to a specific audience or content niche, not just a diversified index.

## How it works

1. A creator connects their Instagram account. The platform pulls their recent posts and builds a brand profile automatically — content category, aesthetic, audience type, tone, production quality — rather than asking the creator to self-describe (self-reported brand identity is unreliable and hard to compare across creators).
2. An investor sets their own brand-fit preferences. The platform scores every creator against those preferences (0–100) and surfaces the best matches, adjusted for the creator's actual engagement rate — so a creator with a large but disengaged audience doesn't rank above a smaller, highly engaged one.
3. Investor and creator agree on terms (principal, return amount, repayment window). The platform deploys a smart contract; the investor funds it into escrow from their own wallet, the funds are released to the creator when they accept, and repayment is enforced on-chain — no handshake, no relying on either side's word.

---

## Key product decisions

### Non-custodial by design: the platform deploys, the parties sign
The platform's backend wallet deploys each escrow contract and pays that gas, so neither party has to touch deployment. Everything involving money is signed by the parties themselves: the investor approves and funds from their own wallet, the creator accepts and repays from theirs, and the contract only ever accepts calls from those two addresses. The trade-off is onboarding friction (both sides need a wallet), accepted deliberately: the platform's key never holds or moves investor USDC, so a compromised deployer key can deploy junk contracts but cannot take user funds. Wallet-free onboarding (embedded wallets or fiat on-ramps) is a roadmap item, not a v1 shortcut.

### A fixed brand taxonomy, not open-ended AI descriptions
It would be easy to let the vision model generate rich, free-text descriptions of a creator's brand ("warm minimalist aesthetic with sustainability undertones"). It would also make creators impossible to compare or filter against each other — you can't query or rank free text. Classification instead runs against a fixed taxonomy (15 content categories, 10 aesthetic styles, plus audience type, tone, and production quality), which costs some descriptive richness in exchange for every creator being directly comparable and filterable, which is the actual product requirement: investors need to search and rank, not read prose.

### Shipping image-only brand analysis first, deferring video
Reels carry real brand signal — speaking tone, edit pace, content structure — that static images miss entirely. Analyzing them properly means frame extraction plus a vision or multimodal model run per frame, which multiplies inference cost well beyond the per-image classification used today. Rather than delay launch to cover every content format, v1 scopes to image posts only, at roughly $0.15 per creator profile build. Video analysis is scoped as a defined next capability (a separate microservice returning the same output schema, so nothing downstream has to change when it ships) rather than an open-ended "someday" — see Roadmap below.

### Polling the blockchain instead of building event-driven infrastructure
Real-time event listeners (WebSockets, webhook infrastructure) are the "correct" way to track on-chain state changes, but they're meaningfully more infrastructure to build and operate. At current (testnet, low-volume) scale, polling active contracts on a short interval (two minutes by default, 15 seconds in the Docker setup) is simpler to build, easier to debug, and costs nothing in user-facing latency that matters at this stage. This is explicitly a decision to defer infrastructure investment until deal volume justifies it, not a belief that polling is the right long-term architecture.

### One shared type system across every service
`DealRecord`, `InfluencerRecord`, `PostAnalysis`, and every notification payload are defined once and imported everywhere — the OAuth service, the brand pipeline, the contract facilitator, and the frontend all consume the same types. This isn't just code hygiene: it directly caught a real bug during development, where `DealRecord` was missing its `id` field, which would have silently generated broken `/deals/undefined/fund` URLs in production notification emails. A shared type system turns an entire category of integration bug into a compile-time error instead of a support ticket.

## What success looks like

The metric that matters most in the first phase is **funded-deal conversion rate** — the share of initiated deals (investor and creator agree on terms) that actually reach the Funded state. A low conversion rate here means the matching or terms-negotiation experience is broken before the product even gets to test whether repayment works. Supporting metrics worth tracking alongside it:

- **Profile-to-match rate** — of creators who connect Instagram, how many get surfaced as a strong match (fit score above some threshold) to at least one investor. A creator base nobody gets matched to is a dead inventory problem.
- **Repayment completion rate** — of funded deals, how many reach Complete rather than running overdue. This is the real test of whether the underlying financial product (not just the matching UX) works.
- **Investor repeat-investment rate** — whether an investor who funds one deal comes back to fund another. This is the clearest signal of trust in the enforcement mechanism actually working as promised.

## Roadmap — what I'd prioritize next, and why

1. **Video (Reels) brand analysis** — the single biggest gap in matching quality today, since a large share of creator content and personality lives in video, not static posts. Scoped already as a drop-in microservice (same output schema as the image pipeline) specifically so this doesn't require touching any downstream consumer.
2. ~~Persistent data layer (Postgres)~~ — **done.** Tokens, OAuth state, creators, deals and the notification log all live in PostgreSQL, with versioned migrations. Deals survive restarts and the poller resumes from the database.
3. **Event-driven contract monitoring** — replace polling with Alchemy Webhooks once deal volume makes two-minute polling latency a real user-facing problem rather than a theoretical one.
4. **Smart contract audit** — non-negotiable before any real money touches these contracts; immutability means a bug shipped is a bug permanent. This is sequenced deliberately *after* product-market signal, not before, since an audit is expensive and the contract logic may still change based on what the matching/repayment data shows.
5. **Public Meta App Review** — unlocks the OAuth flow for creators beyond manually-added testers; a 4–6 week process worth starting early once the core loop (match → deal → repay) is validated with a test cohort.

---
---

---

# Technical Appendix

## Quick start (about 3 minutes, no wallet funds, no API keys)

Prerequisites: Docker with Compose v2, and a browser wallet such as MetaMask.

```bash
git clone https://github.com/talatiarav/InfluenceVest.git && cd InfluenceVest
./scripts/setup.sh              # creates .env with freshly generated secrets
docker compose up --build       # Postgres, migrations, local chain, 3 services, frontend
open http://localhost:8080
```

This runs in **local mode**: a bundled Hardhat chain, a free mock USDC token, and a faucet button, so anyone can test the full deal flow with zero real money. Optional extras (an Anthropic key for analysing real accounts, a Meta app for Instagram connect, SMTP for real email) are all off by default and the app works without them.

**Test it end to end with two wallet accounts** (create a second account in MetaMask):

1. Open **My deals**, connect your first account, and click **Get test funds**. Do the same for your second account. Each gets test USDC and gas.
2. Open **My brand**, save a profile, then **Browse creators**. Creators are ranked by fit score.
3. Pick a creator. Enter your *second* account's address as the creator wallet, plus names and emails. Click **Deploy contract and fund**. MetaMask offers to add the local network, then asks you to sign an approve and a fund transaction.
4. Switch MetaMask to the second account: **Accept** (releases the principal to you), then **Repay** in one or several installments.
5. Switch back to the first account: **Withdraw** once fully repaid. Email notifications for each step print to `docker compose logs facilitator` (or go to real inboxes when SMTP is set).

Handy commands:

```bash
./scripts/smoke-test.sh                 # end-to-end check of the running stack
docker compose logs -f facilitator      # see deploys, polling and "emails"
docker compose down -v                  # wipe the database AND reset the dev chain together
```

> If you restart only the chain container, its state resets but the database does not. Use `down -v` to reset both.

### Running on a public testnet (Polygon Amoy) instead

Edit the "Public testnet" block in `.env`: remove `COMPOSE_PROFILES=local`, set `CHAIN_ID=80002`, the Amoy RPC and USDC address, `DEV_FAUCET=false`, and a **new** `DEPLOYER_PRIVATE_KEY` funded with test POL. Testers get test USDC from Circle's faucet. Set `ACCESS_CODE` to limit who can create deals on a public instance.

### Running without Docker

```bash
# Postgres 16 running locally, then:
export DATABASE_URL=postgres://localhost/influencevest
(cd db && npm i && node migrate.mjs)
(cd chain && npm i && npx hardhat node) &           # local chain
# in separate terminals, for each of oauth-flow, brand-pipeline, contract-facilitator:
cd <service> && npm i && npm run dev                 # see .env.example for each service's variables
cd frontend && npm i && npm run dev                  # http://localhost:5173, proxies /api to the services
```

## Architecture

```
                  Browser (React + ethers + MetaMask)
                              |
                    nginx  :8080   (/api/pipeline, /api/deals)
              +---------------+----------------+
              v                                v
     Brand Pipeline :3003            Contract Facilitator :3002
     match + creator data            deploy, deal state, poller, email
              |                                |
              |  /internal/token               v
              v                          EVM chain (local / Amoy)
     OAuth Service :3001                 FixedReturnTimeLock + USDC
     Meta OAuth, token vault
              \                                /
               +-------- PostgreSQL 16 --------+
                 (migrations in db/migrations)
```

### OAuth Service
Instagram Business OAuth 2.0. Tokens are encrypted with AES-256-GCM (authenticated, so tampering is detected) and stored in Postgres. OAuth `state` values are stored server-side, expire after 10 minutes and are single use (consumed with `DELETE ... RETURNING`, so a replayed callback fails even across multiple instances). A 24-hour job refreshes long-lived tokens. Tokens never leave this service except through `/internal/token/:id`, which requires a shared `INTERNAL_API_KEY` and is not routed through nginx.

### Brand Pipeline
Matching engine and creator store. Claude's vision model classifies each Instagram image against a fixed taxonomy; per-post results are combined by confidence-weighted frequency into a brand profile; a 0 to 100 fit score compares a business profile with each creator (weights: primary category 35, aesthetic 25, audience 20, tone 10, secondary category 10) and is scaled by engagement quality (High 1.0, Average 0.9, Below Average 0.75). The API serves ranked matches from Postgres. Six clearly labelled **demo creators** are seeded so the app is usable without an Instagram app or an Anthropic key; `POST /creators/refresh` analyses a real connected account when `ANTHROPIC_API_KEY` is set.

### Contract Facilitator
Deploys one escrow contract per deal, mirrors on-chain state into Postgres, and emails each party on each transition. The chain is the source of truth. Design points worth knowing:

- **Restart-safe polling.** Open deals are read from the database on every poll, so nothing is lost on restart. If several transitions happen between polls (funded and accepted), each missed step is applied in order.
- **Exactly-once notifications.** Every transition is a compare-and-set `UPDATE ... WHERE platform_status = $from`, so concurrent pollers or a manual sync cannot send the same email twice.
- **Serialised deployer wallet.** Deployments queue behind a lock so concurrent requests cannot collide on nonces.
- **Auditable email.** Every send attempt is recorded in `notification_log` with its status.

## Smart contract design

`InvestmentBase` (abstract) provides the lifecycle: `fund()`, `accept()`, `reclaim()`. `FixedReturnTimeLock` adds `repay(amount)`, `withdraw()`, `isOverdue()` and `amountOwed()`. USDC moves with `transferFrom`, so the investor must `approve()` first (the UI does both steps).

```
Draft --fund--> Funded --accept--> Active --repay (full)--> Complete --withdraw--> (paid out)
                  \--reclaim (after acceptance deadline)--> Refunded
```

**Fixed in this version:** `accept()` previously changed state but never paid the principal to the creator, so funds stayed in escrow. It now transfers the principal to the investee, after the state change (checks-effects-interactions). The integration test asserts the creator's balance increases by exactly the principal.

`MockUSDC.sol` (6 decimals, owner-mintable) is for local development only and is never used when `USDC_ADDRESS` is set.

## Database

Schema is defined by forward-only SQL migrations in `db/migrations/`, applied by `db/migrate.mjs` (one transaction per file, advisory lock so concurrent starts are safe, tracked in `schema_migrations`).

| Table | Purpose |
|---|---|
| `instagram_tokens` | AES-256-GCM encrypted long-lived tokens and expiry |
| `oauth_states` | Single-use CSRF state for the OAuth flow |
| `creators` | Analysed creator profiles (JSONB), demo flag, optional wallet |
| `deals` | Full deal record, platform status, repaid amount, overdue flag, chain id |
| `notification_log` | Every email attempt and its outcome |
| `app_config` | Small key/value store (deployed MockUSDC address, faucet cooldowns) |

`docs/schema-target.sql` keeps the original, larger 15-table design (users, posts, fit-score cache, repayments) as the target for later work. It is not what runs.

## API reference

Through nginx (`:8080`) or direct on each service's port.

| Service | Endpoint | Notes |
|---|---|---|
| pipeline | `GET /creators`, `GET /taxonomy` | |
| pipeline | `POST /match` | body `{ business: {...} }`, returns creators ranked by fit |
| pipeline | `POST /creators/refresh` | `{ influencerId }`; 503 unless `ANTHROPIC_API_KEY` is set |
| facilitator | `GET /config` | chain, USDC address, contract ABI for the browser |
| facilitator | `POST /deals` | deploy a deal contract (needs `x-access-code` if `ACCESS_CODE` is set) |
| facilitator | `GET /deals?address=&status=`, `GET /deals/:id`, `GET /deals/:id/state` | `state` reads live from the chain |
| facilitator | `POST /deals/:id/sync` | reconcile with the chain now |
| facilitator | `POST /dev/faucet` | mint test USDC and gas; only exists when `DEV_FAUCET=true` |
| oauth | `GET /auth/instagram/connect`, `/callback`, `/status`; `POST /disconnect` | demo UI at `:3001/` |

All services expose `GET /health` (checks the database, and the chain for the facilitator).

## Testing

```bash
cd oauth-flow && npm test            # 12 tests: encryption, tamper detection, expiry, state, auth, XSS
cd brand-pipeline && npm test        # 9 tests: aggregation, scoring weights, engagement scaling, API
cd contract-facilitator && npm test  # 8 tests: deploy -> fund -> accept -> repay -> withdraw against a real chain
```

The tests use a real Postgres and a real EVM node (no mocks for either). CI (`.github/workflows/ci.yml`) runs migrations twice to prove idempotency, typechecks and builds every service, runs all tests, then builds the Docker images, boots the whole stack and runs the smoke test.

## Security notes

- Instagram tokens encrypted at rest with authenticated encryption; key from the environment.
- Single-use, expiring OAuth state; helmet and rate limiting on every service; strict input validation (zod) on every write endpoint.
- Service-to-service token access guarded by a shared secret with timing-safe comparison, and not exposed through the public proxy.
- The deployer key can only deploy contracts and mint on the dev chain; it never custodies investor USDC.
- `DEPLOYER_PRIVATE_KEY` in `.env.example` is Hardhat's public test key and is valid only for the local chain. Never reuse it anywhere real.

## Known limitations (honest list)

- **No user accounts.** Identity is the wallet address; emails are typed in per deal. Fine for a test cohort, not for production.
- **The creator wallet is entered by the investor.** There is no flow yet where a creator proves ownership of a wallet and links it to their Instagram identity.
- **Instagram connect needs your own Meta app** (and App Review for non-testers). Without it, the six demo creators are used.
- **The Docker setup is validated by CI and by running the compiled services together, but the images themselves were not built in the environment where this version was prepared.** If `docker compose up --build` fails on your machine, the CI log and `docker compose logs` will point to the cause quickly.
- **Contracts are unaudited.** Do not point this at mainnet.
- **Image posts only.** Video analysis is on the roadmap.
- **The optional ML path** (`brand-pipeline/src/ml/`, TensorFlow/Keras training with a TensorFlow.js conversion and `mlInference.ts`) is experimental and is **not** part of the build or the running service. Matching uses the Claude vision path.
- **PyTorch image analysis (no API key).** `brand-pipeline/src/ml/` also has a PyTorch path: `3_train_model_torch.py` trains a MobileNetV3 multi-task classifier (same taxonomy and data files as the TF path; `--demo` runs on synthetic data) and `6_predict_torch.py --image <path-or-url>` prints a `PostAnalysis`-shaped JSON per image. Install with `pip install -r brand-pipeline/src/ml/requirements-torch.txt`. Pretrained ImageNet weights download from `download.pytorch.org` on first use (falls back to random init if unreachable). Like the TF path, it is experimental and not wired into the running service.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript 5, Vite, ethers.js 6, nginx |
| Services | Node.js 22, Express, TypeScript, zod, helmet |
| Database | PostgreSQL 16, `pg`, SQL migrations |
| AI | Claude vision API (fixed-taxonomy classification) |
| Contracts | Solidity 0.8.24, compiled at runtime with `solc`; local Hardhat chain |
| Chain | Local Hardhat, Polygon Amoy testnet; USDC (ERC-20) |
| Infra | Docker Compose, GitHub Actions |
| Tests | `node:test` + `tsx`, real Postgres and EVM node |

## Project structure

```
InfluenceVest/
  db/                    migrations + runner
  oauth-flow/            Instagram OAuth service and token vault
  brand-pipeline/        matching API, creator store, Claude analysis, (experimental) ml/
  contract-facilitator/  deal API, contract deployment, poller, email, Solidity sources
  chain/                 local Hardhat dev chain
  frontend/              Vite + React app, nginx config
  scripts/               setup.sh, smoke-test.sh
  docs/                  target schema for future work
  docker-compose.yml  .env.example  .github/workflows/ci.yml
```
