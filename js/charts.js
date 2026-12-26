const NS = 'http://www.w3.org/2000/svg';

function svgNode(tag, attrs = {}, text = null) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  if (text !== null) node.textContent = String(text);
  return node;
}

export function renderBarChart(container, series, { compact = false, showEvery = false } = {}) {
  while (container.firstChild) container.removeChild(container.firstChild);
  const width = compact ? 760 : 650;
  const height = compact ? 120 : 156;
  const padding = { top: 17, right: 8, bottom: 25, left: 8 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const max = Math.max(1, ...series.map(item => item.total));
  const slot = innerWidth / Math.max(1, series.length);
  const barWidth = Math.max(3, Math.min(compact ? 13 : 38, slot * (compact ? 0.62 : 0.58)));
  const svg = svgNode('svg', { viewBox: `0 0 ${width} ${height}`, role: 'presentation', focusable: 'false' });

  [0.33, 0.66, 1].forEach(fraction => {
    const y = padding.top + innerHeight * (1 - fraction);
    svg.append(svgNode('line', { x1: padding.left, y1: y, x2: width - padding.right, y2: y, class: 'chart-gridline' }));
  });

  series.forEach((item, index) => {
    const xCenter = padding.left + slot * index + slot / 2;
    const barHeight = item.total > 0 ? Math.max(2, (item.total / max) * innerHeight) : 1;
    const y = padding.top + innerHeight - barHeight;
    const rect = svgNode('rect', {
      x: xCenter - barWidth / 2,
      y,
      width: barWidth,
      height: barHeight,
      rx: Math.min(5, barWidth / 2),
      class: item.date === series[series.length - 1]?.date ? 'chart-bar' : 'chart-bar-muted'
    });
    rect.append(svgNode('title', {}, `${item.date}: ${item.total} puffs`));
    svg.append(rect);

    if (!compact && (item.total > 0 || series.length <= 7)) {
      svg.append(svgNode('text', { x: xCenter, y: Math.max(10, y - 5), 'text-anchor': 'middle', class: 'chart-value' }, item.total));
    }
    const shouldLabel = showEvery || series.length <= 7 || index === 0 || index === series.length - 1 || index % 5 === 0;
    if (shouldLabel) {
      const label = compact ? item.date.slice(8) : item.label;
      svg.append(svgNode('text', { x: xCenter, y: height - 7, 'text-anchor': 'middle', class: 'chart-label' }, label));
    }
  });
  container.append(svg);
}
