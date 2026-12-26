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

export function renderBarChart(container, series, { compact = false, showEvery = false, animate = false } = {}) {
  container.replaceChildren();
  if (!Array.isArray(series) || series.length === 0) {
    container.setAttribute('aria-label', 'No usage data is available for this period.');
    return;
  }

  const width = 390;
  const height = compact ? 120 : 154;
  const padding = { top: 17, right: 8, bottom: 26, left: 33 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const maxTotal = Math.max(0, ...series.map(item => Number(item.total) || 0));
  const max = chartMaximum(maxTotal);
  const slot = innerWidth / series.length;
  const barWidth = Math.max(2, Math.min(compact ? 8 : 26, slot * (compact ? 0.58 : 0.54)));
  const lastDate = series[series.length - 1]?.date;
  const svg = svgNode('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    focusable: 'false',
    'aria-label': `${compact ? 'Thirty-day' : 'Seven-day'} puff totals. Highest day: ${maxTotal} puffs.`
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

  series.forEach((item, index) => {
    const total = Math.max(0, Number(item.total) || 0);
    const center = padding.left + slot * index + slot / 2;
    const barHeight = total > 0 ? Math.max(2, (total / max) * innerHeight) : 1;
    const bar = svgNode('rect', {
      x: center - barWidth / 2,
      y: padding.top + innerHeight - barHeight,
      width: barWidth,
      height: barHeight,
      rx: Math.min(4, barWidth / 2),
      class: `${item.date === lastDate ? 'chart-bar' : 'chart-bar-muted'}${animate ? ' chart-bar-animate' : ''} chart-bar-interactive`,
      'data-day-date': item.date,
      tabindex: '0',
      role: 'button',
      'aria-label': `${item.date}: ${total.toLocaleString()} ${total === 1 ? 'puff' : 'puffs'}. Tap for hourly breakdown.`
    });
    const title = `${item.date}: ${total.toLocaleString()} ${total === 1 ? 'puff' : 'puffs'}`;
    bar.append(svgNode('title', {}, title));
    svg.append(bar);

    if (!compact && (total > 0 || series.length <= 7)) {
      svg.append(svgNode('text', {
        x: center, y: Math.max(11, padding.top + innerHeight - barHeight - 6),
        'text-anchor': 'middle', class: 'chart-value'
      }, total));
    }

    const shouldLabel = showEvery || series.length <= 7 || index === 0 || index === series.length - 1 || index % 5 === 0;
    if (shouldLabel) {
      const label = compact ? item.date.slice(8) : item.label;
      svg.append(svgNode('text', {
        x: center, y: height - 7, 'text-anchor': 'middle', class: 'chart-label'
      }, label));
    }
  });

  container.append(svg);
}

export function renderMonthlySpendChart(container, monthlyTotals, { animate = false } = {}) {
  container.replaceChildren();
  if (!Array.isArray(monthlyTotals) || monthlyTotals.length === 0) {
    container.setAttribute('aria-label', 'No yearly spending data is available.');
    return;
  }

  const width = 390;
  const height = 148;
  const padding = { top: 18, right: 8, bottom: 26, left: 42 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const maxRupees = Math.max(0, ...monthlyTotals.map(item => (item.totalPaise || 0) / 100));
  const max = chartMaximum(Math.max(100, Math.ceil(maxRupees)));
  const slot = innerWidth / monthlyTotals.length;
  const barWidth = Math.max(10, Math.min(20, slot * 0.62));

  const svg = svgNode('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    focusable: 'false',
    'aria-label': `Monthly spending across the year. Highest month: ₹${Math.round(maxRupees).toLocaleString('en-IN')}.`
  });

  const tickValues = [...new Set([0, Math.round(max / 2), max])];
  for (const value of tickValues) {
    const y = padding.top + innerHeight * (1 - value / max);
    svg.append(svgNode('line', {
      x1: padding.left, y1: y, x2: width - padding.right, y2: y,
      class: value === 0 ? 'chart-zero-line' : 'chart-gridline'
    }));
    const label = value >= 1000 ? `₹${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k` : `₹${value}`;
    svg.append(svgNode('text', {
      x: padding.left - 6, y: y + 3, 'text-anchor': 'end', class: 'chart-axis-label'
    }, label));
  }

  monthlyTotals.forEach((item, index) => {
    const rupees = Math.max(0, (item.totalPaise || 0) / 100);
    const center = padding.left + slot * index + slot / 2;
    const barHeight = rupees > 0 ? Math.max(3, (rupees / max) * innerHeight) : 2;
    const bar = svgNode('rect', {
      x: center - barWidth / 2,
      y: padding.top + innerHeight - barHeight,
      width: barWidth,
      height: barHeight,
      rx: Math.min(5, barWidth / 2),
      class: `${item.isCurrent ? 'spend-bar-current' : 'spend-bar-muted'}${animate ? ' chart-bar-animate' : ''}`
    });
    bar.append(svgNode('title', {}, `${item.month}: ₹${rupees.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`));
    svg.append(bar);
    svg.append(svgNode('text', {
      x: center, y: height - 7, 'text-anchor': 'middle', class: item.isCurrent ? 'chart-label-active' : 'chart-label'
    }, item.label));
  });

  container.append(svg);
}

export function renderHourlyChart(container, hours) {
  container.replaceChildren();
  const list = Array.isArray(hours) ? hours : [];
  const width = 390;
  const height = 136;
  const padding = { top: 16, right: 6, bottom: 24, left: 28 };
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
