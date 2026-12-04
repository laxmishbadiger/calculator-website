/*
 * Copyright (c) 2026 TrueCalc
 * Licensed under the MIT License
 */

(function (global) {
  "use strict";

  const config = global.EASYCALC_SUPABASE_CONFIG || {};
  const visitorKey = "easycalc-analytics-visitor";
  const sessionKey = "easycalc-analytics-session";
  let heartbeatId;
  let warningShown = false;
  let sessionStarted = false;

  function configured() {
    return Boolean(config.url && config.publishableKey);
  }

  function uuid(storage, key) {
    let value = storage.getItem(key);
    if (!value) {
      if (!global.crypto || typeof global.crypto.randomUUID !== "function") {
        throw new Error("Secure random identifiers are unavailable in this browser.");
      }
      value = global.crypto.randomUUID();
      storage.setItem(key, value);
    }
    return value;
  }

  async function send(action, keepalive) {
    if (!configured()) return false;
    let visitorId;
    let sessionId;
    try {
      visitorId = uuid(global.localStorage, visitorKey);
      sessionId = uuid(global.sessionStorage, sessionKey);
    } catch (error) {
      if (!warningShown) {
        warningShown = true;
        console.warn("TrueCalc analytics is disabled because browser storage is unavailable.", error);
      }
      return false;
    }

    try {
      const response = await global.fetch(
        config.collectorUrl ||
          `${config.url.replace(/\/+$/, "")}/functions/v1/collect-analytics`,
        {
          method: "POST",
          headers: {
            apikey: config.publishableKey,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            visitor_id: visitorId,
            session_id: sessionId,
            action,
          }),
          keepalive: Boolean(keepalive),
        },
      );
      if (!response.ok) {
        if (!warningShown) {
          warningShown = true;
          console.warn(`TrueCalc analytics event was not accepted (HTTP ${response.status}).`);
        }
        return false;
      }
      if (action === "start") sessionStarted = true;
      if (action === "end") sessionStarted = false;
      return true;
    } catch (error) {
      if (!warningShown) {
        warningShown = true;
        console.warn("TrueCalc analytics could not reach its collection endpoint.", error);
      }
      return false;
    }
  }

  function startTracking() {
    if (!configured() || heartbeatId) return;
    void send("start");
    heartbeatId = global.setInterval(() => {
      void send(sessionStarted ? "ping" : "start");
    }, 30_000);
  }

  global.addEventListener("pagehide", () => {
    if (sessionStarted) void send("end", true);
  });

  startTracking();
})(window);
