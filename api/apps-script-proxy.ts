/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const ALLOWED_APPS_SCRIPT_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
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
    const { url, payload } = body;

    if (!url || typeof url !== 'string' || !isValidAppsScriptUrl(url.trim())) {
      return res.status(400).json({
        status: 'error',
        error: 'Địa chỉ URL Apps Script không hợp lệ. Chỉ chấp nhận https://script.google.com/...',
      });
    }

    const upstream = await fetch(url.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      redirect: 'follow',
      body: JSON.stringify(payload || {}),
    });

    const responseText = await upstream.text();
    const trimmed = responseText.trim();
    let finalHost = '';
    try {
      finalHost = upstream.url ? new URL(upstream.url).hostname : '';
    } catch {
      finalHost = '';
    }

    if (upstream.status === 404) {
      return res.status(200).json({
        status: 'not_found',
        httpStatus: 404,
        error:
          'Không tìm thấy Web App tại URL này (HTTP 404). Hãy kiểm tra lại URL từ mục Triển khai → Quản lý bản triển khai.',
      });
    }

    if (!trimmed) {
      return res.status(200).json({
        status: 'empty_response',
        httpStatus: upstream.status,
        finalHost,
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
        return res.status(200).json({
          status: 'auth_required',
          httpStatus: upstream.status,
          finalHost,
          error:
            "Google yêu cầu đăng nhập khi gọi Web App này. Hãy chỉnh 'Ai có quyền truy cập (Who has access)' thành 'Bất kỳ ai (Anyone)' và dùng URL /exec.",
        });
      }

      return res.status(200).json({
        status: 'html_error',
        httpStatus: upstream.status,
        finalHost,
        error: `Apps Script trả về trang HTML thay vì JSON (HTTP ${upstream.status}). Hãy kiểm tra URL /exec và quyền truy cập Anyone.`,
      });
    }
  } catch (error: any) {
    return res.status(200).json({
      status: 'network_error',
      error: error?.message || 'Không thể kết nối tới Web App Apps Script.',
    });
  }
}
