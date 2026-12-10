/**
 * Formats integers using Indian numbering system grouping (e.g., 1,00,80,589 or -1,24,735).
 */
export function formatIndianNumber(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = Math.round(value);
  if (rounded === 0) return '0';

  const isNeg = rounded < 0;
  const digits = Math.abs(rounded).toString();

  if (digits.length <= 3) {
    return isNeg ? `-${digits}` : digits;
  }

  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');

  return `${isNeg ? '-' : ''}${groupedRest},${lastThree}`;
}

/**
 * Formats signed integer with explicit '+' or '-' prefix in Indian comma grouping.
 */
export function formatSignedIndian(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = Math.round(value);
  if (rounded === 0) return '0';
  if (rounded > 0) return `+${formatIndianNumber(rounded)}`;
  return formatIndianNumber(rounded);
}

/**
 * Formats a compact Indian lakh/crore figure for high-level charts/summaries.
 */
export function formatIndianCompact(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_00_00_000) {
    return `${sign}${(abs / 1_00_00_000).toFixed(2)} Cr`;
  }
  if (abs >= 1_00_000) {
    return `${sign}${(abs / 1_00_000).toFixed(2)} L`;
  }
  return formatIndianNumber(value);
}

/**
 * Formats spot or option price with Indian comma grouping and 2 decimal places.
 */
export function formatIndianPrice(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  const isNeg = value < 0;
  const abs = Math.abs(value);
  const fixed = abs.toFixed(decimals);
  const [intPart, decPart] = fixed.split('.');
  const formattedInt = formatIndianNumber(Number(intPart));
  return `${isNeg ? '-' : ''}${formattedInt}${decPart !== undefined ? `.${decPart}` : ''}`;
}

export function formatSignedPrice(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) < 0.005) return `0.${'0'.repeat(decimals)}`;
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${formatIndianPrice(value, decimals)}`;
}

export function formatStrike(strike: number): string {
  if (!Number.isFinite(strike)) return '—';
  return formatIndianNumber(strike);
}

export function formatUpdatedTime(isoString: string): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
