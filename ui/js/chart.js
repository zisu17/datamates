/* ── chart — 분석 결과 하나를 그린다 ──
   대시보드(dash.html)와 분석 만들기(b54)가 같은 함수를 쓴다. 두 곳이 따로 그리면
   만들 때 본 모양과 저장한 모양이 달라진다. 테이블은 부르는 쪽이 자기 문법으로 그린다.

   it = /analytics/build/run 의 답 { viz, dims, columns, headers, rows } */
'use strict';

const chartTok = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const chartFmt = v => typeof v === 'number' ? new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 }).format(v) : v == null ? '—' : String(v);
/* 축 숫자는 한국어 단위로 줄인다. 1,200,000 → 120만 */
const chartAxis = v => new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 }).format(v);

function drawChart(host, it) {
  if (it.viz === 'kpi') {
    host.innerHTML = `<div style="height:100%;display:flex;align-items:center;justify-content:center;font-size:40px;font-weight:700;color:var(--w-text-strong);font-variant-numeric:tabular-nums"></div>`;
    host.firstChild.textContent = chartFmt((it.rows[0] || [])[0]);
    return null;
  }
  const colors = Array.from({ length: 12 }, (_, i) => chartTok(`--w-chart-${i + 1}`));
  const text = chartTok('--w-text-2') || '#666', line = chartTok('--w-border') || '#e5e5e5';
  const base = { color: colors, textStyle: { fontFamily: getComputedStyle(document.body).fontFamily, color: text },
    animation: false, tooltip: { trigger: 'item', valueFormatter: chartFmt, confine: true } };
  const inst = echarts.getInstanceByDom(host) || echarts.init(host);
  if (it.viz === 'pie') {
    inst.setOption({ ...base, legend: { type: 'scroll', bottom: 0, textStyle: { color: text } },
      series: [{ type: 'pie', radius: ['45%', '72%'], center: ['50%', '45%'], label: { formatter: '{b} {d}%', color: text },
        data: it.rows.map(r => ({ name: chartFmt(r[0]), value: r[1] })) }] }, true);
    return inst;
  }
  /* 차원이 둘이면 둘째 차원의 값마다 계열을 나눈다. 측정값이 여럿이면 이름 앞에 붙는다 */
  const xs = [...new Set(it.rows.map(r => r[0]))], measures = it.headers.slice(it.dims), series = new Map();
  it.rows.forEach(r => measures.forEach((m, k) => {
    const name = it.dims > 1 ? (measures.length > 1 ? `${chartFmt(r[1])} · ${m}` : chartFmt(r[1])) : m;
    if (!series.has(name)) series.set(name, new Map());
    series.get(name).set(r[0], r[it.dims + k]);
  }));
  inst.setOption({ ...base, tooltip: { ...base.tooltip, trigger: 'axis', axisPointer: { type: it.viz === 'bar' ? 'shadow' : 'line' } },
    grid: { left: 8, right: 16, top: 16, bottom: series.size > 1 ? 36 : 8, containLabel: true },
    legend: series.size > 1 ? { type: 'scroll', bottom: 0, textStyle: { color: text } } : undefined,
    xAxis: { type: 'category', data: xs.map(chartFmt), axisLine: { lineStyle: { color: line } }, axisTick: { show: false }, axisLabel: { color: text, hideOverlap: true } },
    yAxis: { type: 'value', axisLabel: { color: text, formatter: chartAxis }, splitLine: { lineStyle: { color: line } } },
    series: [...series].map(([name, m]) => ({ name, type: it.viz, data: xs.map(x => m.get(x) ?? null),
      barMaxWidth: 36, itemStyle: it.viz === 'bar' ? { borderRadius: [3, 3, 0, 0] } : undefined, symbolSize: 5, lineStyle: { width: 2 } })) }, true);
  return inst;
}
