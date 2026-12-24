/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const ALLOWED_APPS_SCRIPT_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

const BATCH_ADMIN_ACTIONS = new Set([
  'batch_init_sheets',
  'batch_start',
  'batch_pause',
  'batch_resume',
  'batch_stop',
  'batch_retry_failed',
  'batch_run_tick',
  'batch_ensure_trigger',
]);

function isValidAppsScriptUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_APPS_SCRIPT_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ status: 'error', error: 'Chỉ hỗ trợ phương thức POST.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const { url, action, payload } = body;

    if (!action || typeof action !== 'string' || !BATCH_ADMIN_ACTIONS.has(action)) {
      return res.status(403).json({
        status: 'error',
        error: `Thao tác batch không được phép: ${String(action || '')}`,
      });
    }

    if (!url || typeof url !== 'string' || !isValidAppsScriptUrl(url.trim())) {
      return res.status(400).json({
        status: 'error',
        error: 'Địa chỉ Apps Script Web App không hợp lệ. Chỉ chấp nhận https://script.google.com/...',
      });
    }

    const authHeader = String(req.headers?.authorization || '');
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearerToken) {
      return res.status(401).json({
        status: 'error',
        error: 'Thiếu mã xác thực quản trị viên. Vui lòng đăng nhập lại Google.',
      });
    }

    try {
      const verifyRes = await fetch(
        `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(bearerToken)}`
      );
      if (!verifyRes.ok) {
        return res.status(401).json({
          status: 'error',
          error: 'Phiên xác thực quản trị viên đã hết hạn hoặc không hợp lệ.',
        });
      }
    } catch {
      return res.status(401).json({
        status: 'error',
        error: 'Không thể xác minh phiên đăng nhập Google.',
      });
    }

    // Explicitly exclude any accidental token field from forwarded Apps Script payload
    const safePayload: Record<string, any> =
      payload && typeof payload === 'object' ? { ...payload } : {};
    delete safePayload.accessToken;
    delete safePayload.token;
    delete safePayload.authorization;

    const upstream = await fetch(url.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      redirect: 'follow',
      body: JSON.stringify({
        ...safePayload,
        action,
        serverTimestampIso: new Date().toISOString(),
      }),
    });

    const text = await upstream.text();
    const trimmed = text.trim();
    let finalHost = '';
    try {
      finalHost = upstream.url ? new URL(upstream.url).hostname : '';
    } catch {
      finalHost = '';
    }

    if (upstream.status === 404) {
      return res.status(502).json({
        status: 'error',
        error:
          'Không tìm thấy Web App tại URL này (HTTP 404). Hãy kiểm tra lại URL /exec trong mục Triển khai → Quản lý bản triển khai.',
      });
    }

    if (!trimmed) {
      return res.status(502).json({
        status: 'error',
        error:
          'Web App Apps Script trả về phản hồi rỗng. Hãy dán mã v4.0 và chọn Triển khai → Triển khai mới (New deployment).',
      });
    }

    try {
      return res.status(200).json(JSON.parse(trimmed));
    } catch {
      const redirectedToLogin =
        /accounts\.google\.com/i.test(finalHost) ||
        /accounts\.google\.com|ServiceLogin|Sign in - Google Accounts/i.test(trimmed);

      if (redirectedToLogin) {
        return res.status(502).json({
          status: 'error',
          error:
            "Google yêu cầu đăng nhập khi gọi Web App này. Hãy chỉnh 'Ai có quyền truy cập' thành 'Bất kỳ ai (Anyone)' và dùng URL /exec.",
        });
      }

      return res.status(502).json({
        status: 'error',
        error:
          'Phản hồi từ Apps Script không đúng định dạng JSON. Hãy kiểm tra quyền Web App (Anyone) và cập nhật mã v4.0.',
      });
    }
  } catch (error: any) {
    return res.status(500).json({
      status: 'error',
      error: error?.message || 'Lỗi kết nối máy chủ trung gian.',
    });
  }
}
