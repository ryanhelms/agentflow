"use strict";

// Every screen of the React console scrolls (TestNextScrollBrowser). Each screen gets more content
// than the window holds. Then one part of the screen must scroll, by the mouse and by the keyboard,
// until the end of the content is in view. Flow is the exception: it is a canvas that pans and
// zooms, and nothing in it is below the window.
(async () => {
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
  const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const settle = async () => { await frame(); await wait(120); await frame(); };
  const until = async (test, ms) => { const end = Date.now() + ms; while (!test()) { if (Date.now() > end) return false; await wait(40); } return true; };
  const failures = [];
  const scrolls = node => { const flow = getComputedStyle(node).overflowY; return flow === "auto" || flow === "scroll"; };
  // The parts of a screen that scroll it: at least half as wide as the screen, and not inside another part that scrolls.
  const mains = view => [view,...view.querySelectorAll("*")].filter(node => {
    if (!scrolls(node) || node.getBoundingClientRect().width < view.getBoundingClientRect().width / 2) return false;
    for (let up = node.parentElement; up && view.contains(up); up = up.parentElement) if (scrolls(up)) return false;
    return true;
  });
  const input = async query => {
    const answer = await fetch("/fixture/input?" + query,{method:"POST"});
    if (!answer.ok) throw new Error("the browser refused the input: " + await answer.text());
  };
  const check = async (name, size) => {
    const at = name + " at " + size + ": ";
    location.hash = "#" + name;
    await settle();
    const view = document.querySelector(".view.on");
    if (!view || view.id !== "v-" + name) { failures.push(at + "the screen did not open"); return; }
    // Files is an editor of panes that scroll apart: the list, the form and the file's text. Its form is the page.
    if (name === "files") await until(() => view.querySelector(".fform"),5000);
    const found = name === "files" ? [...view.querySelectorAll(".fform")].filter(scrolls) : mains(view);
    if (found.length !== 1) { failures.push(at + found.length + " parts of the screen scroll, want 1" + found.map(node => " " + node.tagName + "." + node.className).join()); return; }
    const main = found[0];
    const filler = document.createElement("div"), last = document.createElement("p");
    filler.style.height = "3000px";
    filler.style.flex = "none";
    last.textContent = "The end of the page";
    last.style.flex = "none";
    main.append(filler,last);
    try {
      await settle();
      const shown = () => { const box = last.getBoundingClientRect(), port = main.getBoundingClientRect(); return box.height > 0 && box.top >= port.top - 1 && box.bottom <= port.bottom + 1 && box.bottom <= innerHeight; };
      if (shown()) { failures.push(at + "the end of the page shows before any scrolling"); return; }
      main.scrollTop = main.scrollHeight;
      await settle();
      if (!shown()) failures.push(at + "the end of the page is not in view after scrolling to it (" + main.scrollTop + " of " + main.scrollHeight + ")");
      main.scrollTop = 0;
      await settle();
      // The keyboard: a click in the page, then Page Down, Space and End.
      const port = main.getBoundingClientRect();
      await input("x=" + (port.left + 4) + "&y=" + (port.top + 4));
      await settle();
      for (const key of ["PageDown"," ","ArrowDown"]) {
        const before = main.scrollTop;
        await input("key=" + encodeURIComponent(key));
        if (!await until(() => main.scrollTop > before,2000)) failures.push(at + (key === " " ? "Space" : key) + " does not scroll the page");
      }
      await input("key=End");
      if (!await until(shown,3000)) failures.push(at + "End does not bring the end of the page into view");
    } finally {
      filler.remove();
      last.remove();
    }
  };
  try {
    const end = Date.now() + 15000;
    while (document.documentElement.dataset.demo !== "ready") {
      if (Date.now() > end) throw new Error("the demo never filled the page");
      await wait(20);
    }
    const names = [...document.querySelectorAll("#rail button[data-view]")].map(button => button.dataset.view).filter(name => name !== "flow");
    for (const want of ["overview","settings","plugins","harnesses","ai","files","pipeline"]) if (!names.includes(want)) failures.push("the rail has no " + want + " screen");
    for (const [width, height] of [[1440,900],[1280,800]]) {
      const answer = await fetch("/fixture/emulate?width=" + width + "&height=" + height + "&scheme=dark&forced=0",{method:"POST"});
      if (!answer.ok) throw new Error("the browser refused the emulation: " + await answer.text());
      await settle();
      if (innerWidth !== width || innerHeight !== height) throw new Error("the window is " + innerWidth + " by " + innerHeight + " pixels");
      for (const name of names) await check(name,width + " by " + height);
    }
  } catch (error) {
    failures.push(String(error && error.message || error));
  }
  await fetch("/result",{method:"POST",body:failures.length ? failures.join("; ") : "passed"});
})();
