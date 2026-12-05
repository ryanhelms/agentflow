"use strict";

// The review matrix for the React console (TestNextUIReviewBrowser): the matrix of the
// original console (testdata/review/matrix.js) with the React console's own marks for the
// theme and the page shown. It runs after a demo script has filled the page, and audits each
// scene named in ?scenes= at 1280 and 1440 pixels, in light, dark and forced colours. The console is
// desktop only (Ryan, 2026-12-05): 1280 pixels is the smallest window it supports.
// Each cell first proves that the browser applied it. The findings go to
// /fixture/review/report.
(async () => {
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
  const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const settle = async () => { await frame(); await wait(60); await frame(); };
  const name = new URLSearchParams(location.search).get("review") || "page";
  const scenes = (new URLSearchParams(location.search).get("scenes") || "").split(",").filter(Boolean);
  const findings = [];
  let failure = "";
  try {
    const end = Date.now() + 15000;
    while (document.documentElement.dataset.demo !== "ready") {
      if (Date.now() > end) throw new Error("the demo never filled the page" + (document.documentElement.dataset.demoStep ? " (it stopped at: " + document.documentElement.dataset.demoStep + ")" : ""));
      await wait(20);
    }
    for (const scheme of ["light","dark","forced"]) {
      for (const width of [1280,1440]) {
        const forced = scheme === "forced";
        const cell = scheme + " " + width;
        const answer = await fetch("/fixture/emulate?width=" + width + "&scheme=" + (forced ? "light" : scheme) + "&forced=" + (forced ? 1 : 0),{method:"POST"});
        if (!answer.ok) throw new Error(cell + ": the browser refused the emulation: " + await answer.text());
        await settle();
        if (innerWidth !== width) throw new Error(cell + ": the window is " + innerWidth + " pixels wide");
        if (matchMedia("(forced-colors: active)").matches !== forced) throw new Error(cell + ": forced colours are " + (forced ? "off" : "on"));
        const theme = () => document.querySelector(".agentflow-ui")?.dataset.theme;
        if (theme() !== (forced ? "light" : scheme)) throw new Error(cell + ": the theme is " + theme());
        for (const scene of scenes.length ? scenes : [""]) {
          if (scene && location.hash !== "#" + scene) { location.hash = "#" + scene; await settle(); }
          if (scene) {
            // The scene is the page shown, and the page has content.
            // Providers and Autonomy are groups of the Settings page.
            const view = scene === "providers" || scene === "autonomy" ? "settings" : scene;
            const current = [...document.querySelectorAll("#rail button[aria-current=page], .tabbar button[aria-current=page]")].map(node => node.dataset.view).filter((name, index, all) => all.indexOf(name) === index).join();
            const page = document.querySelector("#v-" + view + ".on");
            if (current !== view || !page || page.innerText.trim().length < 40) throw new Error(cell + ": the page " + scene + " is not shown (the navigation marks " + current + "; the page holds " + (page ? page.innerText.trim().length + " characters" : "nothing") + ")");
          }
          scrollTo(0,0);
          // A panel that slides in is measured where it comes to rest.
          await Promise.all(document.getAnimations().filter(item => item instanceof CSSTransition).map(item => item.finished.catch(() => undefined)));
          for (const finding of AgentflowAudit.audit()) findings.push({...finding,scene,cell});
          // A picture for a person's review; the fixture writes none unless asked.
          await fetch("/fixture/shot?name=" + encodeURIComponent([name,scene,scheme,width].filter(Boolean).join("-")),{method:"POST"});
        }
      }
    }
  } catch (error) {
    failure = String(error && error.message || error);
  }
  await fetch("/fixture/review/report",{method:"POST",body:JSON.stringify({failure,findings})});
  await fetch("/result",{method:"POST",body:"passed"});
})();
