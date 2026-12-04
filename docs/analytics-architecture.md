# TrueCalc visitor counts with Cloudflare D1

The homepage shows two aggregate counts:

1. **Unique browsers so far:** one count per browser that keeps its random browser ID. Tracking starts on page load. Clearing storage, private browsing, or another browser/device can count the same person again.
2. **Currently using the site:** distinct browsers with a heartbeat during the past 90 seconds. The homepage refreshes the counts every 5 seconds.

The browser sends only random browser/session IDs and fixed presence actions. The Worker HMACs those IDs with a server-side secret before storing them. Calculator inputs, results, URL paths, and query strings are not sent. The database stores no IP address; Cloudflare may process normal network metadata to serve requests. Deletion requests can be sent to the contact address in the site footer.

## Free-plan setup

Cloudflare currently documents a Workers Free allowance of 100,000 requests per day. D1 Free includes 5 million rows read per day, 100,000 rows written per day, and 5 GB of storage. The unique count is maintained in a small stats row so polling does not scan every historical visitor record. Limits and pricing can change; stay within the account's free allowances to avoid paid usage.

1. Create a Cloudflare account on its Free plan at [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up) and install Node.js if it is not already available.
2. From the repository root, authenticate Wrangler and create the D1 database:

   ```powershell
   npx wrangler login
   npx wrangler d1 create truecalc-analytics
   ```

3. Copy the `database_id` from the command output into `cloudflare/wrangler.toml`. The production origin is already set there as `https://truecalc.vercel.app`; change it if the site uses a different origin.
4. Apply the schema and create a private HMAC secret:

   ```powershell
   npx wrangler d1 migrations apply truecalc-analytics --remote --config cloudflare/wrangler.toml
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   npx wrangler secret put ANALYTICS_HASH_SECRET --config cloudflare/wrangler.toml
   ```

   Paste the generated value into Wrangler's prompt. Keep it private; do not put it in the website or commit it.
5. Deploy the API:

   ```powershell
   npx wrangler deploy --config cloudflare/wrangler.toml
   ```

6. Copy the deployed Worker URL (for example, `https://truecalc-analytics.<account>.workers.dev`) into `apiUrl` in `js/analytics-config.js`, then commit and push that config change so Vercel deploys it.

The site will not show live counts until the D1 database and Worker are deployed and `apiUrl` points to the Worker. The Worker allows browser requests only from the configured site origin and returns only aggregate counts. It also applies approximate per-source-IP limits to event and count requests using Cloudflare's Rate Limiting API; these limits are per Cloudflare location and may affect visitors sharing an IP. Origin checks and rate limits reduce abuse but are not authentication and do not prevent distributed scripted requests; monitor usage.

## Existing Supabase data

The old Supabase project URL currently does not resolve, so its visitor data could not be exported or verified. The Cloudflare counter starts with a new total; historical counts are not copied automatically.
