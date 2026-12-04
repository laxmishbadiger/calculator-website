/*
 * Copyright (c) 2026 TrueCalc
 * Licensed under the MIT License
 */

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const allowedActions = new Set(["start", "ping", "end"]);
const maxBodyBytes = 512;

function response(status, origin, siteOrigin, body = null) {
  const headers = new Headers({
    "cache-control": "no-store",
    vary: "Origin",
  });
  if (origin && origin === siteOrigin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
    headers.set("access-control-allow-headers", "content-type");
    headers.set("access-control-max-age", "600");
  }
  if (body !== null) headers.set("content-type", "application/json; charset=utf-8");
  return new Response(body, { status, headers });
}

async function readBoundedBody(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBodyBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

async function hashId(kind, value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${kind}:${value}`),
  );
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function recordPresence(db, visitorId, sessionId, action) {
  const visitor = db.prepare(`
    INSERT INTO analytics_visitors (visitor_id)
    VALUES (?1)
    ON CONFLICT (visitor_id) DO UPDATE SET last_seen = unixepoch()
  `).bind(visitorId);

  if (action === "start") {
    const session = db.prepare(`
      INSERT INTO analytics_sessions (session_id, visitor_id)
      VALUES (?1, ?2)
      ON CONFLICT (session_id) DO NOTHING
    `).bind(sessionId, visitorId);
    const touchSession = db.prepare(`
      UPDATE analytics_sessions
      SET last_seen = unixepoch()
      WHERE session_id = ?1 AND visitor_id = ?2
    `).bind(sessionId, visitorId);
    const results = await db.batch([visitor, session, touchSession]);
    if (results[2]?.meta?.changes === 0) return false;
    return true;
  }

  const touchSession = db.prepare(`
    UPDATE analytics_sessions
    SET last_seen = CASE WHEN ?3 = 'end' THEN unixepoch() - 120 ELSE unixepoch() END
    WHERE session_id = ?1 AND visitor_id = ?2
  `).bind(sessionId, visitorId, action);
  const results = await db.batch([touchSession]);
  if (results[0]?.meta?.changes === 0) return false;
  if (action === "ping") await visitor.run();
  return true;
}

async function applyRateLimit(request, env, origin, limiter) {
  const clientIp = request.headers.get("CF-Connecting-IP");
  if (!clientIp) return response(403, origin, env.SITE_ORIGIN);
  const { success } = await limiter.limit({ key: clientIp });
  return success ? null : response(429, origin, env.SITE_ORIGIN);
}

async function handleCounts(request, env, origin) {
  if (request.method !== "GET") return response(405, origin, env.SITE_ORIGIN);
  const rateLimitResponse = await applyRateLimit(
    request,
    env,
    origin,
    env.COUNTS_RATE_LIMITER,
  );
  if (rateLimitResponse) return rateLimitResponse;
  const counts = await env.DB.prepare(`
    SELECT
      (SELECT unique_visitors FROM analytics_stats WHERE id = 1) AS unique_visitors,
      (
        SELECT COUNT(DISTINCT visitor_id)
        FROM analytics_sessions
        WHERE last_seen >= unixepoch() - 90
      ) AS active_visitors
  `).first();
  if (
    !counts ||
    !Number.isSafeInteger(Number(counts.unique_visitors)) ||
    !Number.isSafeInteger(Number(counts.active_visitors)) ||
    Number(counts.unique_visitors) < 0 ||
    Number(counts.active_visitors) < 0
  ) {
    console.error("Analytics count query returned invalid data.");
    return response(503, origin, env.SITE_ORIGIN);
  }
  return response(200, origin, env.SITE_ORIGIN, JSON.stringify({
    active_visitors: Number(counts.active_visitors),
    unique_visitors: Number(counts.unique_visitors),
  }));
}

async function handleEvent(request, env, origin) {
  if (request.method !== "POST") return response(405, origin, env.SITE_ORIGIN);
  const rateLimitResponse = await applyRateLimit(
    request,
    env,
    origin,
    env.EVENTS_RATE_LIMITER,
  );
  if (rateLimitResponse) return rateLimitResponse;
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > maxBodyBytes) return response(413, origin, env.SITE_ORIGIN);

  let payload;
  try {
    const body = await readBoundedBody(request);
    if (body === null) return response(413, origin, env.SITE_ORIGIN);
    payload = JSON.parse(body);
  } catch {
    return response(400, origin, env.SITE_ORIGIN);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return response(400, origin, env.SITE_ORIGIN);
  }
  const keys = Object.keys(payload);
  if (keys.length !== 3 || keys.some((key) => !["visitor_id", "session_id", "action"].includes(key))) {
    return response(400, origin, env.SITE_ORIGIN);
  }
  const visitorId = typeof payload.visitor_id === "string" ? payload.visitor_id : "";
  const sessionId = typeof payload.session_id === "string" ? payload.session_id : "";
  const action = typeof payload.action === "string" ? payload.action : "";
  if (!uuidPattern.test(visitorId) || !uuidPattern.test(sessionId) || !allowedActions.has(action)) {
    return response(400, origin, env.SITE_ORIGIN);
  }
  if (typeof env.ANALYTICS_HASH_SECRET !== "string" || env.ANALYTICS_HASH_SECRET.length < 32) {
    console.error("Analytics Worker is missing a valid hash secret.");
    return response(503, origin, env.SITE_ORIGIN);
  }

  const [visitorHash, sessionHash] = await Promise.all([
    hashId("visitor", visitorId, env.ANALYTICS_HASH_SECRET),
    hashId("session", sessionId, env.ANALYTICS_HASH_SECRET),
  ]);
  const recorded = await recordPresence(env.DB, visitorHash, sessionHash, action);
  return response(recorded ? 204 : 409, origin, env.SITE_ORIGIN);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("origin");
    if (!env.SITE_ORIGIN || !origin || origin !== env.SITE_ORIGIN) {
      return response(403, null, env.SITE_ORIGIN);
    }
    if (request.method === "OPTIONS") {
      return response(204, origin, env.SITE_ORIGIN);
    }
    const path = new URL(request.url).pathname;
    try {
      if (path === "/counts") return await handleCounts(request, env, origin);
      if (path === "/events") return await handleEvent(request, env, origin);
      return response(404, origin, env.SITE_ORIGIN);
    } catch (error) {
      console.error("Analytics request failed.", error);
      return response(503, origin, env.SITE_ORIGIN);
    }
  },
};
