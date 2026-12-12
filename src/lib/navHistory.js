// Has the visitor moved between pages inside Cosmeo in this tab? Used by
// "back" buttons: someone who opened a shared item link has no Cosmeo page
// to go back to (the browser's back would leave the site), so they go to the
// catalog instead. App.jsx calls notePageView() on every address change.
let pageViews = 0;

export function notePageView() {
  pageViews += 1;
}

export const canGoBackInApp = () => pageViews > 1;
