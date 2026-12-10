export function formatIndian(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '0';
  const isNeg = val < 0;
  const abs = Math.abs(Math.round(val)).toString();

  if (abs.length <= 3) {
    return isNeg ? `-${abs}` : abs;
  }

  const lastThree = abs.substring(abs.length - 3);
  const otherNumbers = abs.substring(0, abs.length - 3);
  const formattedOther = otherNumbers.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  const res = `${formattedOther},${lastThree}`;
  return isNeg ? `-${res}` : res;
}

export function formatSignedIndian(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '0';
  const prefix = val > 0 ? '+' : '';
  return `${prefix}${formatIndian(val)}`;
}

export function formatPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '0.00';
  return val.toFixed(2);
}

export function formatSignedPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '0.00';
  const prefix = val > 0 ? '+' : '';
  return `${prefix}${val.toFixed(2)}`;
}
