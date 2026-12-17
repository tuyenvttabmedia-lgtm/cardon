/**
 * Denomination grid keeps the classic two-line card (mệnh giá + «Giá bán»).
 * List «Giá bán» as face when sell >= face (markup/par) so customers see 100.000 not 100.500.
 * Real discount (sell < face) still shows the lower sell price.
 * Markup gap is explained as «Phí dịch vụ» in checkout breakdown only.
 */
export function denomSellPriceLabelForList(
  faceValue: number,
  sellPrice: number,
  format: (amount: number) => string,
): string {
  const face = Number(faceValue);
  const sell = Number(sellPrice);
  if (!Number.isFinite(face) || !Number.isFinite(sell)) return format(0);
  if (sell < face - 0.5) return format(sell);
  return format(face);
}
