"use strict";

// The worktree picker (TestWorkspacePickerBrowser): each worktree is a row that is a link, and a path reads
// left to right whatever its folders are named.
(async () => {
  let result = "passed";
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
  try {
    if (!localStorage.getItem("agentflow.browser")) {
      localStorage.setItem("agentflow.browser","fixture-grant");
      location.reload();
      return;
    }
    const list = document.getElementById("worktrees");
    for (let tries = 0; list.children.length < 3; tries++) {
      if (tries > 300) throw new Error("the worktrees did not show");
      await wait(20);
    }
    const links = [...list.querySelectorAll("a")];
    const paths = links.map(link => link.querySelector(":scope > bdi"));
    if (!paths.every(path => path && path.dir === "ltr" && getComputedStyle(path).direction === "ltr")) throw new Error("a path is not isolated left to right");
    // A path whose first folder is right-to-left still starts with its slash at the left.
    const hebrew = paths[2], range = document.createRange();
    range.setStart(hebrew.firstChild,0); range.setEnd(hebrew.firstChild,1);
    const slash = range.getBoundingClientRect(), box = hebrew.getBoundingClientRect();
    if (hebrew.textContent !== "/פרויקט/קוד/agentflow" || slash.left - box.left > 2) throw new Error("a path that starts right-to-left is reordered: its first slash is " + Math.round(slash.left - box.left) + " pixels in");
    // Each folder is isolated, so two right-to-left folders in a row keep their order: the first one is further left.
    const folders = [...hebrew.querySelectorAll("bdi")];
    if (folders.length !== 3 || folders[0].getBoundingClientRect().left >= folders[1].getBoundingClientRect().left || folders[1].getBoundingClientRect().left >= folders[2].getBoundingClientRect().left) throw new Error("the folders of a right-to-left path are not drawn in their order");
    if (!links.every(link => link.getBoundingClientRect().height >= 24 && getComputedStyle(link).display === "block")) throw new Error("a worktree's row is not one link of at least 24 pixels");
    if (links[0].getAttribute("href") !== "/w/first/" || !document.getElementById("picker-message").hidden) throw new Error("the first worktree does not open, or the loading line stayed");
  } catch (error) {
    result = error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
