import { startScreenSwipe, settleScreens } from './animations.js';

let swiping = false;

// Follows one finger that moves sideways. `start(direction)` is asked once the direction is clear (1 is to the
// right) and returns what follows the finger, or null to leave this swipe to whatever lies behind.
export function trackSwipe(event, start, turn) {
  if (swiping || !event.isPrimary || event.button > 0) return;
  const begin = { x: event.clientX, y: event.clientY };
  let last = { x: begin.x, time: event.timeStamp };
  let speed = 0;
  let swipe = null;
  const stop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
  };
  const move = next => {
    if (next.pointerId !== event.pointerId) return;
    const dx = next.clientX - begin.x;
    const dy = next.clientY - begin.y;
    if (!swipe) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) stop(); // scrolling
      if (Math.abs(dx) < 10 || Math.abs(dx) <= Math.abs(dy)) return;
      swipe = swiping ? null : start(Math.sign(dx)); // a chart under the finger may already have taken it
      if (!swipe) {
        stop();
        return;
      }
      swiping = true;
      begin.x += Math.sign(dx) * 10; // starts from rest, without a jump
    }
    speed = (next.clientX - last.x) / Math.max(1, next.timeStamp - last.time);
    last = { x: next.clientX, time: next.timeStamp };
    swipe.move(next.clientX - begin.x);
  };
  const end = next => {
    if (next.pointerId !== event.pointerId) return;
    stop();
    if (!swipe) return;
    // Letting go must not also tap what is under the finger.
    const block = click => { click.preventDefault(); click.stopPropagation(); };
    window.addEventListener('click', block, true);
    const unblock = () => {
      window.removeEventListener('click', block, true);
      window.removeEventListener('pointerdown', unblock, true);
    };
    window.addEventListener('pointerdown', unblock, true); // the next tap counts, however soon it comes
    window.setTimeout(unblock, 360);
    if (swipe.canInterrupt) swiping = false;
    else window.setTimeout(() => { swiping = false; }, 360);
    const rested = next.timeStamp - last.time > 90;
    swipe.release(rested || next.type === 'pointercancel' ? 0 : speed, turn);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

// Lets the screens be swiped in the order of their tabs. `show` opens a screen the way its tab does.
export function bindScreenSwipes({ shell, order, getActive, show, onStart = () => {} }) {
  const find = (attribute, id) => (id ? document.querySelector(`[${attribute}="${id}"]`) : null);
  shell.addEventListener('pointerdown', event => {
    trackSwipe(event, () => {
      settleScreens();
      onStart();
      const at = order.indexOf(getActive());
      const around = [order[at - 1], order[at], order[at + 1]];
      return startScreenSwipe(...around.map(id => find('data-screen', id)), {
        pill: document.getElementById('navGlide'), tabs: around.map(id => find('data-nav-target', id))
      });
    }, step => show(order[order.indexOf(getActive()) + step]));
  });
}
