/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckSquare, Download, Square } from 'lucide-react';
import {
  ALL_CHART_META,
  HospitalAnalyticsResult,
  HospitalChartId,
} from '../../lib/hospitalAnalyticsTypes';
import {
  exportChartSvgToPngDataUrl,
  triggerDataUrlDownload,
} from '../../lib/chartExport';

const COLORS = [
  '#0F766E',
  '#14B8A6',
  '#2563EB',
  '#16A34A',
  '#D97706',
  '#0891B2',
  '#4F46E5',
  '#64748B',
];

function shortLabel(s: string, max = 20): string {
  const t = (s || '').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

interface HospitalChartsPanelProps {
  analytics: HospitalAnalyticsResult;
  includedCharts: HospitalChartId[];
  onToggleChart: (id: HospitalChartId) => void;
  onRegisterChartContainer?: (id: HospitalChartId, el: HTMLDivElement | null) => void;
}

export const HospitalChartsPanel: React.FC<HospitalChartsPanelProps> = ({
  analytics,
  includedCharts,
  onToggleChart,
  onRegisterChartContainer,
}) => {
  const chartRefs = useRef<Partial<Record<HospitalChartId, HTMLDivElement | null>>>({});
  const [downloadingId, setDownloadingId] = useState<HospitalChartId | null>(null);

  const setRef = (id: HospitalChartId) => (el: HTMLDivElement | null) => {
    chartRefs.current[id] = el;
    onRegisterChartContainer?.(id, el);
  };

  const handleDownloadPng = async (id: HospitalChartId, title: string) => {
    setDownloadingId(id);
    try {
      const dataUrl = await exportChartSvgToPngDataUrl(
        chartRefs.current[id] || null,
        title,
        `Kỳ báo cáo: ${analytics.filter.dateRange.label}`
      );
      if (dataUrl) {
        triggerDataUrlDownload(dataUrl, `bieu_do_${id}.png`);
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const formBarData = analytics.forms.slice(0, 10).map((f) => ({
    name: shortLabel(f.formTitle, 22),
    fullName: f.formTitle,
    count: f.validInRange,
  }));

  const deptPieData = analytics.departments.slice(0, 8).map((d, idx) => ({
    name: d.department,
    value: d.responseCount,
    color: COLORS[idx % COLORS.length],
  }));

  const trendData = analytics.trendSeries.map((p) => ({
    label: p.label,
    responses: p.responseCount,
    score: p.avgScore100,
    passRate: p.passRate,
  }));

  const criteriaScoreData = analytics.criteria
    .filter((c) => c.normalizedAvg100 !== null)
    .slice(0, 10)
    .map((c) => ({
      name: shortLabel(c.criteriaTitle, 20),
      fullName: c.criteriaTitle,
      score: c.normalizedAvg100 as number,
    }));

  const deptCompareData = analytics.departments
    .filter((d) => d.avgScore100 !== null)
    .slice(0, 10)
    .map((d) => ({
      name: shortLabel(d.department, 22),
      fullName: d.department,
      score: d.avgScore100 as number,
      responses: d.responseCount,
    }));

  const radarData = criteriaScoreData.slice(0, 8).map((c) => ({
    subject: shortLabel(c.fullName, 16),
    score: c.score,
    fullMark: 100,
  }));

  const periodCompareData = analytics.periodComparisons
    .filter((m) => m.previousValue !== null || m.currentValue !== null)
    .map((m) => ({
      name: shortLabel(m.label, 18),
      fullName: m.label,
      prev: m.previousValue ?? 0,
      curr: m.currentValue ?? 0,
    }));

  const renderCard = (
    id: HospitalChartId,
    unitLabel: string,
    hasData: boolean,
    emptyText: string,
    chartNode: React.ReactNode,
    colSpanClass = 'lg:col-span-6'
  ) => {
    const meta = ALL_CHART_META.find((m) => m.id === id)!;
    const isIncluded = includedCharts.includes(id);

    return (
      <div
        key={id}
        className={`${colSpanClass} bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col gap-3`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="min-w-0 flex-1">
            <h4 className="font-display font-bold text-sm text-[#172B3A] leading-snug">
              {meta.title}
            </h4>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              Đơn vị: {unitLabel} • {analytics.filter.dateRange.label}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleChart(id)}
              title={isIncluded ? 'Bỏ khỏi báo cáo xuất file' : 'Đưa vào báo cáo xuất file'}
              className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                isIncluded
                  ? 'bg-[#F0FDFA] border-[#99F6E4] text-[#0F766E]'
                  : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
            >
              {isIncluded ? (
                <CheckSquare className="h-3.5 w-3.5" />
              ) : (
                <Square className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">{isIncluded ? 'Đưa vào BC' : 'Bỏ qua'}</span>
            </button>
            <button
              type="button"
              disabled={!hasData || downloadingId === id}
              onClick={() => handleDownloadPng(id, meta.title)}
              title="Tải biểu đồ dưới dạng ảnh PNG"
              className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div ref={setRef(id)} className="w-full h-[260px] flex items-center justify-center">
          {hasData ? (
            <ResponsiveContainer width="100%" height="100%">
              {chartNode as React.ReactElement}
            </ResponsiveContainer>
          ) : (
            <p className="text-xs text-[#64748B] text-center px-6 leading-relaxed">{emptyText}</p>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="font-display font-bold text-sm text-[#172B3A] mb-3">
          Nhóm 1: Biểu đồ tổng quan hoạt động
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {renderCard(
            'formCountBar',
            'lượt phản hồi',
            formBarData.length > 0 && formBarData.some((d) => d.count > 0),
            'Chưa có phản hồi hợp lệ trong kỳ để vẽ biểu đồ theo biểu mẫu.',
            <BarChart data={formBarData} margin={{ top: 10, right: 12, left: 0, bottom: 28 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-20} textAnchor="end" height={56} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip
                formatter={(v) => [`${v} phản hồi`, 'Số lượng']}
                labelFormatter={(_, p) => p?.[0]?.payload?.fullName || ''}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="count" name="Số phản hồi" fill="#0F766E" radius={[6, 6, 0, 0]} />
            </BarChart>
          )}

          {renderCard(
            'deptPie',
            'lượt phản hồi / %',
            deptPieData.length > 0,
            'Chưa có dữ liệu khoa/phòng trong phản hồi.',
            <PieChart>
              <Pie
                data={deptPieData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="48%"
                innerRadius={48}
                outerRadius={82}
                paddingAngle={2}
              >
                {deptPieData.map((d, i) => (
                  <Cell key={i} fill={d.color} />
                ))}
              </Pie>
              <Tooltip formatter={(v, name) => [`${v} phản hồi`, name]} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          )}

          {renderCard(
            'trendLine',
            'lượt phản hồi',
            trendData.length > 0,
            'Chưa có đủ mốc thời gian phản hồi.',
            <LineChart data={trendData} margin={{ top: 10, right: 16, left: 0, bottom: 12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v) => [`${v} phản hồi`, 'Số lượng']} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line
                type="monotone"
                dataKey="responses"
                name="Phản hồi"
                stroke="#0F766E"
                strokeWidth={2.5}
                dot={{ r: 4 }}
              />
            </LineChart>,
            'lg:col-span-12'
          )}

          {renderCard(
            'criteriaAvgBar',
            'điểm quy đổi /100',
            criteriaScoreData.length > 0,
            'Các biểu mẫu đã chọn chưa có tiêu chí dạng thang điểm hoặc đạt/không đạt.',
            <BarChart data={criteriaScoreData} margin={{ top: 10, right: 12, left: 0, bottom: 30 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-22} textAnchor="end" height={60} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
              <Tooltip
                formatter={(v) => [`${v}/100`, 'Điểm TB']}
                labelFormatter={(_, p) => p?.[0]?.payload?.fullName || ''}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="score" name="Điểm TB (/100)" fill="#2563EB" radius={[6, 6, 0, 0]} />
            </BarChart>
          )}

          {renderCard(
            'deptCompareHorizBar',
            'điểm quy đổi /100',
            deptCompareData.length > 0,
            'Chưa có điểm số theo khoa/phòng để so sánh.',
            <BarChart data={deptCompareData} layout="vertical" margin={{ top: 6, right: 20, left: 24, bottom: 6 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11 }} />
              <Tooltip
                formatter={(v) => [`${v}/100`, 'Điểm TB']}
                labelFormatter={(_, p) => p?.[0]?.payload?.fullName || ''}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="score" name="Điểm TB (/100)" fill="#14B8A6" radius={[0, 6, 6, 0]} />
            </BarChart>
          )}
        </div>
      </div>

      <div>
        <h3 className="font-display font-bold text-sm text-[#172B3A] mb-3">
          Nhóm 2: Biểu đồ đánh giá chất lượng & So sánh kỳ
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {renderCard(
            'criteriaRadar',
            'điểm quy đổi /100',
            radarData.length >= 3,
            'Cần tối thiểu 3 tiêu chí có điểm số để hiển thị biểu đồ radar.',
            <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="70%">
              <PolarGrid stroke="#CBD5E1" />
              <PolarAngleAxis dataKey="subject" tick={{ fontSize: 10 }} />
              <PolarRadiusAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
              <Tooltip formatter={(v) => [`${v}/100`, 'Điểm TB']} />
              <Radar name="Điểm TB (/100)" dataKey="score" stroke="#0F766E" fill="#14B8A6" fillOpacity={0.35} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </RadarChart>
          )}

          {renderCard(
            'periodCompareGroupedBar',
            'giá trị thực tế',
            periodCompareData.length > 0,
            'Chưa có đủ dữ liệu để so sánh với kỳ trước.',
            <BarChart data={periodCompareData} margin={{ top: 10, right: 12, left: 0, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip labelFormatter={(_, p) => p?.[0]?.payload?.fullName || ''} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="prev" name="Kỳ trước" fill="#94A3B8" radius={[6, 6, 0, 0]} />
              <Bar dataKey="curr" name="Kỳ hiện tại" fill="#0F766E" radius={[6, 6, 0, 0]} />
            </BarChart>
          )}

          {renderCard(
            'improvementLine',
            'điểm quy đổi /100',
            trendData.filter((d) => d.score !== null).length >= 1,
            'Chưa có điểm số theo mốc thời gian để theo dõi cải thiện.',
            <LineChart data={trendData.filter((d) => d.score !== null)} margin={{ top: 10, right: 16, left: 0, bottom: 12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v) => [`${v}/100`, 'Điểm TB']} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line
                type="monotone"
                dataKey="score"
                name="Điểm TB (/100)"
                stroke="#2563EB"
                strokeWidth={2.5}
                dot={{ r: 4 }}
              />
            </LineChart>
          )}

          {renderCard(
            'scoreDistBar',
            'số phản hồi',
            analytics.hasUnifiedScoreData,
            'Chưa có dữ liệu điểm số chuẩn để hiển thị phân bố.',
            <BarChart data={analytics.scoreDistribution} margin={{ top: 10, right: 12, left: 0, bottom: 12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="range" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v) => [`${v} phản hồi`, 'Số lượng']} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="count" name="Số phản hồi" fill="#4F46E5" radius={[6, 6, 0, 0]} />
            </BarChart>
          )}

          {renderCard(
            'issuePareto',
            'lượt không đạt & % tích lũy',
            analytics.paretoIssues.length > 0,
            'Không ghi nhận tiêu chí nào có phản hồi "Không đạt" tường minh trong kỳ.',
            <ComposedChart data={analytics.paretoIssues} margin={{ top: 10, right: 18, left: 0, bottom: 32 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10 }}
                angle={-22}
                textAnchor="end"
                height={62}
                tickFormatter={(v) => shortLabel(v, 18)}
              />
              <YAxis yAxisId="left" allowDecimals={false} tick={{ fontSize: 11 }} />
              <YAxis yAxisId="right" orientation="right" domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar yAxisId="left" dataKey="count" name="Lượt không đạt" fill="#D97706" radius={[6, 6, 0, 0]} />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="cumulativePercent"
                name="Tích lũy (%)"
                stroke="#101B2D"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            </ComposedChart>,
            'lg:col-span-12'
          )}
        </div>
      </div>
    </div>
  );
};

export default HospitalChartsPanel;
