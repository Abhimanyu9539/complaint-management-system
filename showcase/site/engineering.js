// Highlights the sidebar entry for the note being read: the last one whose top has passed the bar.
const links = [...document.querySelectorAll('.notes__entries a')]
  .map((a) => [document.getElementById(a.getAttribute('href').slice(1)), a])
  .filter(([note]) => note);

const highlight = () => {
  let current = null;
  for (const [note, a] of links) {
    if (note.getBoundingClientRect().top > 160) break;
    current = a;
  }
  links.forEach(([, a]) => a.classList.toggle('is-current', a === current));
};
addEventListener('scroll', () => requestAnimationFrame(highlight), { passive: true });
highlight();

// Contents fold away on narrow screens: closed at first, and closed again after picking an entry.
const toc = document.querySelector('.notes__toc');
const narrow = window.matchMedia('(max-width: 960px)');
const fit = () => { toc.open = !narrow.matches; };
fit();
narrow.addEventListener('change', fit);
toc.addEventListener('click', (event) => {
  if (narrow.matches && event.target.closest('a')) toc.open = false;
});
