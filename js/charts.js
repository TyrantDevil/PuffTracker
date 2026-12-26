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
      class: `${item.date === lastDate ? 'chart-bar' : 'chart-bar-muted'}${animate ? ' chart-bar-animate' : ''}`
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
