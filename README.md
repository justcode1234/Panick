# Agent Panic — Builder Day

Walk a blocky isometric office, compare two bakery notices, and repair the pickup hours a simulated storefront robot posted. Supabase stores the notices and each guest’s QA results.

## Development

1. Install dependencies with `npm ci`.
2. Create a dedicated Supabase project. Apply the SQL in `supabase/migrations` using Supabase migrations or the SQL editor. The migration includes the fictional notices.
3. In Supabase Authentication, enable anonymous sign-ins.
4. Copy `.env.example` to `.env.local`. Set the project URL, publishable key, and server-only secret key. Keep the secret key out of Git and client bundles.
5. Run `npm run dev` and visit http://localhost:3000. Run `npm run typecheck` and `npm run build` to check the project.

For Vercel, import this repository and configure the same three variables in the deployment environment.

## Play through

The office robot walks over for an optional two-question color spot check. Then use the arrow keys or WASD to approach a station and press E, or click a station. At Records, select the original memo and submit it at Quality Check to see QA reject the outdated hours. Then choose the bakery owner update and approve it. Confirm the storefront displays the afternoon collection window and refresh to check the saved result.

The game uses a single deterministic scenario. It makes real Supabase Auth and Database calls. The shop preview is a game artifact and contains no payment flow.

## Artwork

The interface, isometric tiles, furniture, and sprites are drawn in CSS. The illustrated mascot in `public/panic-bot.webp` was created with built-in ImageGen and compressed for the browser.

> Use case: illustration-story. Asset for the header of Agent Panic, an original browser game. A single expressive, small office robot clutching a crooked bakery pickup memo, caught in a funny 'uh-oh' moment. Rounded, squarish butter-yellow shell with a little antenna, bright mint face display with concerned oval eyes, short expressive arms, dark navy outlines and inked shadows. Compact three-quarter view, bold readable silhouette and hand-painted cel shading with polished vintage video game box-art character design. The memo has a few anonymous dark squiggles and a tiny red stamp. Add one tiny coral spark to communicate panic. Center the character, show both feet, and leave generous clear margin so it can render well at 140 by 140 px. Genuine transparent background. One character only. No words, letters, scenery, or watermark.
