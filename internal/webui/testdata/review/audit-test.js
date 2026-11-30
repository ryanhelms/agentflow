"use strict";

// audit.js against a page that breaks each rule once (broken.html): every
// rule must report its element, and nothing else.
(async () => {
  let result = "passed";
  try {
    const found = AgentflowAudit.audit().map(finding => finding.rule + " " + finding.where).sort();
    const wanted = ["contrast #faint","live #quiet","name #nameless","name #unlabelled","order #first","order #jumps","overflow #wide","target #small"].sort();
    if (found.join("\n") !== wanted.join("\n")) throw new Error("the audit found:\n" + found.join("\n") + "\nwanted:\n" + wanted.join("\n"));
  } catch (error) {
    result = error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
