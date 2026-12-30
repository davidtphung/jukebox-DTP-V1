// Only used by the review copy's 404.html. Sends an address inside the app to the app, which then opens it.
if (!window.going) {
  window.going = true;
  const root = new URL('.', document.currentScript.src).pathname, at = location.pathname;
  if (at.startsWith(root)) location.replace(root + '?go=' + encodeURIComponent('/' + at.slice(root.length) + location.search) + location.hash);
}
