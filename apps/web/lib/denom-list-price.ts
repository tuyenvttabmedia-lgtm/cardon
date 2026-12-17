/**
 * Denomination grid: always present face as the list price.
 * Only surface a separate «Giá bán» when sell is below face (real discount).
 * Markup (sell > face) stays hidden on the card — shown as «Phí dịch vụ» in checkout.
 */
export function denomSellPriceLabelForList(
  faceValue: number,
  sellPrice: number,
  format: (amount: number) => string,
): string | null {
  const face = Number(faceValue);
  const sell = Number(sellPrice);
  if (!Number.isFinite(face) || !Number.isFinite(sell)) return null;
  if (sell < face - 0.5) return format(sell);
  return null;
}
