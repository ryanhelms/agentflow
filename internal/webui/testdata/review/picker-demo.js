"use strict";

// The worktree picker for the phase 11 review (TestUIReviewBrowser).
//
//   /              two registered worktrees, one with a right-to-left name
//   /?view=none    a browser the console does not remember
(async () => {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const remembered = new URLSearchParams(location.search).get("view") !== "none";
  if (remembered && !localStorage.getItem("agentflow.browser")) {
    localStorage.setItem("agentflow.browser", "fixture-grant");
    location.reload();
    return;
  }
  while (!document.getElementById("worktrees")) await wait(20);
  const list = document.getElementById("worktrees"), message = document.getElementById("picker-message");
  while (remembered ? !list.children.length : message.textContent.startsWith("Loading")) await wait(20);
  document.documentElement.dataset.demo = "ready";
})();
