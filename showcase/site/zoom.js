// Screenshots and graph drawings open larger in a dialog, under their caption. Without JavaScript
// each is a plain link to its image file.

const links = [...document.querySelectorAll('a[data-zoom]')];

/** The figure's caption, or the name of the graph a drawing belongs to, as nodes to show. */
function captionOf(link) {
  const caption = link.closest('figure')?.querySelector('figcaption')
    ?? link.closest('details')?.querySelector('summary');
  return caption ? [...caption.cloneNode(true).childNodes] : [];
}

function buildDialog() {
  const dialog = document.createElement('dialog');
  dialog.className = 'lightbox';
  dialog.setAttribute('aria-labelledby', 'lightbox-title');
  const bar = document.createElement('div');
  bar.className = 'lightbox__bar';
  const title = document.createElement('p');
  title.className = 'lightbox__title';
  title.id = 'lightbox-title';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn lightbox__close';
  close.innerHTML = '<span aria-hidden="true">×</span> Close';
  const image = document.createElement('img');
  image.className = 'lightbox__img';
  bar.append(title, close);
  dialog.append(bar, image);
  document.body.append(dialog);
  return { dialog, title, close, image };
}

if (links.length) {
  const { dialog, title, close, image } = buildDialog();
  let opener = null;

  close.addEventListener('click', () => dialog.close());
  // A click on the backdrop reaches the dialog itself, at a point outside its box.
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right
      && event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside) dialog.close();
  });
  dialog.addEventListener('close', () => {
    opener?.focus();
    opener = null;
  });

  for (const link of links) {
    link.addEventListener('click', (event) => {
      // A modified or middle click still opens the file the usual way.
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const thumb = link.querySelector('img');
      const width = Number(thumb.getAttribute('width'));
      const height = Number(thumb.getAttribute('height'));
      // The CSS sizes the image from these before it loads, so the dialog never jumps.
      image.style.setProperty('--ratio', String(width / height));
      image.style.setProperty('--natural-width', `${width}px`);
      image.src = link.href;
      image.alt = thumb.alt;
      title.replaceChildren(...captionOf(link));
      opener = link;
      dialog.showModal();
    });
  }
}
