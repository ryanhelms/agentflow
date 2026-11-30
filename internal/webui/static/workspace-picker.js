"use strict";

async function showWorktrees() {
  const message = document.getElementById("picker-message");
  try {
    const remember = localStorage.getItem("agentflow.browser");
    if (remember) {
      const response = await fetch("/_agentflow/worktrees", {
        headers: {Authorization: "Bearer " + remember}, cache: "no-store", redirect: "error"
      });
      if (response.ok) {
        const worktrees = await response.json();
        if (!worktrees.length) {
          message.textContent = "The registered worktrees moved or were removed. Open a current checkout from Agent Commander.";
          return;
        }
        for (const worktree of worktrees) {
          const item = document.createElement("li");
          const link = document.createElement("a");
          link.href = worktree.path + location.hash;
          // A path is data, read left to right: isolated with that direction, so a right-to-left folder name
          // can reorder neither the text around the path nor the path's own folders.
          const root = document.createElement("bdi");
          root.dir = "ltr";
          // Each folder is isolated too: two right-to-left folders in a row would otherwise be drawn swapped.
          String(worktree.root).split("/").forEach((folder, index) => {
            if (index) root.append("/");
            if (!folder) return;
            const name = document.createElement("bdi");
            name.textContent = folder;
            root.append(name);
          });
          link.append(root);
          item.append(link);
          document.getElementById("worktrees").append(item);
        }
        message.hidden = true;
        return;
      }
    }
    message.textContent = "In Agent Commander, ask to open agentflow for the worktree you want. You can also run agentflow ui from that checkout.";
  } catch {
    message.textContent = "Open agentflow from Agent Commander or run agentflow ui in the worktree to reconnect.";
  }
}

showWorktrees();
