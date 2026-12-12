# Substitute fulfill (admin recovery)

## Hành vi

`POST /admin/orders/:id/recovery` với `action: "substitute_fulfill"`:

1. Chỉ `PAID` + `WAITING_ADMIN_RETRY` | `NEED_MANUAL_REVIEW` | `FAILED`
2. Không có `card_records`; không có txn `TIMEOUT`/`PENDING`
3. Xóa line CARD cũ → tạo line mới theo `lines[{ sku, quantity }]`
4. Giữ `customer_paid` / `sell_amount` / `payment_fee`; cập nhật `face_value`, `provider_cost`, `profit`
5. Mua NCC qua `ProviderService.retryFulfillment` (multi CARD item)
6. `COMPLETED` + email giao thẻ khi đủ thẻ mọi line

## Plan A (ORD-20261212-7707AC)

```json
{
  "action": "substitute_fulfill",
  "note": "Khách đồng ý giao thay Funcard 114x50k + 1x20k (Zalo)",
  "lines": [
    { "sku": "FUNCARD_50K", "quantity": 114 },
    { "sku": "FUNCARD_20K", "quantity": 1 }
  ]
}
```

Admin UI: nút **Giao thay A** trên đơn chờ retry (CARD).

## Rollback

- Nếu mua NCC fail giữa chừng: đơn có thể còn thẻ một phần → `NEED_MANUAL_REVIEW` (không re-buy line đã có thẻ).
- Không tự hoàn tiền.
