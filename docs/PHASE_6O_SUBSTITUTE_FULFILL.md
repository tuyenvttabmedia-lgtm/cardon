# Substitute fulfill (admin recovery)

## Hành vi

`POST /admin/orders/:id/recovery` với `action: "substitute_fulfill"`:

1. Chỉ `PAID` + `WAITING_ADMIN_RETRY` | `NEED_MANUAL_REVIEW` | `FAILED`
2. Không có `card_records`; không có txn `TIMEOUT`/`PENDING`
3. Xóa line CARD cũ → tạo line mới theo `lines[{ sku, quantity }]`
4. Giữ `customer_paid` / `sell_amount` / `payment_fee`; cập nhật `face_value`, `provider_cost`, `profit`
5. Mua NCC qua `ProviderService.retryFulfillment` (multi CARD item)
6. `COMPLETED` + email giao thẻ khi đủ thẻ mọi line

## Plan A — chỉ ORD-20261212-7707AC (Funcard ≤100 thẻ/ngày)

Tách **đôi số thẻ + mệnh giá** (mỗi lần ≤100 thẻ):

| Lần | Line | Thẻ | Mệnh giá |
|-----|------|-----|----------|
| 1 | 57×50k | 57 | 2.850.000 |
| 2 | 57×50k + 1×20k | 58 | 2.870.000 |
| **Tổng** | | **115** | **5.720.000** |

Admin UI (chỉ đơn này):

- **Giao lần 1** → `fulfill_half_batch_1` (rewrite 57/57/1 nếu chưa có thẻ, mua **đúng 1 line đầu**, dừng)
- **Giao lần 2** → `fulfill_half_batch_2` (mua nốt phần còn lại) — bấm **sau 0h** khi quota ngày reset

Không dùng **Giao lại** thường cho case này (sẽ cố mua hết line còn lại trong một lần).

## Rollback

- Nếu mua NCC fail giữa chừng: đơn có thể còn thẻ một phần → `NEED_MANUAL_REVIEW` (không re-buy line đã có thẻ).
- Không tự hoàn tiền.
