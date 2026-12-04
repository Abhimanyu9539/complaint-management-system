// How the app looks in the demo video and the screenshots: the emerald palette in the light
// theme, matching the project page. The app's own default palette is violet; it reads both
// settings from localStorage before its first paint, and an init script runs before that.

/** Makes every page of the app at `appUrl` open in the emerald palette and the light theme. */
export async function useShowcaseLook(context, appUrl) {
  await context.addInitScript((origin) => {
    if (location.origin !== origin) return;
    localStorage.setItem('cms.palette', 'emerald');
    localStorage.setItem('cms.theme', 'light');
  }, new URL(appUrl).origin);
}
