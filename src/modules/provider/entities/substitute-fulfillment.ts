/**
 * Allocate customer_paid across substitute lines by face-value weight.
 * Last line receives the remainder so the sum matches exactly (VND integer).
 */
export function allocateSubstituteLineTotals(
  customerPaid: number,
  lines: Array<{ faceValue: number; quantity: number }>,
): number[] {
  if (lines.length === 0) {
    throw new Error('substitute lines required');
  }
  if (!Number.isFinite(customerPaid) || customerPaid <= 0) {
    throw new Error('customerPaid must be a positive number');
  }

  const faces = lines.map((line) => {
    const face = line.faceValue * line.quantity;
    if (!Number.isFinite(face) || face <= 0 || line.quantity < 1) {
      throw new Error('each substitute line needs faceValue > 0 and quantity >= 1');
    }
    return face;
  });
  const totalFace = faces.reduce((sum, value) => sum + value, 0);

  const totals: number[] = [];
  let allocated = 0;
  for (let index = 0; index < lines.length; index += 1) {
    if (index === lines.length - 1) {
      totals.push(customerPaid - allocated);
      continue;
    }
    const share = Math.round((customerPaid * faces[index]) / totalFace);
    totals.push(share);
    allocated += share;
  }

  if (totals.some((value) => value < 0)) {
    throw new Error('substitute allocation produced a negative line total');
  }
  return totals;
}

export function sumFaceValue(
  lines: Array<{ faceValue: number; quantity: number }>,
): number {
  return lines.reduce((sum, line) => sum + line.faceValue * line.quantity, 0);
}
