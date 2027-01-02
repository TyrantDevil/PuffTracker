import { unfoldMonths, prefersReducedMotion } from './animations.js';
import { formatShortDate } from './statistics.js';
const NS = 'http://www.w3.org/2000/svg';

function svgNode(tag, attrs = {}, text = null) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  if (text !== null) node.textContent = String(text);
  return node;
}

function chartMaximum(value) {
  if (value <= 1) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

// What a finger that slides over the chart reads from a bar: how much, and when.
function readingOf(item, total) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? new Date(`${item.date}T12:00`) : null;
  const when = item.rangeLabel ?? (day ? `${day.toLocaleDateString('en-GB', { weekday: 'short' })} ${formatShortDate(day)}` : item.label);
  return { 'data-read': total === null ? 'No data' : `${total.toLocaleString()} ${total === 1 ? 'puff' : 'puffs'}`, 'data-read-when': when, 'data-read-date': item.date };
}

export function renderBarChart(container, series, { compact = false, showEvery = false, animate = false, interactive = true, limit = null, weekdayLabels = false, endsToday = true, daysPerBar = 1 } = {}) {
  container.replaceChildren();
  if (!Array.isArray(series) || series.length === 0) {
    container.setAttribute('aria-label', 'No usage data is available for this period.');
    return;
  }

  const hasLimit = limit !== null && Number.isFinite(limit) && limit > 0;
  const limitText = hasLimit ? `Limit ${limit.toLocaleString()}` : '';
  const width = 390;
  const height = compact ? 132 : 168;
  const rightGutter = hasLimit ? Math.max(58, Math.ceil(limitText.length * 6.8 + 12)) : 8;
  const padding = { top: hasLimit ? 26 : 18, right: rightGutter, bottom: 30, left: 36 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const maxTotal = Math.max(0, ...series.map(item => item.hasData === false ? 0 : (Number(item.total) || 0)));
  const scalePeak = hasLimit ? Math.max(maxTotal, limit) : maxTotal;
  const max = chartMaximum(scalePeak);
  const slot = innerWidth / series.length;
  const barWidth = Math.max(2, Math.min(compact ? 10 : 28, slot * (compact ? 0.58 : 0.6)));
  const lastDate = series[series.length - 1]?.date;
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const svg = svgNode('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    focusable: 'false',
    'data-days': daysPerBar,
    'aria-label': `Usage totals. Highest: ${maxTotal} puffs.${hasLimit ? ` Daily limit: ${limit}.` : ''}`
  });

  const tickValues = [...new Set([0, Math.round(max / 2), max])];
  for (const value of tickValues) {
    const y = padding.top + innerHeight * (1 - value / max);
    svg.append(svgNode('line', {
      x1: padding.left, y1: y, x2: width - padding.right, y2: y,
      class: value === 0 ? 'chart-zero-line' : 'chart-gridline'
    }));
    svg.append(svgNode('text', {
      x: padding.left - 6, y: y + 3, 'text-anchor': 'end', class: 'chart-axis-label'
    }, value));
  }

  const labelEvery = series.length <= 7 ? 1 : (series.length <= 16 ? 2 : 5);
  series.forEach((item, index) => {
    const noData = item.hasData === false;
    const total = noData ? 0 : Math.max(0, Number(item.total) || 0);
    const center = padding.left + slot * index + slot / 2;

    if (noData) {
      const stub = svgNode('line', {
        x1: center - Math.min(6, barWidth / 2),
        y1: padding.top + innerHeight - 3,
        x2: center + Math.min(6, barWidth / 2),
        y2: padding.top + innerHeight - 3,
        class: 'chart-nodata-stub',
        ...readingOf(item, null)
      });
      stub.append(svgNode('title', {}, `${item.rangeLabel ?? item.date}: no data`));
      svg.append(stub);
      if (!compact && series.length <= 7) {
        svg.append(svgNode('text', {
          x: center, y: padding.top + innerHeight - 9,
          'text-anchor': 'middle', class: 'chart-nodata-label'
        }, 'no data'));
      }
    } else {
      const barHeight = total > 0 ? Math.max(3, (total / max) * innerHeight) : 1.5;
      const isLast = endsToday && item.date === lastDate;
      let barTone;
      if (hasLimit) {
        if (total > limit) barTone = 'chart-bar-over';
        else if (isLast) barTone = 'chart-bar-today';
        else barTone = 'chart-bar-under';
      } else {
        barTone = isLast ? 'chart-bar' : (item.isPartial ? 'chart-bar-partial' : 'chart-bar-muted');
      }
      const attrs = {
        x: center - barWidth / 2,
        y: padding.top + innerHeight - barHeight,
        width: barWidth,
        height: barHeight,
        rx: Math.min(4, barWidth / 2),
        class: `${barTone}${animate ? ' chart-bar-animate' : ''}${interactive ? ' chart-bar-interactive' : ''}`,
        ...readingOf(item, total)
      };
      if (interactive) {
        attrs['data-day-date'] = item.date;
        attrs.tabindex = '0';
        attrs.role = 'button';
        attrs['aria-label'] = `${item.rangeLabel ?? item.date}: ${total.toLocaleString()} ${total === 1 ? 'puff' : 'puffs'}. Tap for breakdown.`;
      }
      const bar = svgNode('rect', attrs);
      bar.append(svgNode('title', {}, `${item.rangeLabel ?? item.date}: ${total.toLocaleString()} ${total === 1 ? 'puff' : 'puffs'}`));
      svg.append(bar);

      if (!compact && (total > 0 || series.length <= 13)) {
        svg.append(svgNode('text', {
          x: center, y: Math.max(11, padding.top + innerHeight - barHeight - 6),
          'text-anchor': 'middle', class: 'chart-value'
        }, total));
      }
    }

    const shouldLabel = showEvery || series.length <= 13 || index === 0 || index === series.length - 1 || index % labelEvery === 0;
    if (shouldLabel) {
      let label = item.label;
      if (weekdayLabels && /^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
        if (endsToday && index === series.length - 1) {
          label = 'Today';
        } else {
          const [y, m, d] = item.date.split('-').map(Number);
          label = weekdays[new Date(y, m - 1, d).getDay()];
        }
      } else if (compact && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && series.length > 13) {
        label = item.date.slice(8);
      }
      svg.append(svgNode('text', {
        x: center, y: height - 8, 'text-anchor': 'middle', class: noData ? 'chart-nodata-axis' : (weekdayLabels && endsToday && index === series.length - 1 ? 'chart-label-active' : 'chart-label')
      }, label));
    }
  });

  if (hasLimit) {
    const limitY = padding.top + innerHeight * (1 - limit / max);
    const labelY = Math.max(12, Math.min(padding.top + innerHeight - 3, limitY + 4));
    svg.append(svgNode('line', {
      x1: padding.left, y1: limitY, x2: width - padding.right, y2: limitY,
      class: 'chart-limit-line'
    }));
    svg.append(svgNode('text', {
      x: width - padding.right + 6, y: labelY,
      'text-anchor': 'start', class: 'chart-limit-label'
    }, limitText));
  }

  container.append(svg);
}

const RESHAPE_MS = 560;
const numberIn = (node, name) => Number(node.getAttribute(name));

// Where every bar of a chart is, read before another range is drawn. Null for a chart without upright bars.
export function readBars(container) {
  const svg = container.querySelector('svg[data-days]');
  const marks = svg ? [...svg.querySelectorAll('[data-read]')] : [];
  if (marks.length < 2 || prefersReducedMotion()) return null;
  const middles = marks.map(mark => (mark.tagName === 'rect' ? numberIn(mark, 'x') + numberIn(mark, 'width') / 2 : (numberIn(mark, 'x1') + numberIn(mark, 'x2')) / 2));
  const slot = (middles.at(-1) - middles[0]) / (marks.length - 1);
  const days = numberIn(svg, 'data-days');
  return {
    svg, days, slot, right: middles.at(-1) + slot / 2, floor: numberIn(svg.querySelector('.chart-zero-line'), 'y1'),
    bars: marks.map((node, index) => ({
      node, middle: middles[index], width: numberIn(node, 'width'), height: numberIn(node, 'height'), date: node.dataset.readDate, fromRight: marks.length - 1 - index
    })).filter(bar => bar.node.tagName === 'rect')
  };
}

// Changes the range without a break: days squeeze together to make room for more, or spread out. Every bar
// moves between its places on the two time scales, and only bars of another length of time fade into each other.
export function reshapeBars(container, before) {
  const after = readBars(container);
  if (!after) return;
  const { svg } = after;
  const sameDays = before.days === after.days;
  const on = (bar, own, chart) => { // the place of a bar on the time scale of the other chart
    const span = own.days * (chart.slot / chart.days);
    return { middle: chart.right - (bar.fromRight + 0.5) * span, width: bar.width * (span / own.slot), height: bar.height };
  };
  const oldBars = new Map(before.bars.map(bar => [bar.date, bar]));
  const newDates = new Set(after.bars.map(bar => bar.date));
  const moves = after.bars.map(bar => ({ node: bar.node, from: (sameDays && oldBars.get(bar.date)) || on(bar, after, before), to: bar, fade: sameDays ? 0 : 1 }));
  const leaving = before.bars.filter(bar => !sameDays || !newDates.has(bar.date)).map(bar => {
    const node = svgNode('rect', { class: bar.node.getAttribute('class').replace('chart-bar-interactive', ''), 'aria-hidden': 'true', 'pointer-events': 'none' });
    return { node, from: bar, to: on(bar, before, after), fade: sameDays ? 0 : -1 };
  });
  const clip = svgNode('clipPath', { id: 'chartPlot' });
  clip.append(svgNode('rect', { x: 34, y: -20, width: after.right - 34, height: after.floor + 20 }));
  svg.prepend(clip, ...leaving.map(move => move.node));
  const all = [...moves, ...leaving];
  all.forEach(({ node }) => node.setAttribute('clip-path', 'url(#chartPlot)'));
  const place = ({ node, from, to, fade }, share) => {
    const [middle, width, height] = ['middle', 'width', 'height'].map(name => from[name] + (to[name] - from[name]) * share);
    for (const [name, value] of Object.entries({ x: middle - width / 2, y: after.floor - height, width, height, rx: Math.min(4, width / 2) })) node.setAttribute(name, String(value));
    if (fade) node.style.opacity = share === 1 ? '' : String(fade > 0 ? share : 1 - share);
  };
  svg.querySelectorAll('.chart-value, .chart-label, .chart-label-active, .chart-nodata-label, .chart-nodata-axis, .chart-nodata-stub').forEach(text => {
    text.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: RESHAPE_MS });
  });
  const started = performance.now();
  const step = now => {
    if (!svg.isConnected) return; // another range was chosen meanwhile, and starts from here
    const time = Math.min(1, Math.max(0, (now - started) / RESHAPE_MS));
    const share = time < 0.5 ? 4 * time ** 3 : 1 - ((2 - 2 * time) ** 3) / 2;
    all.forEach(move => place(move, share));
    if (time < 1) {
      requestAnimationFrame(step);
      return;
    }
    leaving.forEach(({ node }) => node.remove());
    clip.remove();
    moves.forEach(({ node }) => node.removeAttribute('clip-path'));
  };
  all.forEach(move => place(move, 0));
  requestAnimationFrame(step);
}

export function renderMonthlySpendChart(container, monthlyTotals, { animate = false } = {}) {
  container.replaceChildren();
  if (!Array.isArray(monthlyTotals) || monthlyTotals.length === 0) {
    container.setAttribute('aria-label', 'No yearly spending data is available.');
    return;
  }
  const maxPaise = Math.max(100, ...monthlyTotals.map(item => item.totalPaise || 0));
  const withSpend = monthlyTotals.filter(item => (item.totalPaise || 0) > 0);
  const withoutSpend = monthlyTotals.filter(item => !((item.totalPaise || 0) > 0));
  const expanded = container.dataset.showAllMonths === '1';

  const createMonthRow = item => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `hbar-row${item.isCurrent ? ' is-current' : ''}${(item.totalPaise || 0) > 0 ? ' has-spend' : ''}`;
    btn.dataset.spendMonth = item.month;
    const rupees = (item.totalPaise || 0) / 100;
    btn.setAttribute('aria-label', `${item.name}: ₹${rupees.toLocaleString('en-IN', { maximumFractionDigits: 2 })}. Tap to view expenses.`);

    const name = document.createElement('span');
    name.className = 'hbar-name';
    name.textContent = item.name;

    const track = document.createElement('span');
    track.className = 'hbar-track';
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = `hbar-fill${animate ? ' hbar-fill-animate' : ''}`;
    fill.style.width = (item.totalPaise || 0) > 0 ? `${Math.max(4, Math.round((item.totalPaise / maxPaise) * 100))}%` : '0%';
    track.append(fill);

    const amt = document.createElement('strong');
    amt.className = 'hbar-amount rounded-num';
    amt.textContent = (item.totalPaise || 0) > 0
      ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(rupees)
      : '—';

    btn.append(name, track, amt);
    return btn;
  };

  if (withSpend.length > 0) {
    const activeList = document.createElement('div');
    activeList.className = 'hbar-list';
    for (const item of withSpend) activeList.append(createMonthRow(item));
    container.append(activeList);
  } else {
    const emptyMsg = document.createElement('p');
    emptyMsg.className = 'muted-copy hbar-empty';
    emptyMsg.textContent = 'No spending recorded yet this year.';
    container.append(emptyMsg);
  }

  if (withoutSpend.length > 0) {
    const emptyList = document.createElement('div');
    emptyList.className = 'hbar-list hbar-empty-months';
    emptyList.hidden = !expanded;
    for (const item of withoutSpend) emptyList.append(createMonthRow(item));

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'show-more-button';
    toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    toggle.textContent = expanded ? 'Hide empty months' : 'Show all months';
    toggle.addEventListener('click', () => {
      const nextExpanded = container.dataset.showAllMonths !== '1';
      container.dataset.showAllMonths = nextExpanded ? '1' : '0';
      unfoldMonths(emptyList, nextExpanded);
      toggle.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
      toggle.textContent = nextExpanded ? 'Hide empty months' : 'Show all months';
    });

    container.append(emptyList, toggle);
  }
}

export function renderHorizontalSeriesChart(container, series) {
  container.replaceChildren();
  const maxVal = Math.max(1, ...series.map(item => item.hasData ? (item.total || 0) : 0));
  const withData = series.filter(item => item.hasData);
  const withoutData = series.filter(item => !item.hasData);
  const expanded = container.dataset.showAllTrendMonths === '1';

  const makeRow = item => {
    const row = document.createElement('div');
    row.className = `hbar-row hbar-row-static${item.isCurrent ? ' is-current' : ''}`;

    const name = document.createElement('span');
    name.className = 'hbar-name';
    name.textContent = item.label;

    const track = document.createElement('span');
    track.className = 'hbar-track';
    track.setAttribute('aria-hidden', 'true');
    if (item.hasData) {
      const fill = document.createElement('span');
      fill.className = 'hbar-fill hbar-fill-mint';
      fill.style.width = item.total > 0 ? `${Math.max(4, Math.round((item.total / maxVal) * 100))}%` : '0%';
      track.append(fill);
    }

    const val = document.createElement('strong');
    val.className = `hbar-amount rounded-num${item.hasData ? '' : ' hbar-nodata'}`;
    val.textContent = item.hasData ? item.total.toLocaleString() : 'no data';

    row.append(name, track, val);
    return row;
  };

  if (withData.length > 0) {
    const activeList = document.createElement('div');
    activeList.className = 'hbar-list hbar-list-mint';
    for (const item of withData) activeList.append(makeRow(item));
    container.append(activeList);
  } else {
    const emptyMsg = document.createElement('p');
    emptyMsg.className = 'muted-copy hbar-empty';
    emptyMsg.textContent = 'No usage recorded in the last 12 months yet.';
    container.append(emptyMsg);
  }

  if (withoutData.length > 0) {
    const hiddenList = document.createElement('div');
    hiddenList.className = 'hbar-list hbar-list-mint hbar-empty-months';
    hiddenList.hidden = !expanded;
    for (const item of withoutData) hiddenList.append(makeRow(item));

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'show-more-button';
    toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    toggle.textContent = expanded ? 'Hide empty months' : 'Show all months';
    toggle.addEventListener('click', () => {
      const next = container.dataset.showAllTrendMonths !== '1';
      container.dataset.showAllTrendMonths = next ? '1' : '0';
      unfoldMonths(hiddenList, next);
      toggle.setAttribute('aria-expanded', next ? 'true' : 'false');
      toggle.textContent = next ? 'Hide empty months' : 'Show all months';
    });
    container.append(hiddenList, toggle);
  }
}

export function renderHourlyChart(container, hours) {
  container.replaceChildren();
  const list = Array.isArray(hours) ? hours : [];
  const width = 390;
  const height = 136;
  const padding = { top: 16, right: 6, bottom: 26, left: 32 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const maxVal = Math.max(0, ...list.map(item => item.count || 0));
  const max = chartMaximum(Math.max(1, maxVal));
  const slot = innerWidth / 24;
  const barWidth = Math.max(4, slot * 0.62);
  const svg = svgNode('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    focusable: 'false',
    'aria-label': `24-hour breakdown. Peak hour count: ${maxVal} puffs.`
  });
  for (const value of [...new Set([0, Math.round(max / 2), max])]) {
    const y = padding.top + innerHeight * (1 - value / max);
    svg.append(svgNode('line', { x1: padding.left, y1: y, x2: width - padding.right, y2: y, class: value === 0 ? 'chart-zero-line' : 'chart-gridline' }));
    svg.append(svgNode('text', { x: padding.left - 5, y: y + 3, 'text-anchor': 'end', class: 'chart-axis-label' }, value));
  }
  list.forEach(item => {
    const count = item.count || 0;
    const center = padding.left + slot * item.hour + slot / 2;
    const barHeight = count > 0 ? Math.max(3, (count / max) * innerHeight) : 1.5;
    const bar = svgNode('rect', {
      x: center - barWidth / 2,
      y: padding.top + innerHeight - barHeight,
      width: barWidth,
      height: barHeight,
      rx: 3,
      class: count > 0 ? 'chart-bar' : 'chart-bar-muted'
    });
    bar.append(svgNode('title', {}, `${String(item.hour).padStart(2, '0')}:00: ${count} ${count === 1 ? 'puff' : 'puffs'}`));
    svg.append(bar);
    if (item.hour % 6 === 0 || item.hour === 23) {
      svg.append(svgNode('text', { x: center, y: height - 6, 'text-anchor': 'middle', class: 'chart-label' }, String(item.hour).padStart(2, '0')));
    }
  });
  container.append(svg);
}

export function renderHeatmapChart(gridContainer, legendContainer, heatmap) {
  gridContainer.replaceChildren();
  if (legendContainer) legendContainer.replaceChildren();
  if (!heatmap || !Array.isArray(heatmap.cells)) return;

  const weekdaysFull = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const weekdaysAxis = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];

  const monthRow = document.createElement('div');
  monthRow.className = 'heatmap-months';
  monthRow.setAttribute('aria-hidden', 'true');
  monthRow.append(document.createElement('span'));
  let lastShownWeek = -2;
  for (const mh of heatmap.monthHeaders) {
    const lbl = document.createElement('span');
    lbl.className = 'heatmap-month-label';
    if (mh.label && (mh.week - lastShownWeek) >= 2) {
      lbl.textContent = mh.label;
      lastShownWeek = mh.week;
    }
    monthRow.append(lbl);
  }
  gridContainer.append(monthRow);

  const body = document.createElement('div');
  body.className = 'heatmap-body';
  for (let r = 0; r < 7; r += 1) {
    const axis = document.createElement('span');
    axis.className = 'heatmap-day-label';
    axis.setAttribute('aria-hidden', 'true');
    axis.textContent = weekdaysAxis[r];
    body.append(axis);
    for (let w = 0; w < heatmap.weeks; w += 1) {
      const cell = heatmap.cells[w * 7 + r];
      if (!cell || cell.isFuture) {
        const spacer = document.createElement('span');
        spacer.className = 'heatmap-cell is-future';
        spacer.setAttribute('aria-hidden', 'true');
        body.append(spacer);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `heatmap-cell haptic-no-wrap is-${cell.level}${cell.isToday ? ' is-today' : ''}`;
      btn.dataset.heatmapDate = cell.date;
      const statusText = !cell.hasData
        ? 'no data'
        : (heatmap.hasLimit
          ? `${cell.total} ${cell.total === 1 ? 'puff' : 'puffs'} (${cell.level === 'over' ? 'over limit' : (cell.level === 'close' ? 'close to limit' : 'under limit')})`
          : `${cell.total} ${cell.total === 1 ? 'puff' : 'puffs'}`);
      btn.setAttribute('aria-label', `${weekdaysFull[r]} ${cell.date}: ${statusText}${cell.isToday ? ', today' : ''}`);
      body.append(btn);
    }
  }
  gridContainer.append(body);

  if (legendContainer) {
    if (heatmap.hasLimit) {
      for (const [cls, text] of [['is-under', 'Under limit'], ['is-close', 'Close'], ['is-over', 'Over']]) {
        const item = document.createElement('span');
        item.className = 'heatmap-legend-item';
        const sw = document.createElement('span');
        sw.className = `heatmap-swatch ${cls}`;
        item.append(sw, document.createTextNode(text));
        legendContainer.append(item);
      }
    } else {
      const less = document.createElement('span');
      less.textContent = 'Less';
      legendContainer.append(less);
      for (const cls of ['is-shade-0', 'is-shade-1', 'is-shade-2', 'is-shade-3']) {
        const sw = document.createElement('span');
        sw.className = `heatmap-swatch ${cls}`;
        legendContainer.append(sw);
      }
      const more = document.createElement('span');
      more.textContent = 'More';
      legendContainer.append(more);
    }
  }
}

export function renderPeakHoursClock(container, hourlyData, formatHourFn) {
  container.replaceChildren();
  if (!hourlyData || hourlyData.total === 0) {
    const msg = document.createElement('p');
    msg.className = 'muted-copy';
    msg.textContent = 'Log a puff to build your clock.';
    container.append(msg);
    return;
  }

  const size = 180;
  const cx = size / 2;
  const cy = size / 2;
  const innerR = 44;
  const minOuterR = 50;
  const maxOuterR = 68;
  const peakCount = Math.max(1, hourlyData.peakCount);
  const peakText = formatHourFn(hourlyData.peakHour);

  const svg = svgNode('svg', {
    viewBox: `0 0 ${size} ${size}`,
    class: 'peak-clock-svg',
    role: 'img',
    focusable: 'false',
    'aria-label': `24-hour usage clock. Busiest hour: ${peakText} with ${hourlyData.peakCount} ${hourlyData.peakCount === 1 ? 'puff' : 'puffs'}.`
  });

  svg.append(svgNode('text', { x: cx, y: 12, 'text-anchor': 'middle', class: 'clock-axis-label' }, '12 AM'));
  svg.append(svgNode('text', { x: cx, y: size - 4, 'text-anchor': 'middle', class: 'clock-axis-label' }, '12 PM'));

  for (const item of hourlyData.hours) {
    const angle = (item.hour / 24) * Math.PI * 2 - Math.PI / 2;
    const isPeak = item.hour === hourlyData.peakHour && item.count > 0;
    const outerR = item.count > 0
      ? minOuterR + (item.count / peakCount) * (maxOuterR - minOuterR)
      : minOuterR - 2;
    const x1 = cx + Math.cos(angle) * innerR;
    const y1 = cy + Math.sin(angle) * innerR;
    const x2 = cx + Math.cos(angle) * outerR;
    const y2 = cy + Math.sin(angle) * outerR;
    const line = svgNode('line', {
      x1: x1.toFixed(1),
      y1: y1.toFixed(1),
      x2: x2.toFixed(1),
      y2: y2.toFixed(1),
      class: isPeak ? 'clock-bar-peak' : (item.count > 0 ? 'clock-bar-active' : 'clock-bar-zero')
    });
    line.append(svgNode('title', {}, `${formatHourFn(item.hour)}: ${item.count} ${item.count === 1 ? 'puff' : 'puffs'}`));
    svg.append(line);
  }

  svg.append(svgNode('text', { x: cx, y: cy + 1, 'text-anchor': 'middle', class: 'clock-center-hour' }, peakText));
  svg.append(svgNode('text', { x: cx, y: cy + 17, 'text-anchor': 'middle', class: 'clock-center-sub' }, 'busiest'));
  container.append(svg);
}
