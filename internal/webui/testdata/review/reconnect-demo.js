"use strict";

// The reconnect screen for the phase 11 review (TestUIReviewBrowser): the
// console opened with no session, so it shows how to open it again.
(async () => {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  while (document.getElementById("connection-options").hidden) await wait(20);
  document.documentElement.dataset.demo = "ready";
})();
