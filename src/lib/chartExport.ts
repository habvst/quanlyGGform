/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { HospitalAnalyticsResult, HospitalChartId } from './hospitalAnalyticsTypes';

/**
 * Convert a rendered Recharts SVG inside a container element into a high-DPI PNG data URL.
 * Pure browser Canvas 2D — zero external dependencies, works cleanly on Chrome 109 / Windows 7.
 */
export async function exportChartSvgToPngDataUrl(
  containerEl: HTMLElement | null,
  title: string,
  subtitle?: string
): Promise<string | null> {
  if (!containerEl) return null;
  const svgEl = containerEl.querySelector('svg');
  if (!svgEl) return null;

  try {
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    const rect = svgEl.getBoundingClientRect();
    const svgW = Math.max(320, Math.round(rect.width || Number(svgEl.getAttribute('width')) || 720));
    const svgH = Math.max(200, Math.round(rect.height || Number(svgEl.getAttribute('height')) || 320));

    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(svgW));
    clone.setAttribute('height', String(svgH));

    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(clone);
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('SVG load error'));
      img.src = url;
    });

    const scale = 2;
    const headerH = subtitle ? 56 : 38;
    const padX = 20;
    const canvas = document.createElement('canvas');
    canvas.width = (svgW + padX * 2) * scale;
    canvas.height = (svgH + headerH + 20) * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      URL.revokeObjectURL(url);
      return null;
    }

    ctx.scale(scale, scale);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, svgW + padX * 2, svgH + headerH + 20);

    ctx.fillStyle = '#172B3A';
    ctx.font = 'bold 14px "Times New Roman", Arial, sans-serif';
    ctx.fillText(title, padX, 24);

    if (subtitle) {
      ctx.fillStyle = '#64748B';
      ctx.font = '11px "Times New Roman", Arial, sans-serif';
      ctx.fillText(subtitle, padX, 42);
    }

    ctx.drawImage(img, padX, headerH, svgW, svgH);
    URL.revokeObjectURL(url);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export function triggerDataUrlDownload(dataUrl: string, fileName: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Truncate Vietnamese label cleanly for canvas charts
 */
function clipLabel(text: string, maxLen: number): string {
  const s = (text || '').trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

/**
 * Draw crisp programmatic chart PNGs directly from verified analytics data.
 * Used as a guaranteed fallback during Word/PDF export even when a chart tab is off-screen.
 */
export function renderFallbackChartPng(
  chartId: HospitalChartId,
  analytics: Omit<HospitalAnalyticsResult, 'validResponses' | 'redactedTextSamples'>
): { title: string; dataUrl: string } | null {
  const width = 920;
  const height = 430;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  const palette = ['#0F766E', '#14B8A6', '#2563EB', '#16A34A', '#D97706', '#0891B2', '#4F46E5', '#64748B'];

  const drawHeader = (title: string, subtitle: string) => {
    ctx.fillStyle = '#101B2D';
    ctx.font = 'bold 20px "Times New Roman", Arial, sans-serif';
    ctx.fillText(title, 30, 38);
    ctx.fillStyle = '#64748B';
    ctx.font = '13px "Times New Roman", Arial, sans-serif';
    ctx.fillText(subtitle, 30, 60);
  };

  const drawBarChart = (
    title: string,
    subtitle: string,
    items: Array<{ label: string; value: number }>,
    unit: string,
    color = '#0F766E'
  ) => {
    drawHeader(title, subtitle);
    if (items.length === 0) return null;
    const padL = 62;
    const padR = 30;
    const padT = 92;
    const padB = 96;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const maxVal = Math.max(...items.map((i) => i.value), 1);

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g++) {
      const y = padT + (plotH * g) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      const valLabel = ((maxVal * (4 - g)) / 4).toFixed(maxVal < 10 ? 1 : 0);
      ctx.fillStyle = '#64748B';
      ctx.font = '11px "Times New Roman", Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(valLabel, padL - 8, y + 4);
    }

    const slotW = plotW / items.length;
    const barW = Math.min(54, Math.max(18, slotW * 0.58));

    items.forEach((item, idx) => {
      const x = padL + idx * slotW + (slotW - barW) / 2;
      const h = (item.value / maxVal) * plotH;
      const y = padT + plotH - h;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, barW, h);

      ctx.fillStyle = '#172B3A';
      ctx.font = 'bold 12px "Times New Roman", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${Number(item.value.toFixed(1))}${unit}`, x + barW / 2, Math.max(padT - 6, y - 6));

      ctx.save();
      ctx.translate(x + barW / 2, padT + plotH + 14);
      ctx.rotate(-0.35);
      ctx.fillStyle = '#334155';
      ctx.font = '11px "Times New Roman", Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(clipLabel(item.label, 20), 0, 4);
      ctx.restore();
    });
    ctx.textAlign = 'left';
    return { title, dataUrl: canvas.toDataURL('image/png') };
  };

  if (chartId === 'formCountBar') {
    const items = analytics.forms
      .filter((f) => f.validInRange > 0)
      .slice(0, 10)
      .map((f) => ({ label: f.formTitle, value: f.validInRange }));
    return drawBarChart(
      'Biểu đồ 1: Số lượng phản hồi theo biểu mẫu',
      `Kỳ báo cáo: ${analytics.filter.dateRange.label} • Đơn vị: lượt phản hồi`,
      items,
      ''
    );
  }

  if (chartId === 'deptPie') {
    const title = 'Biểu đồ 2: Tỷ trọng phản hồi theo khoa/phòng';
    drawHeader(title, `Kỳ báo cáo: ${analytics.filter.dateRange.label} • Tổng: ${analytics.validResponseCount} phản hồi`);
    const items = analytics.departments.slice(0, 8);
    if (items.length === 0) return null;
    const total = items.reduce((s, d) => s + d.responseCount, 0) || 1;
    const cx = 240;
    const cy = 245;
    const r = 128;
    let start = -Math.PI / 2;
    items.forEach((d, idx) => {
      const slice = (d.responseCount / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, start, start + slice);
      ctx.closePath();
      ctx.fillStyle = palette[idx % palette.length];
      ctx.fill();
      start += slice;
    });
    ctx.beginPath();
    ctx.arc(cx, cy, 58, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.fillStyle = '#101B2D';
    ctx.font = 'bold 20px "Times New Roman", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(total), cx, cy + 6);
    ctx.textAlign = 'left';

    items.forEach((d, idx) => {
      const ly = 120 + idx * 34;
      ctx.fillStyle = palette[idx % palette.length];
      ctx.fillRect(435, ly - 11, 14, 14);
      ctx.fillStyle = '#172B3A';
      ctx.font = '13px "Times New Roman", Arial, sans-serif';
      ctx.fillText(
        `${clipLabel(d.department, 30)} — ${d.responseCount} (${d.sharePercent.toFixed(1)}%)`,
        458,
        ly + 1
      );
    });
    return { title, dataUrl: canvas.toDataURL('image/png') };
  }

  if (chartId === 'trendLine' || chartId === 'improvementLine') {
    const isScore = chartId === 'improvementLine';
    const title = isScore
      ? 'Biểu đồ: Theo dõi mức độ cải thiện điểm theo thời gian'
      : 'Biểu đồ 3: Xu hướng số lượng phản hồi theo thời gian';
    const points = analytics.trendSeries.filter((p) => (isScore ? p.avgScore100 !== null : true));
    if (points.length === 0) return null;
    drawHeader(title, `Kỳ báo cáo: ${analytics.filter.dateRange.label} • Đơn vị: ${isScore ? 'điểm quy đổi /100' : 'phản hồi'}`);

    const padL = 62;
    const padR = 30;
    const padT = 92;
    const padB = 72;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const vals = points.map((p) => (isScore ? p.avgScore100 || 0 : p.responseCount));
    const maxVal = isScore ? 100 : Math.max(...vals, 1);

    ctx.strokeStyle = '#E2E8F0';
    for (let g = 0; g <= 4; g++) {
      const y = padT + (plotH * g) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.fillStyle = '#64748B';
      ctx.font = '11px "Times New Roman", Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(((maxVal * (4 - g)) / 4).toFixed(0), padL - 8, y + 4);
    }

    ctx.strokeStyle = isScore ? '#2563EB' : '#0F766E';
    ctx.lineWidth = 3;
    ctx.beginPath();
    points.forEach((p, idx) => {
      const x = points.length === 1 ? padL + plotW / 2 : padL + (idx * plotW) / (points.length - 1);
      const v = isScore ? p.avgScore100 || 0 : p.responseCount;
      const y = padT + plotH - (v / maxVal) * plotH;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    points.forEach((p, idx) => {
      const x = points.length === 1 ? padL + plotW / 2 : padL + (idx * plotW) / (points.length - 1);
      const v = isScore ? p.avgScore100 || 0 : p.responseCount;
      const y = padT + plotH - (v / maxVal) * plotH;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#172B3A';
      ctx.font = 'bold 11px "Times New Roman", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(Number(v.toFixed(1)).toString(), x, y - 10);
      ctx.fillStyle = '#475569';
      ctx.font = '11px "Times New Roman", Arial, sans-serif';
      ctx.fillText(clipLabel(p.label, 12), x, padT + plotH + 22);
    });
    ctx.textAlign = 'left';
    return { title, dataUrl: canvas.toDataURL('image/png') };
  }

  if (chartId === 'criteriaAvgBar' || chartId === 'criteriaRadar') {
    const items = analytics.criteria
      .filter((c) => c.normalizedAvg100 !== null)
      .slice(0, 10)
      .map((c) => ({ label: c.criteriaTitle, value: c.normalizedAvg100 || 0 }));
    return drawBarChart(
      'Biểu đồ: Điểm trung bình theo nhóm tiêu chí (quy đổi /100)',
      `Kỳ báo cáo: ${analytics.filter.dateRange.label}`,
      items,
      '%',
      '#2563EB'
    );
  }

  if (chartId === 'deptCompareHorizBar') {
    const items = analytics.departments
      .filter((d) => d.avgScore100 !== null)
      .slice(0, 10)
      .map((d) => ({ label: d.department, value: d.avgScore100 || 0 }));
    return drawBarChart(
      'Biểu đồ: So sánh điểm trung bình giữa các khoa/phòng',
      `Kỳ báo cáo: ${analytics.filter.dateRange.label} • Thang quy đổi 0–100`,
      items,
      '%',
      '#0F766E'
    );
  }

  if (chartId === 'periodCompareGroupedBar') {
    const title = 'Biểu đồ: So sánh kết quả giữa kỳ trước và kỳ hiện tại';
    const metrics = analytics.periodComparisons.filter(
      (m) => m.previousValue !== null && m.currentValue !== null
    );
    if (metrics.length === 0) return null;
    drawHeader(title, `${analytics.previousRange.label} so với ${analytics.filter.dateRange.label}`);
    const padL = 62;
    const padR = 30;
    const padT = 95;
    const padB = 85;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const maxVal = Math.max(
      ...metrics.flatMap((m) => [m.previousValue || 0, m.currentValue || 0]),
      1
    );
    const slotW = plotW / metrics.length;
    const barW = Math.min(34, slotW * 0.32);

    metrics.forEach((m, idx) => {
      const baseX = padL + idx * slotW + slotW / 2;
      const hPrev = ((m.previousValue || 0) / maxVal) * plotH;
      const hCurr = ((m.currentValue || 0) / maxVal) * plotH;
      ctx.fillStyle = '#94A3B8';
      ctx.fillRect(baseX - barW - 3, padT + plotH - hPrev, barW, hPrev);
      ctx.fillStyle = '#0F766E';
      ctx.fillRect(baseX + 3, padT + plotH - hCurr, barW, hCurr);

      ctx.fillStyle = '#334155';
      ctx.font = '11px "Times New Roman", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(clipLabel(m.label, 18), baseX, padT + plotH + 22);
    });
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(width - 250, 28, 12, 12);
    ctx.fillStyle = '#334155';
    ctx.font = '12px "Times New Roman", Arial, sans-serif';
    ctx.fillText('Kỳ trước', width - 232, 39);
    ctx.fillStyle = '#0F766E';
    ctx.fillRect(width - 155, 28, 12, 12);
    ctx.fillStyle = '#334155';
    ctx.fillText('Kỳ hiện tại', width - 137, 39);
    return { title, dataUrl: canvas.toDataURL('image/png') };
  }

  if (chartId === 'scoreDistBar') {
    const items = analytics.scoreDistribution.map((b) => ({ label: b.range, value: b.count }));
    return drawBarChart(
      'Biểu đồ: Phân bố điểm đánh giá (quy đổi /100)',
      `Kỳ báo cáo: ${analytics.filter.dateRange.label}`,
      items,
      '',
      '#4F46E5'
    );
  }

  if (chartId === 'issuePareto') {
    const items = analytics.paretoIssues.slice(0, 8).map((p) => ({ label: p.label, value: p.count }));
    return drawBarChart(
      'Biểu đồ Pareto: Các vấn đề / nội dung không đạt xuất hiện nhiều nhất',
      `Kỳ báo cáo: ${analytics.filter.dateRange.label}`,
      items,
      '',
      '#D97706'
    );
  }

  return null;
}
