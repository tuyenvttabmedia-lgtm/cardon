# Substitute fulfill (admin recovery)

## Hành vi

`POST /admin/orders/:id/recovery` với `action: "substitute_fulfill"`:

1. Chỉ `PAID` + `WAITING_ADMIN_RETRY` | `NEED_MANUAL_REVIEW` | `FAILED`
2. Không có `card_records`; không có txn `TIMEOUT`/`PENDING`
3. Xóa line CARD cũ → tạo line mới theo `lines[{ sku, quantity }]`
4. Giữ `customer_paid` / `sell_amount` / `payment_fee`; cập nhật `face_value`, `provider_cost`, `profit`
5. Mua NCC qua `ProviderService.retryFulfillment` (multi CARD item)
6. `COMPLETED` + email giao thẻ khi đủ thẻ mọi line

## Plan A — Funcard quota 100 thẻ/ngày (ORD-20261212-7707AC)

eSale Funcard limit **100 cards/day**. Tách 2 lần gọi:

```json
{
  "action": "substitute_fulfill",
  "note": "Khách đồng ý — tách ≤100/ngày",
  "lines": [
    { "sku": "FUNCARD_50K", "quantity": 100 },
    { "sku": "FUNCARD_50K", "quantity": 14 },
    { "sku": "FUNCARD_20K", "quantity": 1 }
  ]
}
```

1. Lần 1: mua **100×50k** thành công → line 14+20k gặp `-3001 Over Quota` → đơn vẫn `WAITING_ADMIN_RETRY` nhưng đã có 100 thẻ.
2. Sau 0h (quota reset): bấm **Giao lại** → mua nốt 14×50k + 1×20k → `COMPLETED` + email.

Admin UI: nút **Giao thay A (≤100)**.

## Rollback

- Nếu mua NCC fail giữa chừng: đơn có thể còn thẻ một phần → `NEED_MANUAL_REVIEW` (không re-buy line đã có thẻ).
- Không tự hoàn tiền.
