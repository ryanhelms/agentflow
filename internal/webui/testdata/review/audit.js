"use strict";

// AgentflowAudit: the accessibility rules of the phase 11 UI review, written
// here because the module takes no audit library. audit() reads the page as it
// is shown now and returns one finding per broken rule and element:
//
//   name      every control has an accessible name
//   live      every status or log region says so with aria-live
//   order     focus order follows reading order
//   target    a control is at least 24 by 24 CSS pixels
//   contrast  text contrast is at least 4.5:1 (not checked in forced colours)
//   overflow  the page does not scroll sideways
//
// docs/design/ui/review-phase-11.md says how each rule is read and what it
// leaves out.
window.AgentflowAudit = (() => {
  const CONTROLS = "a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=switch],[role=radio],[role=combobox],[role=menuitem],[tabindex]:not([tabindex='-1'])";
  const FIELDS = "input:not([type=button]):not([type=submit]):not([type=reset]),select,textarea";
  const LIVE = ["polite","assertive","off"];

  const rect = node => node.getBoundingClientRect();
  // Shown to a sighted reader: rendered, not clipped to a dot, and not parked
  // outside the page (the skip link until it has focus).
  function shown(node) {
    if (!node.checkVisibility({visibilityProperty:true,contentVisibilityAuto:true})) return false;
    const box = rect(node);
    if (box.width <= 1 || box.height <= 1) return false;
    return box.right > 0 && box.bottom + scrollY > 0;
  }
  // Where a node is seen: its box, held inside every scrolling ancestor's
  // box. A row scrolled out of a list counts as being at the list's edge.
  function seenAt(node) {
    let {top,bottom,left,right} = rect(node);
    for (let at = node.parentElement; at && at !== document.body; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const box = rect(at);
      top = Math.min(Math.max(top,box.top),box.bottom); bottom = Math.max(Math.min(bottom,box.bottom),top);
      left = Math.min(Math.max(left,box.left),box.right); right = Math.max(Math.min(right,box.right),left);
    }
    return {top,bottom,left,right};
  }
  // The box a control is pinned in: an ancestor that sticks to the window's edge, or null. Two controls are
  // compared when they are in the same box, or both in none.
  function pinned(node) {
    for (let at = node; at && at !== document.body; at = at.parentElement) {
      const position = getComputedStyle(at).position;
      if (position === "sticky" || position === "fixed") return at;
    }
    return null;
  }
  const disabled = node => !!node.closest(":disabled,[aria-disabled=true]");

  function where(node) {
    if (node.id) return "#" + node.id;
    const parts = [];
    for (let at = node; at && at.nodeType === 1 && parts.length < 4; at = at.parentElement) {
      if (at.id) { parts.unshift("#" + at.id); break; }
      const cls = [...at.classList].slice(0,2).map(name => "." + name).join("");
      parts.unshift(at.localName + cls);
    }
    return parts.join(" > ");
  }
  const snippet = text => { const clean = text.replace(/\s+/g," ").trim(); return clean.length > 40 ? clean.slice(0,40) + "…" : clean; };

  // Text a screen reader would read inside a node: no aria-hidden subtree,
  // and an image's alt text.
  function spoken(node) {
    if (node.nodeType === 3) return node.nodeValue;
    if (node.nodeType !== 1 || node.getAttribute("aria-hidden") === "true") return "";
    if (node.localName === "img") return node.getAttribute("alt") || "";
    let text = "";
    for (const child of node.childNodes) text += spoken(child);
    return text;
  }
  function accessibleName(node) {
    const ids = (node.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
    const labelled = ids.map(id => { const target = document.getElementById(id); return target ? spoken(target) : ""; }).join(" ").trim();
    if (labelled) return labelled;
    const aria = (node.getAttribute("aria-label") || "").trim();
    if (aria) return aria;
    if (node.labels && node.labels.length) {
      const text = [...node.labels].map(spoken).join(" ").trim();
      if (text) return text;
    }
    if (node.matches("input[type=button],input[type=submit],input[type=reset]") && node.value.trim()) return node.value.trim();
    if (!node.matches(FIELDS)) {
      const text = spoken(node).trim();
      if (text) return text;
    }
    return (node.getAttribute("title") || "").trim();
  }

  // Colours go through a canvas pixel, so every CSS colour form reads the same.
  const pixel = document.createElement("canvas").getContext("2d",{willReadFrequently:true});
  const parsed = new Map();
  function rgba(color) {
    if (!parsed.has(color)) {
      pixel.clearRect(0,0,1,1);
      pixel.fillStyle = "#000";
      pixel.fillStyle = color;
      pixel.fillRect(0,0,1,1);
      const [r,g,b,a] = pixel.getImageData(0,0,1,1).data;
      parsed.set(color,[r,g,b,a / 255]);
    }
    return parsed.get(color);
  }
  const over = (top, under) => { const a = top[3]; return [0,1,2].map(i => top[i] * a + under[i] * (1 - a)).concat(1); };
  function luminance(color) {
    const [r,g,b] = color.slice(0,3).map(value => { const v = value / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function ratio(a, b) {
    const [hi,lo] = [luminance(a),luminance(b)].sort((x,y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }
  // The colour behind a node: its ancestors' backgrounds, nearest first, on
  // the page's canvas. null when a picture or gradient is in the way.
  function backdrop(node) {
    const layers = [];
    for (let at = node; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.backgroundImage !== "none") return null;
      const color = rgba(style.backgroundColor);
      if (color[3] > 0) layers.push(color);
      if (color[3] >= 1) break;
    }
    let result = rgba(document.documentElement.dataset.theme === "dark" ? "#000" : "#fff");
    for (const layer of layers.reverse()) result = over(layer,result);
    return result;
  }
  function opacity(node) {
    let value = 1;
    for (let at = node; at; at = at.parentElement) value *= Number(getComputedStyle(at).opacity);
    return value;
  }

  function audit() {
    const findings = [];
    const seen = new Set();
    const add = (rule, node, detail) => {
      const key = rule + " " + where(node) + " " + detail;
      if (seen.has(key)) return;
      seen.add(key);
      findings.push({rule,where:where(node),detail});
    };
    // An open modal dialog is all a person can reach: the page behind it is inert.
    const modal = document.querySelector("dialog:modal");
    const controls = [...(modal || document).querySelectorAll(CONTROLS)].filter(shown);

    for (const node of controls) {
      if (!accessibleName(node)) add("name",node,"no accessible name");
    }

    // An alert is left out: it is assertive by its role, and stating aria-live too can make a screen reader say it twice.
    for (const node of document.querySelectorAll("[role=status],[role=log],[aria-live]")) {
      if (!LIVE.includes(node.getAttribute("aria-live"))) add("live",node,"role " + (node.getAttribute("role") || "none") + " without aria-live");
    }

    const tabbable = controls.filter(node => !disabled(node) && node.tabIndex >= 0 && !(node.localName === "input" && node.type === "radio" && !node.checked && node.name && document.querySelector('input[type=radio][name="' + CSS.escape(node.name) + '"]:checked')));
    for (const node of tabbable) {
      if (node.tabIndex > 0) add("order",node,"tabindex " + node.tabIndex + " takes the control out of reading order");
    }
    for (let i = 1; i < tabbable.length; i++) {
      const a = seenAt(tabbable[i - 1]), b = seenAt(tabbable[i]);
      // A control scrolled out of its list has no place on the page to compare, and neither has one in a bar
      // that sticks to the window's edge, when the other control is not in that bar: where the bar is drawn depends on the scroll position.
      if (a.bottom - a.top < 1 || b.bottom - b.top < 1 || pinned(tabbable[i - 1]) !== pinned(tabbable[i])) continue;
      // Going back up without moving to a later column, or back left on one line.
      const up = b.bottom <= a.top + 1 && b.left <= a.left + 1;
      const back = b.right <= a.left + 1 && b.top < a.bottom - 1 && b.bottom > a.top + 1;
      if (up || back) add("order",tabbable[i],"comes after " + where(tabbable[i - 1]) + " in focus order but before it on the page");
    }

    for (const node of controls) {
      const style = getComputedStyle(node);
      // A link in a sentence is exempt (WCAG 2.5.8, inline).
      if (style.display === "inline" && [...node.parentNode.childNodes].some(child => child !== node && child.nodeType === 3 && child.nodeValue.trim())) continue;
      const boxes = [rect(node)];
      if (node.labels) for (const label of node.labels) boxes.push(rect(label));
      if (!boxes.some(box => box.width >= 23.5 && box.height >= 23.5)) {
        add("target",node,Math.round(boxes[0].width) + " by " + Math.round(boxes[0].height) + " pixels" + (snippet(accessibleName(node)) ? " (" + snippet(accessibleName(node)) + ")" : ""));
      }
    }

    if (!matchMedia("(forced-colors: active)").matches) {
      const walker = document.createTreeWalker(modal || document.body,NodeFilter.SHOW_TEXT);
      const checked = new Set();
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        const node = text.parentElement;
        if (!text.nodeValue.trim() || checked.has(node)) continue;
        checked.add(node);
        if (node.closest("option,script,style,noscript") || !shown(node) || disabled(node)) continue;
        const style = getComputedStyle(node);
        const behind = backdrop(node);
        if (!behind) continue;
        const ink = rgba(style.color);
        const color = over([ink[0],ink[1],ink[2],ink[3] * opacity(node)],behind);
        const value = ratio(color,behind);
        if (value < 4.5) add("contrast",node,value.toFixed(2) + ":1 (" + snippet(text.nodeValue) + ")");
      }
    }

    const root = document.documentElement;
    if (root.scrollWidth > innerWidth + 1) {
      const wide = [...document.body.querySelectorAll("*")].filter(node => shown(node) && rect(node).right > innerWidth + 1 && !node.closest(".sr-only"))
        .filter(node => { for (let at = node.parentElement; at && at !== document.body; at = at.parentElement) { const flow = getComputedStyle(at).overflowX; if (flow === "auto" || flow === "scroll" || flow === "hidden" || flow === "clip") return false; } return true; });
      const deepest = wide.filter(node => !wide.some(other => other !== node && node.contains(other))).slice(0,3);
      add("overflow",deepest[0] || root,"the page is " + root.scrollWidth + " pixels wide in a " + innerWidth + " pixel window" + (deepest.length ? "; widest: " + deepest.map(where).join(", ") : ""));
    }
    return findings;
  }

  return {audit,accessibleName};
})();
