// Appended to static/app.js: a request inside a setInterval callback. The
// route is allowed, so only the timer rule is broken.
setInterval(() => { request("api/state"); }, 5000);
