# Agent Panic

You are the human orchestrator in a 2.5D office. Interview a Master, fix their broken prompt, assign work, decide what the robots get to know, and review their work before approving a storefront.

## Run the game

1. Use Node 22 and run `npm ci`.
2. Configure `.env.local` from `.env.example`. Use a Supabase project with anonymous sign-in and apply the migrations under `supabase/migrations`.
3. Run `npm run seed -- --records-only` to load the real fictional archive. With an OpenAI project key, run `npm run seed` to add genuine embeddings for the configured model.
4. Run `npm run dev`. The office is at /, and /bakery opens the original Builder Day game.

For payments use a dedicated Stripe sandbox and point a signed webhook at `/api/stripe/webhook`. Subscribe to Checkout completion, asynchronous success/failure and expiration. Store its signing secret in `STRIPE_WEBHOOK_SECRET`. Set `APP_BASE_URL` to the deployed origin or the local development origin. Use Stripe’s test card documentation. A return URL alone never completes a mission.

## Play

Walk with WASD or arrows, interact with E, inspect with Q, or click a desk to walk there. Start with the Master and record their relevant facts. At Research, review and approve the brief. Try assigning Research and Design in either order. Approve the records you want, then keep or compact them at Memory. Inspect and approve the generated shop, run QA, and inspect the Payment Bot’s quote. If a record or context choice was wrong, fix that source and rerun the stale work.

The project includes three shared-engine scenario definitions: First Sale, Flower Power and Catalogue Chaos. Later levels are marked planned. The original bakery tutorial is a separate earlier implementation. Without provider credentials, workshop mode uses clearly labeled authored owner replies, unranked real Supabase archive records, and manual storefront previews. Live OpenAI and a signed Stripe sandbox confirmation are the full mission acceptance gates.

## Verification

Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. Exercise both a clean path and a repaired path with two guests before release. The database scopes reads by guest, runs by mission, and uses revision checks for writes. Stripe order updates require a verified webhook and write once per attempt.

The office artwork uses procedural Phaser drawings. The illustrated robot is the original ImageGen mascot from the Builder Day prototype.
