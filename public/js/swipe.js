export function bindSwipe(card, { canStart, onVote }) {
  let drag = null;

  function reset() {
    drag = null;
    card.classList.remove('is-dragging');
    card.style.removeProperty('--drag-offset');
    card.style.removeProperty('--drag-angle');
    card.style.removeProperty('--show-like');
    card.style.removeProperty('--show-skip');
  }

  card.addEventListener('pointerdown', (event) => {
    if (!canStart() || !event.isPrimary || event.button !== 0 || event.target.closest('a')) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, active: false };
  });

  card.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.active) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      drag.active = true;
      card.setPointerCapture(event.pointerId);
      card.classList.add('is-dragging');
    }
    card.style.setProperty('--drag-offset', dx + 'px');
    card.style.setProperty('--drag-angle', Math.max(-12, Math.min(12, dx * .075)) + 'deg');
    card.style.setProperty(dx > 0 ? '--show-like' : '--show-skip', Math.min(Math.abs(dx) / 85, 1));
    card.style.setProperty(dx > 0 ? '--show-skip' : '--show-like', '0');
  });

  card.addEventListener('pointerup', (event) => {
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x;
    const threshold = Math.max(56, Math.min(105, card.clientWidth * .22));
    const accepted = drag.active && Math.abs(dx) >= threshold && Math.abs(dx) > Math.abs(event.clientY - drag.y);
    reset();
    if (accepted) onVote(dx > 0);
  });
  card.addEventListener('pointercancel', reset);
  card.addEventListener('lostpointercapture', reset);
  card.addEventListener('pointerleave', () => {
    if (drag && !drag.active) reset();
  });
}
