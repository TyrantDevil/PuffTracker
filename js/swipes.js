import { startScreenSwipe, settleScreens, showReading, hideReading } from './animations.js';

let swiping = false;

// Letting go must not also tap what is under the finger.
function blockNextClick() {
  const block = click => { click.preventDefault(); click.stopPropagation(); };
  const unblock = () => {
    window.removeEventListener('click', block, true);
    window.removeEventListener('pointerdown', unblock, true);
  };
  window.addEventListener('click', block, true);
  window.addEventListener('pointerdown', unblock, true); // the next tap counts, however soon it comes
  window.setTimeout(unblock, 360);
}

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
    blockNextClick();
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

const HOLD_MS = 220;

// Press and hold a chart, then slide along it: the bar under the finger says what it stands for. A quick tap
// still opens its day, a slow one that stays on its bar does too, and moving before the hold is a swipe.
export function bindChartReader(chart) {
  chart.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button > 0 || !chart.querySelector('[data-read]')) return;
    const startedAt = performance.now();
    let reading = false;
    let first = null;
    let slid = false;
    const read = x => {
      const middle = mark => { const box = mark.getBoundingClientRect(); return box.left + box.width / 2; };
      const marks = [...chart.querySelectorAll('[data-read]')]; // a refresh may have redrawn them
      if (!marks.length) return;
      const nearest = marks.reduce((best, mark) => (Math.abs(middle(mark) - x) < Math.abs(middle(best) - x) ? mark : best));
      first ??= nearest.dataset.readDate;
      slid ||= nearest.dataset.readDate !== first;
      showReading(chart, nearest);
    };
    const timer = window.setTimeout(() => {
      reading = true;
      read(event.clientX);
    }, HOLD_MS);
    const move = next => {
      if (next.pointerId !== event.pointerId) return;
      if (reading) {
        next.stopImmediatePropagation(); // the chart and the screens leave this one alone
        read(next.clientX);
      } else if (Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) > 8) end(next);
    };
    const end = next => {
      if (next.pointerId !== event.pointerId) return;
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      if (!reading) return;
      hideReading(chart);
      if (slid || performance.now() - startedAt > 600) blockNextClick();
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
  });
}
