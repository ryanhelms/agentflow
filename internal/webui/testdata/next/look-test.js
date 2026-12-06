"use strict";

// The look of the pages that came from the original console (TestNextLookBrowser). They carry the
// original console's own style rules (console/src/console/classic.css), and these are the sizes a
// reader notices first when one of them drifts. It runs after a demo script has filled the page.
(async () => {
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
  const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const settle = async () => { await frame(); await wait(120); await frame(); };
  const failures = [];
  const style = (selector) => {
    const node = document.querySelector(selector);
    if (!node) { failures.push(selector + " is not on the page"); return null; }
    return getComputedStyle(node);
  };
  // want maps a CSS property to its computed value.
  const look = (what, selector, want) => {
    const got = style(selector);
    if (!got) return;
    for (const [property, value] of Object.entries(want)) {
      if (got.getPropertyValue(property) !== value) failures.push(what + " (" + selector + "): " + property + " is " + got.getPropertyValue(property) + ", want " + value);
    }
  };
  try {
    const end = Date.now() + 15000;
    while (document.documentElement.dataset.demo !== "ready") {
      if (Date.now() > end) throw new Error("the demo never filled the page");
      await wait(20);
    }
    const answer = await fetch("/fixture/emulate?width=1440&scheme=dark&forced=0",{method:"POST"});
    if (!answer.ok) throw new Error("the browser refused the emulation: " + await answer.text());
    await settle();
    if (innerWidth !== 1440) throw new Error("the window is " + innerWidth + " pixels wide");

    location.hash = "#overview";
    await settle();
    look("the page's text","#page-overview",{"font-family":getComputedStyle(document.querySelector(".agentflow-ui")).getPropertyValue("--font").trim(),"font-size":"14px","line-height":"21px"});
    look("the page heading","#overview-title",{"font-size":"42px","font-weight":"650","letter-spacing":"-2.1px"});
    look("a panel heading","#attention-title",{"font-size":"20px","font-weight":"630","letter-spacing":"-0.7px"});
    look("a panel","#approvals-panel",{"padding-top":"24px","padding-left":"24px","border-top-width":"1px","display":"block"});
    look("the checkout's name","#checkout-name",{"font-size":"32px","font-weight":"620"});
    look("a fact's label","#repo-metadata dt",{"font-size":"12px"});
    look("a fact's value","#repo-metadata dd",{"font-size":"13px","line-height":"19.5px"});
    look("a group heading in a panel","#approval-open-title",{"font-size":"13px","font-weight":"600"});
    look("a tag","#approval-count",{"font-size":"12px","font-weight":"550","line-height":"17.4px"});
    look("a row's title","#page-overview .row-title",{"font-size":"14px","font-weight":"600"});
    look("a row's facts","#page-overview .row-facts",{"font-size":"13px"});
    // The page's margins are the original console's: 3 % of the window, and the heading starts the page.
    const page = document.getElementById("page-overview").getBoundingClientRect(), heading = document.getElementById("overview-title").getBoundingClientRect();
    if (Math.abs(heading.left - page.left - 43.2) > 1) failures.push("the page's gutter is " + (heading.left - page.left).toFixed(1) + " pixels, want 43.2");
    // What needs attention stands beside Approvals, as in the original console.
    const attention = document.querySelector("[aria-labelledby=attention-title]").getBoundingClientRect(), approvals = document.getElementById("approvals-panel").getBoundingClientRect();
    if (Math.abs(attention.top - approvals.top) > 1 || approvals.left < attention.right) failures.push("Approvals does not stand beside What needs attention");

    // The rail shows icons only: a page's name is in its button for tools that read text.
    for (const label of document.querySelectorAll("#rail .lbl")) {
      const box = label.getBoundingClientRect();
      if (box.width > 1 || box.height > 1) { failures.push("the rail shows the label " + label.textContent + " (" + box.width + " by " + box.height + " pixels)"); break; }
    }

    // The shell keeps its own layout and takes the original console's type, palette and flat controls.
    look("the console's text",".agentflow-ui.af-app",{"font-size":"14px","line-height":"21px","-webkit-font-smoothing":"auto"});
    look("the rail","#rail",{"background-color":"rgb(4, 14, 39)","width":"52px"});
    look("a page on the rail","#rail button[data-view]:not([aria-current])",{"height":"40px","color":"rgb(195, 208, 252)"});
    look("the current page on the rail","#rail button[aria-current=page]",{"color":"rgb(253, 255, 248)"});
    const mark = getComputedStyle(document.querySelector("#rail button[aria-current=page]"),"::before");
    if (mark.width !== "3px" || mark.backgroundColor !== "rgb(0, 223, 153)") failures.push("the mark on the current page is " + mark.width + " wide and " + mark.backgroundColor);
    look("the top bar",".top",{"height":"56px","background-color":"rgb(10, 23, 52)"});
    look("the product name",".top .brand",{"font-size":"20px","font-weight":"720"});
    look("the repository's name",".top .crumb .repo",{"font-size":"13px","font-weight":"620"});
    look("the branch","#context-branch",{"font-size":"12px","background-color":"rgb(19, 34, 72)"});
    look("the stream's state",".top .stream-state",{"font-size":"12px","font-weight":"550"});
    look("a button in the top bar",".top .btn",{"font-weight":"620","box-shadow":"none"});
    look("the status bar",".status",{"font-size":"12px","background-color":"rgb(10, 23, 52)"});

    location.hash = "#plugins";
    await settle();
    look("the Plugins heading","#plugins-title",{"font-size":"42px","font-weight":"650"});
    look("the Plugins page's text",".live-plugins-page",{"font-size":"14px","line-height":"21px"});
  } catch (error) {
    failures.push(String(error && error.message || error));
  }
  await fetch("/result",{method:"POST",body:failures.length ? failures.join("; ") : "passed"});
})();
