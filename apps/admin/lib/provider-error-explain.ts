export interface ProviderErrorExplain {
  tone: 'success' | 'warning' | 'danger' | 'neutral';
  title: string;
  meaning: string;
  nextStep: string;
  codes: Array<{ label: string; value: string }>;
}

const ESALE_BUY_RETCODE: Record<number, string> = {
  1: 'Mua thẻ thành công.',
  [-1]: 'eSale báo giao dịch thất bại chung, chưa nêu nguyên nhân chi tiết.',
  [-1000]: 'Request gửi sang eSale không hợp lệ.',
  [-1001]: 'Client eSale không hợp lệ. Kiểm tra cấu hình kết nối.',
  [-1002]: 'Tham số mua thẻ không hợp lệ, thường do mã sản phẩm hoặc số lượng.',
  [-1003]: 'Mã đại lý eSale không hợp lệ.',
  [-1004]: 'Xác thực eSale thất bại.',
  [-1005]: 'Chữ ký request eSale không khớp.',
  [-2000]: 'Mã giao dịch đã tồn tại trên eSale. Không mua lại; cần tra cứu giao dịch cũ.',
  [-2001]: 'eSale không tìm thấy mã giao dịch khi tra cứu.',
  [-3000]: 'Số dư đại lý eSale không đủ để mua thẻ.',
  [-3001]: 'Số tiền giao dịch vượt hạn mức eSale.',
  [-3002]: 'Tài khoản eSale không hợp lệ.',
  [-3004]: 'eSale hết hàng: kho không đủ thẻ cho số lượng yêu cầu.',
  [-4000]: 'Dịch vụ eSale đang bảo trì.',
};

const ESALE_TOPUP_RETCODE: Record<number, string> = {
  1: 'eSale đã nhận lệnh nạp.',
  [-1]: 'eSale báo nạp thất bại chung, chưa nêu nguyên nhân chi tiết.',
  [-1000]: 'Request nạp gửi sang eSale không hợp lệ.',
  [-1001]: 'Client eSale không hợp lệ. Kiểm tra cấu hình kết nối.',
  [-1002]: 'Tham số nạp không hợp lệ, thường do mã sản phẩm hoặc số tiền.',
  [-1003]: 'Mã đại lý eSale không hợp lệ.',
  [-1004]: 'Xác thực eSale thất bại.',
  [-1005]: 'Chữ ký request eSale không khớp.',
  [-2000]: 'Mã giao dịch đã tồn tại trên eSale. Không nạp lại; cần tra cứu giao dịch cũ.',
  [-2001]: 'eSale không tìm thấy mã giao dịch khi tra cứu.',
  [-3000]: 'Số dư đại lý eSale không đủ để nạp.',
  [-3002]: 'Tài khoản eSale không hợp lệ.',
  [-3003]: 'Số điện thoại nạp không hợp lệ.',
  [-3005]: 'Mệnh giá nạp không hợp lệ.',
  [-4000]: 'Dịch vụ eSale đang bảo trì.',
};

const ESALE_CHECK_RETCODE: Record<number, string> = {
  ...ESALE_BUY_RETCODE,
  ...ESALE_TOPUP_RETCODE,
  1: 'eSale xác nhận giao dịch thành công.',
};

const ESALE_TOPUP_PROVIDER_CODE: Record<number, string> = {
  0: 'Nhà mạng đang xử lý.',
  1: 'Nhà mạng báo nạp thành công.',
  2: 'Thuê bao chưa kích hoạt.',
  3: 'Thuê bao không tồn tại.',
  4: 'Thuê bao bị khóa.',
  5: 'Số trả sau, không nạp theo cách này.',
  6: 'Nhà mạng báo giao dịch thất bại.',
};

const CARDON_ERROR: Record<string, { title: string; nextStep: string }> = {
  OUT_OF_STOCK: {
    title: 'Hết hàng phía nhà cung cấp',
    nextStep:
      'Đơn đã thanh toán nhưng chưa giao thẻ. Hệ thống không tự hoàn tiền. Chờ NCC có hàng rồi bấm Giao lại, hoặc xử lý đổi thẻ/hoàn tiền với khách.',
  },
  LOW_BALANCE: {
    title: 'Số dư nhà cung cấp không đủ',
    nextStep:
      'Nạp thêm số dư đại lý NCC rồi bấm Giao lại. Không hoàn tiền tự động khi NCC báo thiếu số dư.',
  },
  TIMEOUT: {
    title: 'Chưa rõ kết quả từ nhà cung cấp',
    nextStep:
      'Không mua lại ngay. Dùng tra cứu giao dịch NCC để biết đã mua được hay chưa, tránh giao trùng.',
  },
  INVALID_SKU: {
    title: 'Mã sản phẩm không hợp lệ',
    nextStep: 'Kiểm tra mapping SKU với mã sản phẩm NCC rồi mới giao lại.',
  },
  INVALID_PRODUCT: {
    title: 'Sản phẩm không hợp lệ phía nhà cung cấp',
    nextStep: 'Kiểm tra mapping sản phẩm NCC rồi mới giao lại.',
  },
  MAINTENANCE: {
    title: 'Nhà cung cấp đang bảo trì',
    nextStep: 'Chờ NCC hoạt động lại rồi giao lại. Không hoàn tiền tự động.',
  },
  UNKNOWN: {
    title: 'Nhà cung cấp trả lỗi chưa phân loại',
    nextStep: 'Đọc thông báo NCC bên dưới. Nếu chưa rõ kết quả thì tra cứu giao dịch, không mua lại ngay.',
  },
};

const RETMSG_VI: Array<{ match: RegExp; text: string }> = [
  { match: /out\s*of\s*stock/i, text: 'Hết hàng phía nhà cung cấp.' },
  { match: /balance\s*(is\s*)?not\s*enough|not\s*enough\s*balance/i, text: 'Số dư đại lý không đủ.' },
  { match: /maintenance|under\s*maintenance/i, text: 'Dịch vụ đang bảo trì.' },
  { match: /phone\s*number\s*is\s*invalid/i, text: 'Số điện thoại không hợp lệ.' },
  { match: /amount\s*of\s*transaction\s*is\s*invalid/i, text: 'Mệnh giá giao dịch không hợp lệ.' },
  { match: /invalid\s*request|request\s*(params\s*)?(is\s*)?invalid/i, text: 'Request gửi sang nhà cung cấp không hợp lệ.' },
  { match: /params?\s*(is\s*)?invalid/i, text: 'Tham số gửi sang nhà cung cấp không hợp lệ.' },
  { match: /authentication\s*fail/i, text: 'Xác thực nhà cung cấp thất bại.' },
  { match: /signature/i, text: 'Chữ ký request không khớp.' },
  { match: /transaction\s*id\s*(is\s*)?existed/i, text: 'Mã giao dịch đã tồn tại trên nhà cung cấp.' },
  { match: /transaction\s*id\s*(is\s*)?not\s*existed/i, text: 'Nhà cung cấp không tìm thấy mã giao dịch.' },
  { match: /successful|^ok$/i, text: 'Thành công.' },
  { match: /processing/i, text: 'Nhà cung cấp đang xử lý, chưa có kết quả cuối.' },
];

const RETCODE_TITLE: Record<number, string> = {
  [-1]: 'eSale báo giao dịch thất bại',
  [-1000]: 'Request gửi sang eSale không hợp lệ',
  [-1001]: 'Client eSale không hợp lệ',
  [-1002]: 'Tham số gửi sang eSale không hợp lệ',
  [-1003]: 'Mã đại lý eSale không hợp lệ',
  [-1004]: 'Xác thực eSale thất bại',
  [-1005]: 'Chữ ký eSale không khớp',
  [-2000]: 'Mã giao dịch đã tồn tại trên eSale',
  [-2001]: 'eSale không tìm thấy mã giao dịch',
  [-3001]: 'Giao dịch vượt hạn mức eSale',
  [-3002]: 'Tài khoản eSale không hợp lệ',
  [-3003]: 'Số điện thoại nạp không hợp lệ',
  [-3005]: 'Mệnh giá nạp không hợp lệ',
};

const RETCODE_NEXT: Record<number, string> = {
  [-1000]: 'Đối chiếu request với mapping sản phẩm và số lượng. Sửa cấu hình rồi mới giao lại.',
  [-1001]: 'Kiểm tra client/agency eSale trong cấu hình NCC rồi mới giao lại.',
  [-1002]: 'Kiểm tra mapping SKU, mã sản phẩm NCC và số lượng rồi mới giao lại.',
  [-1003]: 'Kiểm tra mã đại lý eSale trong cấu hình NCC. Không mua lại khi chưa sửa.',
  [-1004]: 'Kiểm tra tài khoản/xác thực eSale. Không mua lại khi chưa sửa.',
  [-1005]: 'Kiểm tra secret/chữ ký eSale. Không mua lại khi chưa sửa.',
  [-2000]: 'Không mua lại. Tra cứu giao dịch cũ trên eSale để xem thẻ đã xuất hay chưa.',
  [-2001]: 'Mã giao dịch chưa có trên eSale. Chỉ giao lại khi chắc lần trước chưa tạo giao dịch.',
  [-3003]: 'Đối chiếu số điện thoại khách rồi xử lý với khách. Không nạp lại cùng số sai.',
  [-3005]: 'Đối chiếu mệnh giá nạp với mapping sản phẩm rồi mới giao lại.',
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function readText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text ? text : null;
}

function payloadFields(payload: unknown) {
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  return {
    retCode: readNumber(root?.retCode ?? root?.RetCode),
    retMsg: readText(root?.retMsg ?? root?.RetMsg ?? root?.message),
    providerCode: readNumber(data?.providerCode ?? root?.providerCode),
    providerMessage: readText(data?.providerMessage ?? root?.providerMessage),
  };
}

function detectKind(action: string, payload: unknown): 'TOPUP' | 'BUY_CARD' | 'CHECK' {
  if (action === 'TOPUP') return 'TOPUP';
  if (action === 'BUY_CARD') return 'BUY_CARD';
  const { providerCode } = payloadFields(payload);
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  if (providerCode !== null || data?.providerMessage || root?.providerMessage) return 'TOPUP';
  if (action === 'CHECK') return 'CHECK';
  return 'BUY_CARD';
}

function retCodeTable(kind: 'TOPUP' | 'BUY_CARD' | 'CHECK') {
  if (kind === 'TOPUP') return ESALE_TOPUP_RETCODE;
  if (kind === 'CHECK') return ESALE_CHECK_RETCODE;
  return ESALE_BUY_RETCODE;
}

function retCodeMeaning(kind: 'TOPUP' | 'BUY_CARD' | 'CHECK', retCode: number | null): string | null {
  if (retCode === null) return null;
  const table = retCodeTable(kind);
  if (table[retCode]) return table[retCode];
  if (retCode !== 1) {
    return 'Mã này không nằm trong danh sách lỗi dứt điểm của eSale. Hệ thống coi là đang xử lý và cần tra cứu giao dịch.';
  }
  return null;
}

function translateRetMsg(retMsg: string | null): string | null {
  if (!retMsg) return null;
  for (const item of RETMSG_VI) {
    if (item.match.test(retMsg)) return item.text;
  }
  return null;
}

function inferErrorCode(
  kind: 'TOPUP' | 'BUY_CARD' | 'CHECK',
  retCode: number | null,
  errorCode: string | null,
): string | null {
  if (errorCode) return errorCode;
  if (retCode === null) return null;
  if (retCode === -3000) return 'LOW_BALANCE';
  if (kind !== 'TOPUP' && retCode === -3004) return 'OUT_OF_STOCK';
  if (retCode === -4000) return 'MAINTENANCE';
  if (retCode === -1002) return 'INVALID_SKU';
  if (retCode !== 1 && retCodeTable(kind)[retCode]) return 'UNKNOWN';
  return null;
}

export function explainProviderAttempt(tx: {
  status?: unknown;
  action?: unknown;
  errorCode?: unknown;
  errorMessage?: unknown;
  responsePayload?: unknown;
}): ProviderErrorExplain {
  const status = String(tx.status ?? '');
  const action = String(tx.action ?? '');
  const storedErrorCode = readText(tx.errorCode);
  const errorMessage = readText(tx.errorMessage);
  const { retCode, retMsg, providerCode, providerMessage } = payloadFields(tx.responsePayload);
  const kind = detectKind(action, tx.responsePayload);
  const errorCode = inferErrorCode(kind, retCode, storedErrorCode);
  const codes: Array<{ label: string; value: string }> = [];

  if (storedErrorCode || errorCode) {
    codes.push({ label: 'Mã nội bộ', value: storedErrorCode ?? errorCode! });
  }
  if (retCode !== null) codes.push({ label: 'Mã NCC (retCode)', value: String(retCode) });
  if (retMsg) {
    const translated = translateRetMsg(retMsg);
    codes.push({
      label: 'Thông báo NCC',
      value: translated && translated !== retMsg ? `${translated} (${retMsg})` : retMsg,
    });
  } else if (errorMessage) {
    const translated = translateRetMsg(errorMessage);
    codes.push({
      label: 'Thông báo NCC',
      value: translated && translated !== errorMessage ? `${translated} (${errorMessage})` : errorMessage,
    });
  }
  if (providerCode !== null) {
    codes.push({ label: 'Mã nhà mạng', value: String(providerCode) });
  }
  if (providerMessage) {
    codes.push({ label: 'Thông báo nhà mạng', value: providerMessage });
  }

  if (status === 'SUCCESS') {
    return {
      tone: 'success',
      title: 'Nhà cung cấp xử lý thành công',
      meaning: retCodeMeaning(kind, retCode) ?? 'Giao dịch NCC đã hoàn tất.',
      nextStep: 'Không cần giao lại.',
      codes,
    };
  }

  const known = errorCode ? CARDON_ERROR[errorCode] : undefined;
  const meaningParts = [
    retCodeMeaning(kind, retCode),
    providerCode !== null ? ESALE_TOPUP_PROVIDER_CODE[providerCode] : null,
    providerMessage,
    !retCodeMeaning(kind, retCode) ? translateRetMsg(retMsg ?? errorMessage) ?? retMsg ?? errorMessage : null,
  ].filter((part): part is string => Boolean(part));

  if (
    status === 'PENDING' ||
    status === 'PROCESSING' ||
    status === 'TIMEOUT' ||
    errorCode === 'TIMEOUT'
  ) {
    return {
      tone: 'warning',
      title: known?.title ?? 'Nhà cung cấp chưa trả kết quả cuối',
      meaning:
        meaningParts.join(' ') ||
        'Giao dịch còn treo hoặc hết thời gian chờ. Kết quả mua/nạp chưa chắc chắn.',
      nextStep: CARDON_ERROR.TIMEOUT.nextStep,
      codes,
    };
  }

  if (status === 'FAILED' || errorCode) {
    const specificTitle = retCode !== null ? RETCODE_TITLE[retCode] : undefined;
    const useSpecific = Boolean(specificTitle) && (!known || errorCode === 'UNKNOWN');
    return {
      tone: 'danger',
      title: useSpecific ? specificTitle! : (known?.title ?? 'Nhà cung cấp trả lỗi'),
      meaning: meaningParts.join(' ') || 'NCC từ chối giao dịch nhưng không kèm mô tả chi tiết.',
      nextStep:
        (useSpecific && retCode !== null ? RETCODE_NEXT[retCode] : undefined) ??
        known?.nextStep ??
        'Đọc thông báo NCC bên dưới trước khi giao lại. Nếu chưa chắc lần trước đã fail dứt điểm thì tra cứu giao dịch.',
      codes,
    };
  }

  return {
    tone: 'neutral',
    title: status ? `Trạng thái NCC: ${status}` : 'Chưa có kết quả NCC',
    meaning: meaningParts.join(' ') || 'Chưa có thông báo lỗi chi tiết.',
    nextStep: 'Theo dõi lần gọi tiếp theo hoặc tra cứu giao dịch nếu đơn còn treo.',
    codes,
  };
}
