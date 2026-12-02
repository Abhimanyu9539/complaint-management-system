// Workflow clips: play while on screen, pause when not. With reduced motion they never autoplay;
// they get controls instead, so a visitor can still choose to watch.

const clips = [...document.querySelectorAll('figure.clip video')];
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

function setUp() {
  if (reduce.matches) {
    for (const v of clips) {
      v.pause();
      v.controls = true;
    }
    return null;
  }
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) {
        target.play().catch(() => { target.controls = true; });
      } else {
        target.pause();
      }
    }
  }, { threshold: 0.5 });
  for (const v of clips) seen.observe(v);
  return seen;
}

let observer = setUp();
reduce.addEventListener('change', () => {
  observer?.disconnect();
  observer = setUp();
});
