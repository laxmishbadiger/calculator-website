/*
 * Copyright (c) 2026 TrueCalc
 * Licensed under the MIT License
 */

(function (global) {
  "use strict";

  const config = global.TRUECALC_ANALYTICS_CONFIG || {};
  const activeCount = document.getElementById("activeVisitorCount");
  const uniqueCount = document.getElementById("uniqueVisitorCount");
  const status = document.getElementById("visitorCountStatus");
  const endpoint = config.apiUrl && `${config.apiUrl.replace(/\/+$/, "")}/counts`;

  if (!activeCount || !uniqueCount || !status || !endpoint) return;

  let refreshInProgress = false;
  let warningShown = false;

  async function refresh() {
    if (refreshInProgress) return;
    refreshInProgress = true;
    try {
      const response = await global.fetch(endpoint, {
        method: "GET",
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`Count request failed with HTTP ${response.status}.`);
      }
      const counts = await response.json();
      if (
        !counts ||
        !Number.isSafeInteger(Number(counts.active_visitors)) ||
        !Number.isSafeInteger(Number(counts.unique_visitors)) ||
        Number(counts.active_visitors) < 0 ||
        Number(counts.unique_visitors) < 0
      ) {
        throw new Error("Count response was invalid.");
      }
      activeCount.textContent = Number(counts.active_visitors).toLocaleString();
      uniqueCount.textContent = Number(counts.unique_visitors).toLocaleString();
      status.textContent = "Live estimate";
      warningShown = false;
    } catch (error) {
      activeCount.textContent = "—";
      uniqueCount.textContent = "—";
      status.textContent = "Counts temporarily unavailable";
      if (!warningShown) {
        warningShown = true;
        console.warn("TrueCalc visitor counts are temporarily unavailable.", error);
      }
    } finally {
      refreshInProgress = false;
    }
  }

  void refresh();
  global.setInterval(() => {
    if (!document.hidden) void refresh();
  }, 5_000);
})(window);
