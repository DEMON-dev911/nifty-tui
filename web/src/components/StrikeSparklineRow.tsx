import { useId } from 'react';
import { Zap } from 'lucide-react';
import type {
  OptionStrikeRow,
  StrikeOiSpikeAlert,
  StrikeTickPoint,
} from '../types/optionChain';
import {
  formatIndianPrice,
  formatSignedIndian,
  formatSignedPrice,
  formatStrike,
} from '../utils/formatters';

interface MiniSparklineProps {
  label: string;
  values: number[];
  latestFormatted: string;
  deltaFormatted: string;
  minFormatted: string;
  maxFormatted: string;
  isPositiveTrend: boolean;
  showZeroLine?: boolean;
  accentTone: 'emerald' | 'rose' | 'slate';
}

function MiniSparkline({
  label,
  values,
  latestFormatted,
  deltaFormatted,
  minFormatted,
  maxFormatted,
  isPositiveTrend,
  showZeroLine = false,
  accentTone,
}: MiniSparklineProps) {
  const gradId = useId().replace(/:/g, '');
  const width = 220;
  const height = 40;
  const padX = 4;
  const padY = 5;

  const safeValues = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  let minVal = Math.min(...safeValues);
  let maxVal = Math.max(...safeValues);
  if (minVal === maxVal) {
    minVal -= 1;
    maxVal += 1;
  }

  const range = maxVal - minVal;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = safeValues.map((val, idx) => {
    const x = padX + (idx / Math.max(1, safeValues.length - 1)) * innerW;
    const y = padY + innerH - ((val - minVal) / range) * innerH;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const linePoints = coords.map((pt) => `${pt.x},${pt.y}`).join(' ');
  const areaPoints = `${coords[0].x},${height - padY} ${linePoints} ${coords[coords.length - 1].x},${height - padY}`;
  const lastPt = coords[coords.length - 1];

  const zeroY =
    showZeroLine && minVal < 0 && maxVal > 0
      ? Number((padY + innerH - ((0 - minVal) / range) * innerH).toFixed(1))
      : null;

  const strokeColor =
    accentTone === 'emerald'
      ? '#15803D'
      : accentTone === 'rose'
        ? '#DC2626'
        : '#181A1C';

  return (
    <div className="rounded-[14px] bg-white px-3.5 py-2.5 ring-1 ring-[#E6E9ED]">
      {/* Header Row: Metric Label + 10-tick Delta */}
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-sans text-[11px] font-semibold text-[#5F6670] whitespace-nowrap">
          {label}
        </span>
        <span
          className={`font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap ${
            isPositiveTrend ? 'text-emerald-700' : 'text-rose-700'
          }`}
        >
          {deltaFormatted}
        </span>
      </div>

      {/* Latest Value */}
      <div className="mt-0.5 font-mono text-[14px] font-bold text-[#141618] tabular-nums">
        {latestFormatted}
      </div>

      {/* Full-Width Responsive SVG Sparkline */}
      <div className="mt-1.5">
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${label} trend over last ${safeValues.length} ticks`}
          className="block overflow-visible"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.18" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {zeroY !== null && (
            <line
              x1={padX}
              x2={width - padX}
              y1={zeroY}
              y2={zeroY}
              stroke="#CBD2D9"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
          )}

          <polygon points={areaPoints} fill={`url(#${gradId})`} />
          <polyline
            fill="none"
            stroke={strokeColor}
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            points={linePoints}
          />
          <circle
            cx={lastPt.x}
            cy={lastPt.y}
            r="3"
            fill={strokeColor}
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />
        </svg>
      </div>

      {/* Clean Single-Line Low / High Range */}
      <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[10px] text-[#7A828C] tabular-nums">
        <span className="whitespace-nowrap">L {minFormatted}</span>
        <span className="whitespace-nowrap">H {maxFormatted}</span>
      </div>
    </div>
  );
}

interface StrikeSparklineRowProps {
  row: OptionStrikeRow;
  ticks: StrikeTickPoint[];
  alert?: StrikeOiSpikeAlert;
  colSpan: number;
  thresholdPct: number;
}

export function StrikeSparklineRow({
  row,
  ticks,
  alert,
  colSpan,
  thresholdPct,
}: StrikeSparklineRowProps) {
  const ceLtpSeries = ticks.map((t) => t.ceLtp);
  const peLtpSeries = ticks.map((t) => t.peLtp);
  const ceChgOiSeries = ticks.map((t) => t.ceChgOi);
  const peChgOiSeries = ticks.map((t) => t.peChgOi);

  const deltaOf = (arr: number[]) => (arr.length >= 2 ? arr[arr.length - 1] - arr[0] : 0);
  const minOf = (arr: number[]) => (arr.length > 0 ? Math.min(...arr) : 0);
  const maxOf = (arr: number[]) => (arr.length > 0 ? Math.max(...arr) : 0);

  const ceLtpDelta = deltaOf(ceLtpSeries);
  const peLtpDelta = deltaOf(peLtpSeries);
  const ceOiDelta = deltaOf(ceChgOiSeries);
  const peOiDelta = deltaOf(peChgOiSeries);

  return (
    <tr
      data-testid={`strike-detail-${row.strike}`}
      className="bg-[#F6F8FA] text-left font-sans"
    >
      <td colSpan={colSpan} className="px-4 py-3.5">
        <div className="space-y-2.5">
          {/* Header Meta Line */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-2 text-[#4B525B]">
              <span className="font-mono font-bold text-[#141618]">
                Strike {formatStrike(row.strike)}
              </span>
              <span aria-hidden="true">·</span>
              <span>Last {ticks.length} ticks trend (LTP &amp; Chg in OI)</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#5F6670]">
                CE IV {row.ce.iv.toFixed(2)}% / PE IV {row.pe.iv.toFixed(2)}%
              </span>
            </div>

            {alert && (
              <div
                data-testid={`strike-alert-banner-${row.strike}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-100/90 px-3 py-1 font-mono text-[11.5px] font-semibold text-amber-900"
              >
                <Zap className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  OI Spike ({'>'}
                  {thresholdPct}% / 30s):{' '}
                  {alert.side === 'both'
                    ? `CE ${alert.cePctChange > 0 ? '+' : ''}${alert.cePctChange}% · PE ${alert.pePctChange > 0 ? '+' : ''}${alert.pePctChange}%`
                    : `${alert.dominantSide.toUpperCase()} ${alert.dominantPct > 0 ? '+' : ''}${alert.dominantPct}%`}{' '}
                  in {alert.windowSec}s
                </span>
              </div>
            )}
          </div>

          {/* 4-Chart Sparkline Grid: Calls (left 2) | Puts (right 2) */}
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4">
            <MiniSparkline
              label="Call (CE) LTP"
              values={ceLtpSeries}
              latestFormatted={`₹${formatIndianPrice(row.ce.ltp)}`}
              deltaFormatted={formatSignedPrice(ceLtpDelta)}
              minFormatted={formatIndianPrice(minOf(ceLtpSeries))}
              maxFormatted={formatIndianPrice(maxOf(ceLtpSeries))}
              isPositiveTrend={ceLtpDelta >= 0}
              accentTone={ceLtpDelta >= 0 ? 'emerald' : 'rose'}
            />

            <MiniSparkline
              label="Call (CE) Chg OI"
              values={ceChgOiSeries}
              latestFormatted={formatSignedIndian(row.ce.chng_in_oi)}
              deltaFormatted={formatSignedIndian(ceOiDelta)}
              minFormatted={formatSignedIndian(minOf(ceChgOiSeries))}
              maxFormatted={formatSignedIndian(maxOf(ceChgOiSeries))}
              isPositiveTrend={ceOiDelta >= 0}
              showZeroLine
              accentTone={ceOiDelta >= 0 ? 'emerald' : 'rose'}
            />

            <MiniSparkline
              label="Put (PE) LTP"
              values={peLtpSeries}
              latestFormatted={`₹${formatIndianPrice(row.pe.ltp)}`}
              deltaFormatted={formatSignedPrice(peLtpDelta)}
              minFormatted={formatIndianPrice(minOf(peLtpSeries))}
              maxFormatted={formatIndianPrice(maxOf(peLtpSeries))}
              isPositiveTrend={peLtpDelta >= 0}
              accentTone={peLtpDelta >= 0 ? 'emerald' : 'rose'}
            />

            <MiniSparkline
              label="Put (PE) Chg OI"
              values={peChgOiSeries}
              latestFormatted={formatSignedIndian(row.pe.chng_in_oi)}
              deltaFormatted={formatSignedIndian(peOiDelta)}
              minFormatted={formatSignedIndian(minOf(peChgOiSeries))}
              maxFormatted={formatSignedIndian(maxOf(peChgOiSeries))}
              isPositiveTrend={peOiDelta >= 0}
              showZeroLine
              accentTone={peOiDelta >= 0 ? 'emerald' : 'rose'}
            />
          </div>
        </div>
      </td>
    </tr>
  );
}
