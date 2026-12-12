/**
 * One-shot: substitute_fulfill via Nest AppModule (api container).
 *
 * Usage (inside cardon-prod-api, cwd /app):
 *   node scripts/ops/run-substitute-fulfill.mjs <orderCode> <noteBase64JsonLines>
 *
 * Or env:
 *   ORDER_CODE=ORD-... NOTE='...' LINES_JSON='[{"sku":"FUNCARD_50K","quantity":100},...]'
 */
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../dist/app.module.js';

async function main() {
  const orderCode = process.env.ORDER_CODE || process.argv[2];
  const note =
    process.env.NOTE ||
    'Ops substitute fulfill — Funcard split ≤100/day';
  const lines = JSON.parse(
    process.env.LINES_JSON ||
      process.argv[3] ||
      JSON.stringify([
        { sku: 'FUNCARD_50K', quantity: 100 },
        { sku: 'FUNCARD_50K', quantity: 14 },
        { sku: 'FUNCARD_20K', quantity: 1 },
      ]),
  );

  if (!orderCode) {
    console.error('ORDER_CODE required');
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  try {
    const { PrismaClient } = await import('@prisma/client');
    const prisma = new PrismaClient();
    const order = await prisma.order.findFirst({
      where: { orderCode, deletedAt: null },
      select: { id: true, orderCode: true, fulfillmentStatus: true },
    });
    await prisma.$disconnect();
    if (!order) {
      throw new Error(`Order not found: ${orderCode}`);
    }

    const { SubstituteFulfillmentService } = await import(
      '../../dist/modules/provider/services/substitute-fulfillment.service.js'
    );
    const svc = app.get(SubstituteFulfillmentService);
    console.log(
      JSON.stringify({
        phase: 'start',
        orderId: order.id,
        orderCode: order.orderCode,
        fulfillmentStatus: order.fulfillmentStatus,
        lines,
      }),
    );

    const result = await svc.substituteAndFulfill({
      orderId: order.id,
      lines,
      note,
      adminId: undefined,
    });

    console.log(JSON.stringify({ phase: 'done', result }, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
