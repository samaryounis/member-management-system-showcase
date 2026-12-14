const percent = new Intl.NumberFormat("ar-EG", { style: "percent", maximumFractionDigits: 1 });

/** Share in Arabic digits. Never rounds an incomplete share up to 100% or a small one down to 0%. */
export function formatPercent(part: number, total: number): string {
  if (!total) return "—";
  let r = Math.round((part / total) * 1000) / 1000;
  if (r === 1 && part < total) r = 0.999;
  if (r === 0 && part > 0) r = 0.001;
  return percent.format(r);
}
