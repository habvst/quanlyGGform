/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Generates the unified Google Apps Script v4.0 code containing:
 *  - Original MEDFORM OS Form Manager automation (100% preserved)
 *  - Complete Online Exam Mode v3.0 automation engine (100% preserved)
 *  - Batch Form Automation v4.0 engine (7 BATCH_* tabs, FormApp.createResponse,
 *    LockService, SubmissionKey deduplication, Quiz score read-back, and
 *    chunked time-driven trigger execution respecting Google's 6-min limit).
 */
export function buildUnifiedAppsScriptCode(folderId: string, folderName: string): string {
  const safeFolderId = (folderId || '').replace(/"/g, '\\"');
  const safeFolderName = (folderName || 'MEDFORM OS').replace(/"/g, '\\"');

  return `/**
 * ============================================================================
 * MEDFORM OS v4.0 - BIỂU MẪU, THI TRỰC TUYẾN 24/7 & TỰ ĐỘNG ĐIỀN NHIỀU FORM
 * Thư mục liên kết: "${safeFolderName}"
 * ID thư mục: "${safeFolderId}"
 * Múi giờ chuẩn: Asia/Ho_Chi_Minh (UTC+7)
 * ============================================================================
 */

const FOLDER_ID = "${safeFolderId}";
const CONFIG_FILE_NAME = ".gform_manager_settings.json";
const EXAM_REGISTRY_PROP_KEY = "MEDFORM_EXAM_REGISTRY_SHEET_ID";
const SENT_EMAIL_LOG_PREFIX = "EXAM_MAIL_SENT_";
const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";

const EXAM_TABS = {
  CONFIG: "EXAM_CONFIG",
  PARTICIPANTS: "EXAM_PARTICIPANTS",
  RESULTS: "EXAM_RESULTS",
  RANKING: "EXAM_RANKING",
  LOGS: "EXAM_LOGS",
  REPORTS: "EXAM_REPORTS"
};

const EXAM_HEADERS = {
  EXAM_CONFIG: ["ExamID", "FormID", "SpreadsheetID", "ExamName", "StartTime", "EndTime", "Duration", "Status", "AdminEmails", "ReportEmails", "CreatedAt", "UpdatedAt", "ConfigJSON"],
  EXAM_PARTICIPANTS: ["ParticipantID", "ExamID", "FullName", "Email", "EmployeeCode", "SessionID", "StartTime", "LastHeartbeat", "SubmitTime", "Status"],
  EXAM_RESULTS: ["ExamID", "ParticipantID", "ResponseID", "FullName", "Email", "EmployeeCode", "StartTime", "SubmitTime", "Duration", "Score", "MaxScore", "ResultStatus", "Rank", "IsLate", "IsOvertime"],
  EXAM_RANKING: ["ExamID", "Rank", "FullName", "Email", "EmployeeCode", "Score", "MaxScore", "SubmitTime", "Duration"],
  EXAM_LOGS: ["Timestamp", "ExamID", "Action", "Description", "Status", "ErrorMessage"],
  EXAM_REPORTS: ["ExamID", "ReportID", "ReportURL", "PDFFileID", "GeneratedAt", "EmailStatus", "ReportStatus"]
};

// ============================================================================
// PHẦN 1: QUẢN LÝ BIỂU MẪU HIỆN CÓ (GIỮ NGUYÊN TƯƠNG THÍCH 100%)
// ============================================================================

function onFormSubmitTrigger(e) {
  try {
    const sheet = e ? e.range.getSheet() : SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    const formUrl = sheet.getFormUrl();
    if (!formUrl) return;
    const form = FormApp.openByUrl(formUrl);
    const formId = form.getId();

    // Nếu Form thuộc một kỳ thi trực tuyến đang cấu hình, chuyển sang bộ xử lý kỳ thi
    const exam = findActiveExamByFormId_(formId, sheet.getParent().getId());
    if (exam) {
      onExamFormSubmit(e);
      return;
    }

    const config = getFolderConfig();
    if (!config || !config[formId]) return;

    const settings = config[formId];
    const responses = form.getResponses();
    const lastResponse = responses[responses.length - 1];
    if (!lastResponse) return;

    const responseId = lastResponse.getId();
    const respondentEmail = lastResponse.getRespondentEmail() || "";
    const timestamp = lastResponse.getTimestamp();

    if (settings.enableEmailWhitelist && settings.emailWhitelist) {
      let isBatchBypass = false;
      try {
        const scriptCache = CacheService.getScriptCache();
        if (
          scriptCache.get("BATCH_BYPASS_RESP_" + formId + "_" + responseId) === "1" ||
          scriptCache.get("BATCH_SUBMIT_ACTIVE_" + formId) !== null
        ) {
          isBatchBypass = true;
        }
      } catch (cacheErr) {}

      const normalizedRespondent = String(respondentEmail || "").trim().toLowerCase();
      let isAllowed = isBatchBypass;

      if (!isAllowed && normalizedRespondent) {
        // Luôn cho phép tài khoản chủ sở hữu tạo Google Form / tài khoản chạy Apps Script
        try {
          const effectiveEmail = String(Session.getEffectiveUser().getEmail() || "").trim().toLowerCase();
          if (effectiveEmail && normalizedRespondent === effectiveEmail) {
            isAllowed = true;
          }
        } catch (sessErr) {}

        if (!isAllowed) {
          try {
            const ownerObj = DriveApp.getFileById(formId).getOwner();
            const ownerEmail = ownerObj ? String(ownerObj.getEmail() || "").trim().toLowerCase() : "";
            if (ownerEmail && normalizedRespondent === ownerEmail) {
              isAllowed = true;
            }
          } catch (ownerErr) {}
        }

        if (!isAllowed) {
          const whitelist = String(settings.emailWhitelist)
            .split(",")
            .map(function(item) { return item.trim().toLowerCase(); })
            .filter(function(item) { return Boolean(item); });
          for (let i = 0; i < whitelist.length; i++) {
            const rule = whitelist[i];
            if (rule.startsWith("@") && normalizedRespondent.endsWith(rule)) {
              isAllowed = true;
              break;
            } else if (normalizedRespondent === rule) {
              isAllowed = true;
              break;
            }
          }
        }
      }

      if (!isAllowed) {
        deleteResponseFromFormAndSheet(form, sheet, responseId, e);
        sendAlertEmail(respondentEmail || "Ẩn danh", "Từ chối do tài khoản không thuộc whitelist.");
        return;
      }
    }

    if (settings.enableMaxResponses) {
      const maxRes = Number(settings.maxResponses);
      const currentCount = responses.length;
      if (currentCount >= maxRes) {
        form.setAcceptingResponses(false);
        sendAlertEmail("Hệ thống", "Form đã tự động ĐÓNG vì chạm ngưỡng tối đa: " + maxRes);
        if (currentCount > maxRes) {
          deleteResponseFromFormAndSheet(form, sheet, responseId, e);
          return;
        }
      }
    }

    if (settings.enableTimeLimit) {
      const now = new Date();
      const startTime = parseScheduleDate(settings.startTime, settings.startTimeIso);
      const endTime = parseScheduleDate(settings.endTime, settings.endTimeIso);
      const notStarted = startTime ? now < startTime : false;
      const expired = endTime ? now > endTime : false;

      if (notStarted || expired) {
        deleteResponseFromFormAndSheet(form, sheet, responseId, e);
        if (expired) {
          form.setAcceptingResponses(false);
          settings.isAcceptingResponses = false;
          saveFolderConfig(config);
          sendAlertEmail("Hệ thống", "Biểu mẫu đã tự động đóng vì quá thời hạn nhận phản hồi.");
        }
        return;
      }
    }

    sendNewResponseNotification(form.getTitle(), respondentEmail || "Ẩn danh", timestamp);
  } catch (error) {
    Logger.log("Lỗi onFormSubmitTrigger: " + error.toString());
  }
}

function parseScheduleDate(localStr, isoStr) {
  if (isoStr) {
    const dIso = new Date(isoStr);
    if (!isNaN(dIso.getTime())) return dIso;
  }
  if (!localStr) return null;
  const trimmed = String(localStr).trim();
  if (/(Z|[+-]\\d{2}:\\d{2})$/i.test(trimmed)) {
    const d = new Date(trimmed);
    return isNaN(d.getTime()) ? null : d;
  }
  const normalized = /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$/.test(trimmed)
    ? trimmed + ":00+07:00"
    : trimmed + "+07:00";
  const parsed = new Date(normalized);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function formatVietnamTime(dateInput) {
  try {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (isNaN(d.getTime())) return String(dateInput || "");
    return Utilities.formatDate(d, DEFAULT_TIMEZONE, "HH:mm:ss dd/MM/yyyy") + " (UTC+7)";
  } catch (e) {
    return String(dateInput || "");
  }
}

function checkScheduledForms() {
  const result = { checked: 0, updated: 0 };
  try {
    const config = getFolderConfig();
    if (config) {
      const now = new Date();
      let hasConfigChanges = false;
      const keys = Object.keys(config);

      for (let i = 0; i < keys.length; i++) {
        const formId = keys[i];
        if (!formId || formId === "_global_") continue;
        const settings = config[formId];
        if (!settings || !settings.enableTimeLimit) continue;

        const startTime = parseScheduleDate(settings.startTime, settings.startTimeIso);
        const endTime = parseScheduleDate(settings.endTime, settings.endTimeIso);
        if (!startTime && !endTime) continue;

        result.checked++;
        const notStarted = startTime ? now < startTime : false;
        const expired = endTime ? now > endTime : false;
        let shouldAccept = !(notStarted || expired);

        if (settings.isAcceptingResponses !== shouldAccept || settings.isAcceptingResponses === undefined) {
          try {
            const form = FormApp.openById(formId);
            if (shouldAccept && settings.enableMaxResponses) {
              const maxRes = Number(settings.maxResponses);
              if (!isNaN(maxRes) && form.getResponses().length >= maxRes) {
                shouldAccept = false;
              }
            }
            if (form.isAcceptingResponses() !== shouldAccept) {
              form.setAcceptingResponses(shouldAccept);
              result.updated++;
              if (!shouldAccept && expired) {
                sendAlertEmail("Hệ thống hẹn giờ 24/7", "Biểu mẫu \\"" + form.getTitle() + "\\" đã tự động ĐÓNG (" + formatVietnamTime(endTime) + ").");
              }
            }
            config[formId].isAcceptingResponses = shouldAccept;
            hasConfigChanges = true;
          } catch (formErr) {
            Logger.log("Lỗi hẹn giờ Form " + formId + ": " + formErr.toString());
          }
        }
      }
      if (hasConfigChanges) saveFolderConfig(config);
    }

    // Đồng thời kiểm tra toàn bộ kỳ thi trực tuyến đã lên lịch
    checkScheduledExams();
  } catch (err) {
    Logger.log("Lỗi checkScheduledForms: " + err.toString());
  }
  return result;
}

function ensureTimeScheduleTrigger() {
  return ensureExamTriggers();
}

/**
 * HÀM CẤP QUYỀN & KÍCH HOẠT 1 LẦN (CHẠY THỦ CÔNG TRONG APPS SCRIPT EDITOR)
 * Chọn hàm "setupAllTriggers" trên thanh công cụ -> nhấn "Chạy (Run)" -> "Cho phép (Allow)"
 * để cấp quyền script.scriptapp và bật sẵn bộ hẹn giờ 24/7 cho toàn hệ thống.
 */
function setupAllTriggers() {
  const examTrig = ensureExamTriggers();
  const batchTrig = typeof ensureBatchTimeTrigger_ === "function"
    ? ensureBatchTimeTrigger_()
    : { triggerActive: false };
  const result = {
    status: "success",
    examTrigger: examTrig,
    batchTrigger: batchTrig,
    time: new Date().toISOString()
  };
  Logger.log("Kết quả cấp quyền & kích hoạt Trigger 24/7: " + JSON.stringify(result));
  return result;
}

/**
 * Kiểm tra trạng thái các bộ đếm giờ chạy ngầm 24/7 (không ảnh hưởng onFormSubmitTrigger)
 */
function getTimeTriggerStatus_() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    const examCount = triggers.filter(function(t) { return t.getHandlerFunction() === "checkScheduledForms"; }).length;
    const batchCount = triggers.filter(function(t) { return t.getHandlerFunction() === "batchScheduledWorker"; }).length;
    const totalActive = examCount + batchCount;
    return {
      status: "success",
      version: "4.0",
      ok: true,
      triggerActive: totalActive > 0,
      examTriggerActive: examCount > 0,
      examTriggerCount: examCount,
      batchTriggerActive: batchCount > 0,
      batchTriggerCount: batchCount,
      totalActive: totalActive,
      message: totalActive > 0
        ? "Đang bật " + totalActive + " bộ đếm giờ 24/7 (Hẹn giờ Form/Thi: " + examCount + ", Tự động điền Batch: " + batchCount + ")."
        : "Tất cả bộ đếm giờ chạy ngầm 24/7 hiện đang tắt."
    };
  } catch (err) {
    return {
      status: "success",
      version: "4.0",
      ok: false,
      triggerActive: false,
      examTriggerActive: false,
      examTriggerCount: 0,
      batchTriggerActive: false,
      batchTriggerCount: 0,
      totalActive: 0,
      error: err.toString(),
      triggerError: err.toString()
    };
  }
}

/**
 * Hủy các bộ đếm giờ chạy ngầm 24/7 để tiết kiệm hạn mức hàng ngày của Google.
 * Chỉ xóa trigger "checkScheduledForms" (và "batchScheduledWorker" nếu includeBatch !== false);
 * giữ nguyên onFormSubmitTrigger và mọi trigger khác của người dùng.
 */
function disableTimeTriggers_(includeBatch) {
  try {
    const shouldIncludeBatch = includeBatch !== false;
    const targetHandlers = shouldIncludeBatch
      ? ["checkScheduledForms", "batchScheduledWorker"]
      : ["checkScheduledForms"];
    const triggers = ScriptApp.getProjectTriggers();
    let deletedExam = 0;
    let deletedBatch = 0;
    let remainingExam = 0;
    let remainingBatch = 0;

    for (let i = 0; i < triggers.length; i++) {
      const fn = triggers[i].getHandlerFunction();
      if (targetHandlers.indexOf(fn) !== -1) {
        ScriptApp.deleteTrigger(triggers[i]);
        if (fn === "checkScheduledForms") deletedExam++;
        if (fn === "batchScheduledWorker") deletedBatch++;
      } else {
        if (fn === "checkScheduledForms") remainingExam++;
        if (fn === "batchScheduledWorker") remainingBatch++;
      }
    }

    const deletedCount = deletedExam + deletedBatch;
    const remainingActive = remainingExam + remainingBatch;
    return {
      status: "success",
      version: "4.0",
      ok: true,
      deletedCount: deletedCount,
      deletedExamCount: deletedExam,
      deletedBatchCount: deletedBatch,
      remainingActive: remainingActive,
      examTriggerActive: remainingExam > 0,
      examTriggerCount: remainingExam,
      batchTriggerActive: remainingBatch > 0,
      batchTriggerCount: remainingBatch,
      triggerActive: remainingActive > 0,
      message: deletedCount > 0
        ? "Đã hủy " + deletedCount + " bộ đếm giờ chạy ngầm 24/7 (Hẹn giờ Form/Thi: " + deletedExam + ", Tự động điền Batch: " + deletedBatch + "). Bạn có thể kích hoạt lại bất cứ lúc nào."
        : "Không có bộ đếm giờ chạy ngầm 24/7 nào đang hoạt động để hủy."
    };
  } catch (err) {
    return {
      status: "success",
      version: "4.0",
      ok: false,
      deletedCount: 0,
      triggerActive: false,
      error: err.toString(),
      triggerError: err.toString()
    };
  }
}

/**
 * Hàm tắt nhanh thủ công trong trình soạn thảo Apps Script (không xóa onFormSubmitTrigger)
 */
function disableAllTriggers() {
  const result = disableTimeTriggers_(true);
  Logger.log("Kết quả hủy Trigger 24/7: " + JSON.stringify(result));
  return result;
}

function getFolderConfig() {
  try {
    if (!FOLDER_ID) return null;
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const files = folder.getFilesByName(CONFIG_FILE_NAME);
    if (files.hasNext()) {
      return JSON.parse(files.next().getBlob().getDataAsString("UTF-8"));
    }
  } catch (e) {
    Logger.log("Lỗi đọc file cấu hình: " + e.toString());
  }
  return null;
}

function saveFolderConfig(config) {
  try {
    if (!FOLDER_ID) return;
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const files = folder.getFilesByName(CONFIG_FILE_NAME);
    const jsonStr = JSON.stringify(config, null, 2);
    if (files.hasNext()) {
      files.next().setContent(jsonStr);
    } else {
      folder.createFile(CONFIG_FILE_NAME, jsonStr, MimeType.PLAIN_TEXT);
    }
  } catch (e) {
    Logger.log("Lỗi ghi file cấu hình: " + e.toString());
  }
}

function deleteResponseFromFormAndSheet(form, sheet, responseId, e) {
  try {
    form.deleteResponse(responseId);
    if (e && e.range) {
      sheet.deleteRow(e.range.getRow());
    } else {
      const data = sheet.getDataRange().getValues();
      if (data.length > 1) {
        sheet.deleteRow(data.length);
      }
    }
  } catch (err) {
    Logger.log("Lỗi xóa phản hồi: " + err.toString());
  }
}

function sendNewResponseNotification(formTitle, email, timestamp) {
  const adminEmail = Session.getActiveUser().getEmail();
  if (!adminEmail) return;
  GmailApp.sendEmail(
    adminEmail,
    "📝 [MEDFORM OS] Phản hồi mới từ Form: " + formTitle,
    "Biểu mẫu \\"" + formTitle + "\\" vừa nhận được câu trả lời mới.\\nNgười nộp: " + email + "\\nThời gian: " + formatVietnamTime(timestamp)
  );
}

function sendAlertEmail(recipient, reason) {
  const adminEmail = Session.getActiveUser().getEmail();
  if (!adminEmail) return;
  GmailApp.sendEmail(
    adminEmail,
    "⚠️ [MEDFORM OS] Cảnh báo biểu mẫu",
    "Đối tượng: " + recipient + "\\nLý do: " + reason + "\\nThời gian: " + formatVietnamTime(new Date())
  );
}

// ============================================================================
// PHẦN 2: ENGINE THI TRỰC TUYẾN (ONLINE EXAM MODE v3.0)
// ============================================================================

/**
 * Lấy Spreadsheet quản lý kỳ thi & tự động khởi tạo 6 sheet chuẩn không chạm sheet phản hồi gốc
 */
function getExamSpreadsheet_(spreadsheetId) {
  const ssId = spreadsheetId || PropertiesService.getScriptProperties().getProperty(EXAM_REGISTRY_PROP_KEY);
  const ss = ssId ? SpreadsheetApp.openById(ssId) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Không tìm thấy Google Sheets quản lý kỳ thi.");

  if (ssId) {
    PropertiesService.getScriptProperties().setProperty(EXAM_REGISTRY_PROP_KEY, ss.getId());
  }

  Object.keys(EXAM_TABS).forEach(function(k) {
    const tabName = EXAM_TABS[k];
    let sheet = ss.getSheetByName(tabName);
    if (!sheet) {
      sheet = ss.insertSheet(tabName);
    }
    if (sheet.getLastRow() === 0) {
      const headers = EXAM_HEADERS[tabName];
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    }
  });
  return ss;
}

function readSheetObjects_(sheet) {
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  const headers = values[0].map(function(h) { return String(h || "").trim(); });
  const list = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (!row.some(function(c) { return String(c || "").trim() !== ""; })) continue;
    const obj = { _rowIndex: i + 1 };
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = row[c];
    }
    list.push(obj);
  }
  return list;
}

function logExamActivity_(spreadsheetId, examId, action, description, status, errorMessage) {
  try {
    const ss = getExamSpreadsheet_(spreadsheetId);
    const sheet = ss.getSheetByName(EXAM_TABS.LOGS);
    sheet.appendRow([
      new Date().toISOString(),
      examId || "",
      action || "",
      description || "",
      status || "info",
      errorMessage || ""
    ]);
  } catch (e) {
    Logger.log("Lỗi ghi EXAM_LOGS: " + e.toString());
  }
}

function findExamConfigRow_(spreadsheetId, examId) {
  const ss = getExamSpreadsheet_(spreadsheetId);
  const sheet = ss.getSheetByName(EXAM_TABS.CONFIG);
  const rows = readSheetObjects_(sheet);
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].ExamID) === String(examId)) {
      let parsed = {};
      try {
        parsed = rows[i].ConfigJSON ? JSON.parse(rows[i].ConfigJSON) : {};
      } catch (e) {}
      return { ss: ss, sheet: sheet, rowIndex: rows[i]._rowIndex, raw: rows[i], config: parsed };
    }
  }
  return null;
}

function findActiveExamByFormId_(formId, spreadsheetId) {
  try {
    const ss = getExamSpreadsheet_(spreadsheetId);
    const sheet = ss.getSheetByName(EXAM_TABS.CONFIG);
    const rows = readSheetObjects_(sheet);
    for (let i = rows.length - 1; i >= 0; i--) {
      if (String(rows[i].FormID) === String(formId)) {
        const st = String(rows[i].Status || "");
        if (st === "active" || st === "scheduled" || st === "paused") {
          let parsed = {};
          try { parsed = JSON.parse(rows[i].ConfigJSON || "{}"); } catch (e) {}
          parsed.examId = rows[i].ExamID;
          parsed.formId = rows[i].FormID;
          parsed.spreadsheetId = rows[i].SpreadsheetID;
          parsed.status = st;
          return parsed;
        }
      }
    }
  } catch (e) {}
  return null;
}

/**
 * 1. Tạo kỳ thi mới
 */
function createExam(params) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const cfg = params.exam || params;
    if (!cfg.examId || !cfg.formId || !cfg.spreadsheetId) {
      throw new Error("Thiếu thông tin bắt buộc: examId, formId hoặc spreadsheetId.");
    }

    const ss = getExamSpreadsheet_(cfg.spreadsheetId);
    const sheet = ss.getSheetByName(EXAM_TABS.CONFIG);
    const existing = findExamConfigRow_(cfg.spreadsheetId, cfg.examId);
    if (existing) {
      throw new Error("Mã kỳ thi đã tồn tại: " + cfg.examId);
    }

    const nowIso = new Date().toISOString();
    cfg.createdAt = cfg.createdAt || nowIso;
    cfg.updatedAt = nowIso;
    cfg.status = cfg.status || "scheduled";

    const row = [
      cfg.examId,
      cfg.formId,
      cfg.spreadsheetId,
      cfg.examName || "",
      cfg.startTimeIso || cfg.startTimeLocal || "",
      cfg.endTimeIso || cfg.endTimeLocal || "",
      Number(cfg.durationMinutes || 0),
      cfg.status,
      Array.isArray(cfg.adminEmails) ? cfg.adminEmails.join(", ") : (cfg.adminEmails || ""),
      Array.isArray(cfg.reportEmails) ? cfg.reportEmails.join(", ") : (cfg.reportEmails || ""),
      cfg.createdAt,
      cfg.updatedAt,
      JSON.stringify(cfg)
    ];
    sheet.appendRow(row);

    // Đăng ký trigger thời gian 24/7 và lưu liên kết sheet registry
    const triggerInfo = ensureExamTriggers();
    logExamActivity_(cfg.spreadsheetId, cfg.examId, "createExam", "Tạo kỳ thi mới: " + cfg.examName, "success", "");

    return {
      status: "success",
      examId: cfg.examId,
      spreadsheetId: cfg.spreadsheetId,
      triggerActive: triggerInfo.active,
      message: "Đã tạo kỳ thi thành công trên Google Sheets."
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 2. Cập nhật cấu hình kỳ thi
 */
function updateExamConfig(params) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const cfg = params.exam || params;
    const found = findExamConfigRow_(cfg.spreadsheetId, cfg.examId);
    if (!found) throw new Error("Không tìm thấy kỳ thi: " + cfg.examId);

    const nowIso = new Date().toISOString();
    const merged = Object.assign({}, found.config, cfg, { updatedAt: nowIso });
    const row = [
      merged.examId,
      merged.formId,
      merged.spreadsheetId,
      merged.examName || "",
      merged.startTimeIso || merged.startTimeLocal || "",
      merged.endTimeIso || merged.endTimeLocal || "",
      Number(merged.durationMinutes || 0),
      merged.status || found.raw.Status,
      Array.isArray(merged.adminEmails) ? merged.adminEmails.join(", ") : (merged.adminEmails || ""),
      Array.isArray(merged.reportEmails) ? merged.reportEmails.join(", ") : (merged.reportEmails || ""),
      found.raw.CreatedAt || nowIso,
      nowIso,
      JSON.stringify(merged)
    ];
    found.sheet.getRange(found.rowIndex, 1, 1, row.length).setValues([row]);
    logExamActivity_(merged.spreadsheetId, merged.examId, "updateExamConfig", "Cập nhật cấu hình kỳ thi.", "success", "");
    return { status: "success", exam: merged, serverTime: nowIso };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 3. Đọc trạng thái kỳ thi & trạng thái thực tế của Google Form gốc
 */
function getExamStatus(examId, spreadsheetId) {
  const found = findExamConfigRow_(spreadsheetId, examId);
  if (!found) throw new Error("Không tìm thấy kỳ thi: " + examId);
  const cfg = found.config;
  let isAccepting = null;
  let formTitle = cfg.formTitle || "";
  let totalResponses = 0;
  try {
    const form = FormApp.openById(cfg.formId);
    isAccepting = form.isAcceptingResponses();
    formTitle = form.getTitle();
    totalResponses = form.getResponses().length;
  } catch (e) {
    logExamActivity_(spreadsheetId, examId, "getExamStatus", "Lỗi đọc Google Form", "error", e.toString());
  }
  return {
    status: "success",
    examId: examId,
    examStatus: found.raw.Status,
    isAcceptingResponses: isAccepting,
    formTitle: formTitle,
    totalResponses: totalResponses,
    serverTime: new Date().toISOString()
  };
}

/**
 * 4. Mở / Đóng Google Form gốc
 */
function openExamForm(examId, spreadsheetId) {
  const found = findExamConfigRow_(spreadsheetId, examId);
  if (!found) throw new Error("Không tìm thấy kỳ thi: " + examId);
  const form = FormApp.openById(found.config.formId);
  form.setAcceptingResponses(true);
  const confirmed = form.isAcceptingResponses();
  if (!confirmed) throw new Error("Google Form không xác nhận trạng thái mở nhận phản hồi.");

  found.config.isFormAccepting = true;
  found.config.actualOpenedAt = found.config.actualOpenedAt || new Date().toISOString();
  updateExamConfig({ exam: found.config });
  logExamActivity_(spreadsheetId, examId, "openExamForm", "Đã MỞ nhận phản hồi trên Google Form gốc.", "success", "");
  return { status: "success", isAcceptingResponses: true, openedAt: found.config.actualOpenedAt };
}

function closeExamForm(examId, spreadsheetId) {
  const found = findExamConfigRow_(spreadsheetId, examId);
  if (!found) throw new Error("Không tìm thấy kỳ thi: " + examId);
  const form = FormApp.openById(found.config.formId);
  form.setAcceptingResponses(false);
  const confirmed = form.isAcceptingResponses();
  if (confirmed) throw new Error("Google Form vẫn đang mở sau lệnh đóng.");

  found.config.isFormAccepting = false;
  found.config.actualClosedAt = new Date().toISOString();
  updateExamConfig({ exam: found.config });
  logExamActivity_(spreadsheetId, examId, "closeExamForm", "Đã ĐÓNG nhận phản hồi trên Google Form gốc.", "success", "");
  return { status: "success", isAcceptingResponses: false, closedAt: found.config.actualClosedAt };
}

/**
 * 5. Điều khiển vòng đời kỳ thi: start / pause / resume / end
 */
function startExam(examId, spreadsheetId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const res = openExamForm(examId, spreadsheetId);
    const found = findExamConfigRow_(spreadsheetId, examId);
    found.config.status = "active";
    found.config.isFormAccepting = true;
    found.config.actualOpenedAt = found.config.actualOpenedAt || new Date().toISOString();
    updateExamConfig({ exam: found.config });

    if (found.config.notifications && found.config.notifications.onStart) {
      sendExamSimpleEmail_(found.config, "[THI TRỰC TUYẾN] Kỳ thi đã bắt đầu: " + found.config.examName,
        "Kỳ thi \\"" + found.config.examName + "\\" đã được MỞ nhận bài lúc " + formatVietnamTime(new Date()) + ".");
    }
    logExamActivity_(spreadsheetId, examId, "startExam", "Kỳ thi chuyển sang trạng thái ĐANG DIỄN RA.", "success", "");
    return { status: "success", examStatus: "active", isAcceptingResponses: res.isAcceptingResponses, serverTime: new Date().toISOString() };
  } finally {
    lock.releaseLock();
  }
}

function pauseExam(examId, spreadsheetId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const res = closeExamForm(examId, spreadsheetId);
    const found = findExamConfigRow_(spreadsheetId, examId);
    found.config.status = "paused";
    found.config.isFormAccepting = false;
    updateExamConfig({ exam: found.config });
    logExamActivity_(spreadsheetId, examId, "pauseExam", "Đã TẠM DỪNG kỳ thi và tạm đóng Form.", "warning", "");
    return { status: "success", examStatus: "paused", isAcceptingResponses: res.isAcceptingResponses, serverTime: new Date().toISOString() };
  } finally {
    lock.releaseLock();
  }
}

function resumeExam(examId, spreadsheetId) {
  return startExam(examId, spreadsheetId);
}

function endExam(examId, spreadsheetId, options) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const res = closeExamForm(examId, spreadsheetId);
    const found = findExamConfigRow_(spreadsheetId, examId);
    const cfg = found.config;
    cfg.status = "ended";
    cfg.isFormAccepting = false;
    cfg.actualClosedAt = new Date().toISOString();
    updateExamConfig({ exam: cfg });

    // Tính lại kết quả & bảng xếp hạng chính thức
    const calc = calculateExamResults(examId, spreadsheetId);
    updateExamRanking(examId, spreadsheetId, calc.ranking);

    let reportInfo = null;
    if (!options || options.generateReport !== false) {
      reportInfo = generateExamReport(examId, spreadsheetId, options && options.aiAnalysisJson ? options.aiAnalysisJson : null);
      if (cfg.notifications && cfg.notifications.onEnd) {
        sendFinalExamReport(examId, spreadsheetId, reportInfo.reportId);
      }
    }

    logExamActivity_(spreadsheetId, examId, "endExam", "Đã KẾT THÚC kỳ thi, đóng Form, chốt xếp hạng và xử lý báo cáo.", "success", "");
    return {
      status: "success",
      examStatus: "ended",
      isAcceptingResponses: res.isAcceptingResponses,
      closedAt: cfg.actualClosedAt,
      resultsCount: calc.results.length,
      report: reportInfo,
      serverTime: new Date().toISOString()
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 6. Chạy ngầm 24/7: tự động mở/đóng Form đúng lịch cho mọi kỳ thi
 */
function checkScheduledExams() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { checked: 0, skipped: true };
  try {
    const ss = getExamSpreadsheet_(null);
    const sheet = ss.getSheetByName(EXAM_TABS.CONFIG);
    const rows = readSheetObjects_(sheet);
    const now = new Date();
    let checked = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const examId = String(row.ExamID || "");
      const status = String(row.Status || "");
      if (!examId || status === "ended" || status === "paused" || status === "draft") continue;

      let cfg = {};
      try { cfg = JSON.parse(row.ConfigJSON || "{}"); } catch (e) {}
      const startTime = parseScheduleDate(cfg.startTimeLocal, cfg.startTimeIso);
      const endTime = parseScheduleDate(cfg.endTimeLocal, cfg.endTimeIso);
      if (!startTime && !endTime) continue;

      checked++;
      const graceMs = cfg.allowLateSubmission ? Math.max(0, Number(cfg.lateGraceMinutes || 0)) * 60000 : 0;
      const shouldStart = status === "scheduled" && startTime && now >= startTime && (!endTime || now.getTime() <= endTime.getTime() + graceMs);
      const shouldEnd = endTime && now.getTime() > endTime.getTime() + graceMs;

      try {
        if (shouldStart) {
          startExam(examId, row.SpreadsheetID);
        } else if (shouldEnd) {
          endExam(examId, row.SpreadsheetID, { generateReport: true });
          if (cfg.notifications && cfg.notifications.onAutoClose) {
            sendExamSimpleEmail_(cfg, "[THI TRỰC TUYẾN] Đã tự động đóng Form kỳ thi: " + cfg.examName,
              "Hệ thống 24/7 đã tự động đóng Form lúc " + formatVietnamTime(now) + ".");
          }
        }
      } catch (ex) {
        logExamActivity_(row.SpreadsheetID, examId, "checkScheduledExams", "Lỗi đồng bộ lịch kỳ thi", "error", ex.toString());
      }
    }
    return { checked: checked, serverTime: now.toISOString() };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 7. Đăng ký & chống tạo trùng Trigger 24/7
 */
function ensureExamTriggers() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    const handlers = ["checkScheduledForms"];
    let active = false;
    let created = false;

    for (let h = 0; h < handlers.length; h++) {
      const fn = handlers[h];
      const matched = triggers.filter(function(t) { return t.getHandlerFunction() === fn; });
      if (matched.length > 1) {
        for (let i = 1; i < matched.length; i++) {
          ScriptApp.deleteTrigger(matched[i]);
        }
      }
      if (matched.length === 0) {
        ScriptApp.newTrigger(fn).timeBased().everyMinutes(1).create();
        created = true;
      }
      active = true;
    }
    return { active: active, created: created };
  } catch (err) {
    return { active: false, created: false, error: err.toString() };
  }
}

/**
 * 8. Theo dõi thí sinh qua trang trung gian (Participant Portal)
 */
function registerExamParticipant(params) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getExamSpreadsheet_(params.spreadsheetId);
    const sheet = ss.getSheetByName(EXAM_TABS.PARTICIPANTS);
    const rows = readSheetObjects_(sheet);
    const emailNorm = String(params.email || "").trim().toLowerCase();
    const codeNorm = String(params.employeeCode || "").trim().toLowerCase();

    // Chống đếm trùng thí sinh khi tải lại trang
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i].ExamID) !== String(params.examId)) continue;
      const rEmail = String(rows[i].Email || "").trim().toLowerCase();
      const rCode = String(rows[i].EmployeeCode || "").trim().toLowerCase();
      if ((emailNorm && rEmail === emailNorm) || (codeNorm && rCode === codeNorm)) {
        const nowIso = new Date().toISOString();
        sheet.getRange(rows[i]._rowIndex, 8).setValue(nowIso);
        return {
          status: "success",
          reused: true,
          participantId: rows[i].ParticipantID,
          sessionId: rows[i].SessionID,
          startTime: rows[i].StartTime,
          participantStatus: rows[i].Status,
          serverTime: nowIso
        };
      }
    }

    const nowIso = new Date().toISOString();
    const participantId = "PT-" + Utilities.getUuid().slice(0, 8).toUpperCase();
    const sessionId = "SS-" + Utilities.getUuid().slice(0, 12).toUpperCase();
    sheet.appendRow([
      participantId,
      params.examId,
      String(params.fullName || "").trim(),
      String(params.email || "").trim(),
      String(params.employeeCode || "").trim(),
      sessionId,
      nowIso,
      nowIso,
      "",
      "in_progress"
    ]);
    logExamActivity_(params.spreadsheetId, params.examId, "registerExamParticipant", "Thí sinh bắt đầu làm bài: " + params.fullName, "info", "");
    return {
      status: "success",
      reused: false,
      participantId: participantId,
      sessionId: sessionId,
      startTime: nowIso,
      participantStatus: "in_progress",
      serverTime: nowIso
    };
  } finally {
    lock.releaseLock();
  }
}

function updateParticipantHeartbeat(params) {
  const ss = getExamSpreadsheet_(params.spreadsheetId);
  const sheet = ss.getSheetByName(EXAM_TABS.PARTICIPANTS);
  const rows = readSheetObjects_(sheet);
  const nowIso = new Date().toISOString();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].ExamID) === String(params.examId) && String(rows[i].SessionID) === String(params.sessionId)) {
      sheet.getRange(rows[i]._rowIndex, 8).setValue(nowIso);
      return { status: "success", serverTime: nowIso };
    }
  }
  return { status: "not_found", serverTime: nowIso };
}

function getActiveParticipants(examId, spreadsheetId) {
  const ss = getExamSpreadsheet_(spreadsheetId);
  const rows = readSheetObjects_(ss.getSheetByName(EXAM_TABS.PARTICIPANTS));
  return rows.filter(function(r) { return String(r.ExamID) === String(examId); });
}

/**
 * 9. Xử lý khi thí sinh nộp bài Google Form (Form Submit Trigger)
 */
function onExamFormSubmit(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const sheet = e && e.range ? e.range.getSheet() : SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    const formUrl = sheet.getFormUrl();
    if (!formUrl) return;
    const form = FormApp.openByUrl(formUrl);
    const ssId = sheet.getParent().getId();
    const exam = findActiveExamByFormId_(form.getId(), ssId);
    if (!exam) return;

    const responses = form.getResponses();
    const lastResponse = responses[responses.length - 1];
    if (!lastResponse) return;

    const responseId = lastResponse.getId();
    const submitTime = lastResponse.getTimestamp();
    const submitIso = submitTime.toISOString();
    const email = lastResponse.getRespondentEmail() || "";

    // Chống xử lý trùng cùng một ResponseID
    const ss = getExamSpreadsheet_(ssId);
    const resSheet = ss.getSheetByName(EXAM_TABS.RESULTS);
    const existingResults = readSheetObjects_(resSheet);
    for (let i = 0; i < existingResults.length; i++) {
      if (String(existingResults[i].ExamID) === String(exam.examId) && String(existingResults[i].ResponseID) === String(responseId)) {
        return;
      }
    }

    // Trích xuất họ tên, email, mã NV linh hoạt theo tiêu đề câu hỏi (không cố định vị trí cột)
    let fullName = "";
    let empCode = "";
    let resolvedEmail = email;
    const itemResponses = lastResponse.getItemResponses();
    for (let i = 0; i < itemResponses.length; i++) {
      const title = String(itemResponses[i].getItem().getTitle() || "").toLowerCase();
      const val = String(itemResponses[i].getResponse() || "").trim();
      if (!val) continue;
      if (!fullName && (title.indexOf("họ và tên") !== -1 || title.indexOf("họ tên") !== -1 || title.indexOf("full name") !== -1)) {
        fullName = val;
      } else if (!resolvedEmail && title.indexOf("email") !== -1) {
        resolvedEmail = val;
      } else if (!empCode && (title.indexOf("mã nhân viên") !== -1 || title.indexOf("mã nv") !== -1 || title.indexOf("mã thí sinh") !== -1)) {
        empCode = val;
      }
    }

    // Kiểm tra điểm thực tế từ Google Form Quiz (KHÔNG tự suy đoán điểm)
    let score = null;
    let maxScore = Number(exam.maxScore || 0);
    let resultStatus = "incomplete";
    if (form.isQuiz()) {
      const gradable = lastResponse.getGradableItemResponses();
      let sum = 0;
      let hasScore = false;
      let hasPending = false;
      for (let g = 0; g < gradable.length; g++) {
        const sc = gradable[g].getScore();
        if (sc === null || sc === undefined) hasPending = true;
        else { sum += Number(sc); hasScore = true; }
      }
      if (hasScore) {
        score = sum;
        resultStatus = hasPending ? "manual_review" : "auto_graded";
      }
    }

    // Cập nhật trạng thái thí sinh trong EXAM_PARTICIPANTS
    const pSheet = ss.getSheetByName(EXAM_TABS.PARTICIPANTS);
    const pRows = readSheetObjects_(pSheet);
    let participantId = "AUTO-" + responseId.slice(-8);
    let startIso = exam.startTimeIso || submitIso;
    for (let p = 0; p < pRows.length; p++) {
      if (String(pRows[p].ExamID) !== String(exam.examId)) continue;
      const matchEmail = resolvedEmail && String(pRows[p].Email || "").toLowerCase() === resolvedEmail.toLowerCase();
      const matchCode = empCode && String(pRows[p].EmployeeCode || "").toLowerCase() === empCode.toLowerCase();
      if (matchEmail || matchCode) {
        participantId = pRows[p].ParticipantID;
        startIso = pRows[p].StartTime || startIso;
        fullName = fullName || pRows[p].FullName;
        pSheet.getRange(pRows[p]._rowIndex, 9, 1, 2).setValues([[submitIso, "submitted"]]);
        break;
      }
    }

    const durationSec = Math.max(0, Math.floor((new Date(submitIso).getTime() - new Date(startIso).getTime()) / 1000));
    const endDate = parseScheduleDate(exam.endTimeLocal, exam.endTimeIso);
    const isLate = endDate ? submitTime > endDate : false;

    resSheet.appendRow([
      exam.examId,
      participantId,
      responseId,
      fullName || (resolvedEmail ? resolvedEmail.split("@")[0] : "Thí sinh"),
      resolvedEmail || "Chưa cung cấp",
      empCode || "",
      startIso,
      submitIso,
      durationSec,
      score === null ? "" : score,
      maxScore,
      resultStatus,
      "",
      isLate ? "TRUE" : "FALSE",
      "FALSE"
    ]);

    const calc = calculateExamResults(exam.examId, ssId);
    updateExamRanking(exam.examId, ssId, calc.ranking);

    // Gửi email thông báo bài nộp mới kèm chống trùng bằng PropertiesService
    if (exam.notifications && exam.notifications.onSubmission) {
      sendSubmissionNotification(exam, {
        responseId: responseId,
        fullName: fullName || "Thí sinh",
        email: resolvedEmail || "Chưa cung cấp",
        submitTime: submitTime,
        score: score,
        maxScore: maxScore,
        resultStatus: resultStatus
      }, calc.ranking);
    }

    logExamActivity_(ssId, exam.examId, "onExamFormSubmit", "Ghi nhận bài nộp hợp lệ: " + (resolvedEmail || fullName), "success", "");
  } catch (err) {
    Logger.log("Lỗi onExamFormSubmit: " + err.toString());
  } finally {
    lock.releaseLock();
  }
}

/**
 * 10. Tính kết quả và bảng xếp hạng (Điểm giảm dần -> Nộp sớm hơn xếp trước)
 */
function calculateExamResults(examId, spreadsheetId) {
  const ss = getExamSpreadsheet_(spreadsheetId);
  const rows = readSheetObjects_(ss.getSheetByName(EXAM_TABS.RESULTS))
    .filter(function(r) { return String(r.ExamID) === String(examId); });

  const rankable = rows
    .filter(function(r) { return r.Score !== "" && r.Score !== null && String(r.ResultStatus) === "auto_graded"; })
    .sort(function(a, b) {
      const diff = Number(b.Score) - Number(a.Score);
      if (diff !== 0) return diff;
      return new Date(a.SubmitTime).getTime() - new Date(b.SubmitTime).getTime();
    });

  const ranking = rankable.map(function(r, idx) {
    return {
      examId: examId,
      rank: idx + 1,
      fullName: r.FullName,
      email: r.Email,
      employeeCode: r.EmployeeCode || "",
      score: Number(r.Score),
      maxScore: Number(r.MaxScore || 0),
      submitTime: r.SubmitTime,
      duration: Number(r.Duration || 0)
    };
  });

  // Cập nhật lại cột Rank trên EXAM_RESULTS
  const resSheet = ss.getSheetByName(EXAM_TABS.RESULTS);
  const rankMap = {};
  ranking.forEach(function(item) { rankMap[item.email + "|" + item.submitTime] = item.rank; });
  rows.forEach(function(r) {
    const rk = rankMap[r.Email + "|" + r.SubmitTime];
    if (rk) resSheet.getRange(r._rowIndex, 13).setValue(rk);
  });

  return { results: rows, ranking: ranking };
}

function updateExamRanking(examId, spreadsheetId, ranking) {
  const ss = getExamSpreadsheet_(spreadsheetId);
  const sheet = ss.getSheetByName(EXAM_TABS.RANKING);
  const all = sheet.getDataRange().getValues();
  const kept = [EXAM_HEADERS.EXAM_RANKING];
  for (let i = 1; i < all.length; i++) {
    if (String(all[i][0]) !== String(examId)) kept.push(all[i]);
  }
  (ranking || []).forEach(function(item) {
    kept.push([examId, item.rank, item.fullName, item.email, item.employeeCode || "", item.score, item.maxScore, item.submitTime, item.duration]);
  });
  sheet.clearContents();
  sheet.getRange(1, 1, kept.length, kept[0].length).setValues(kept);
}

/**
 * 11. Gửi Email thông báo bài nộp mới (chống gửi trùng bằng responseId)
 */
function sendSubmissionNotification(exam, submission, ranking) {
  try {
    const dedupeKey = SENT_EMAIL_LOG_PREFIX + exam.examId + "_" + submission.responseId;
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty(dedupeKey)) return;

    const recipients = Array.isArray(exam.adminEmails) ? exam.adminEmails.join(",") : String(exam.adminEmails || "");
    if (!recipients) return;

    const scoreText = submission.score !== null && submission.resultStatus === "auto_graded"
      ? (submission.score + "/" + submission.maxScore)
      : "Chưa có điểm chính thức";

    let currentRank = "Chưa xếp hạng";
    for (let i = 0; i < ranking.length; i++) {
      if (String(ranking[i].email).toLowerCase() === String(submission.email).toLowerCase()) {
        currentRank = "#" + ranking[i].rank;
        break;
      }
    }

    const top3Lines = ranking.slice(0, 3).map(function(item, idx) {
      return (idx + 1) + ". " + item.fullName + " – " + item.score + "/" + item.maxScore;
    }).join("\\n") || "Chưa có dữ liệu xếp hạng.";

    const subject = "[THI TRỰC TUYẾN] Có thí sinh vừa hoàn thành bài thi";
    const body =
      "Kỳ thi: " + exam.examName + "\\n" +
      "Thí sinh: " + submission.fullName + "\\n" +
      "Email: " + submission.email + "\\n" +
      "Thời điểm nộp: " + formatVietnamTime(submission.submitTime) + "\\n" +
      "Điểm số: " + scoreText + "\\n" +
      "Thứ hạng hiện tại: " + currentRank + "\\n\\n" +
      "TOP 3 hiện tại:\\n" + top3Lines + "\\n\\n" +
      "Số bài đã xếp hạng: " + ranking.length;

    GmailApp.sendEmail(recipients, subject, body);
    props.setProperty(dedupeKey, new Date().toISOString());
  } catch (err) {
    logExamActivity_(exam.spreadsheetId, exam.examId, "sendSubmissionNotification", "Lỗi gửi email bài nộp", "error", err.toString());
  }
}

function sendExamSimpleEmail_(exam, subject, body) {
  const recipients = Array.isArray(exam.adminEmails) ? exam.adminEmails.join(",") : String(exam.adminEmails || "");
  if (!recipients) return;
  try {
    GmailApp.sendEmail(recipients, subject, body);
  } catch (err) {
    logExamActivity_(exam.spreadsheetId, exam.examId, "sendExamSimpleEmail", "Lỗi gửi email thông báo", "error", err.toString());
  }
}

/**
 * 12. Tạo báo cáo PDF & lưu Google Drive
 */
function generateExamReport(examId, spreadsheetId, aiAnalysis) {
  const found = findExamConfigRow_(spreadsheetId, examId);
  if (!found) throw new Error("Không tìm thấy kỳ thi: " + examId);
  const cfg = found.config;
  const calc = calculateExamResults(examId, spreadsheetId);
  const reportId = "RPT-" + Utilities.getUuid().slice(0, 8).toUpperCase();
  const safeName = String(cfg.examName || examId).replace(/[^a-zA-Z0-9]+/g, "_");
  const datePart = String(cfg.examDate || Utilities.formatDate(new Date(), DEFAULT_TIMEZONE, "yyyyMMdd")).replace(/-/g, "");
  const fileName = "BAO_CAO_KY_THI_" + safeName + "_" + datePart + ".pdf";

  let html = "<html><body style='font-family:Arial,sans-serif;color:#172B3A;'>";
  html += "<h2 style='color:#0F766E;'>BÁO CÁO KẾT QUẢ KỲ THI: " + (cfg.examName || examId) + "</h2>";
  html += "<p>Mã kỳ thi: <b>" + examId + "</b> | Thời gian: " + formatVietnamTime(cfg.startTimeIso) + " - " + formatVietnamTime(cfg.endTimeIso) + "</p>";
  html += "<p>Tổng số bài đã nộp: <b>" + calc.results.length + "</b> | Đã chấm chính thức: <b>" + calc.ranking.length + "</b></p>";
  html += "<h3>TOP 10 BẢNG XẾP HẠNG</h3><table border='1' cellpadding='6' cellspacing='0' style='border-collapse:collapse;width:100%;font-size:12px;'>";
  html += "<tr style='background:#0F766E;color:#fff;'><th>Hạng</th><th>Họ tên</th><th>Email</th><th>Điểm</th><th>Thời gian nộp</th></tr>";
  calc.ranking.slice(0, 50).forEach(function(r) {
    html += "<tr><td>#" + r.rank + "</td><td>" + r.fullName + "</td><td>" + r.email + "</td><td>" + r.score + "/" + r.maxScore + "</td><td>" + formatVietnamTime(r.submitTime) + "</td></tr>";
  });
  html += "</table>";
  if (aiAnalysis && aiAnalysis.overviewSummary) {
    html += "<h3>PHÂN TÍCH TỪ GEMINI AI</h3><p>" + aiAnalysis.overviewSummary + "</p>";
    if (aiAnalysis.conclusion) html += "<p><b>Kết luận:</b> " + aiAnalysis.conclusion + "</p>";
  }
  html += "</body></html>";

  const blob = Utilities.newBlob(html, "text/html", fileName.replace(/\\.pdf$/i, ".html")).getAs("application/pdf");
  blob.setName(fileName);

  const folder = FOLDER_ID ? DriveApp.getFolderById(FOLDER_ID) : DriveApp.getRootFolder();
  const pdfFile = folder.createFile(blob);

  const ss = getExamSpreadsheet_(spreadsheetId);
  ss.getSheetByName(EXAM_TABS.REPORTS).appendRow([
    examId,
    reportId,
    pdfFile.getUrl(),
    pdfFile.getId(),
    new Date().toISOString(),
    "pending",
    "ready"
  ]);

  logExamActivity_(spreadsheetId, examId, "generateExamReport", "Đã tạo báo cáo PDF trên Google Drive: " + fileName, "success", "");
  return {
    reportId: reportId,
    pdfFileId: pdfFile.getId(),
    reportUrl: pdfFile.getUrl(),
    fileName: fileName
  };
}

/**
 * 13. Gửi Email báo cáo tổng kết kèm PDF (chống gửi trùng)
 */
function sendFinalExamReport(examId, spreadsheetId, reportId) {
  const found = findExamConfigRow_(spreadsheetId, examId);
  if (!found) throw new Error("Không tìm thấy kỳ thi: " + examId);
  const cfg = found.config;
  const ss = getExamSpreadsheet_(spreadsheetId);
  const rptSheet = ss.getSheetByName(EXAM_TABS.REPORTS);
  const rptRows = readSheetObjects_(rptSheet);
  let target = null;
  for (let i = rptRows.length - 1; i >= 0; i--) {
    if (String(rptRows[i].ExamID) === String(examId) && (!reportId || String(rptRows[i].ReportID) === String(reportId))) {
      target = rptRows[i];
      break;
    }
  }
  if (!target || String(target.ReportStatus) !== "ready") {
    throw new Error("Chưa có báo cáo PDF sẵn sàng để gửi email.");
  }
  if (String(target.EmailStatus) === "sent") {
    return { status: "already_sent", reportId: target.ReportID };
  }

  const recipients = (Array.isArray(cfg.reportEmails) && cfg.reportEmails.length > 0 ? cfg.reportEmails : cfg.adminEmails || []).join(",");
  if (!recipients) throw new Error("Chưa cấu hình địa chỉ email nhận báo cáo.");

  const calc = calculateExamResults(examId, spreadsheetId);
  const avg = calc.ranking.length > 0
    ? (calc.ranking.reduce(function(s, r) { return s + r.score; }, 0) / calc.ranking.length).toFixed(2)
    : "Chưa có";
  const topScore = calc.ranking.length > 0 ? calc.ranking[0].score + "/" + calc.ranking[0].maxScore : "Chưa có";
  const top3Text = calc.ranking.slice(0, 3).map(function(r, idx) {
    return (idx + 1) + ". " + r.fullName + " – " + r.score + "/" + r.maxScore;
  }).join("\\n") || "Chưa có dữ liệu.";

  const pdfFile = DriveApp.getFileById(String(target.PDFFileID));
  const body =
    "Kính gửi quản trị viên,\\n\\n" +
    "Kỳ thi " + cfg.examName + " đã kết thúc.\\n\\n" +
    "Số bài đã nộp: " + calc.results.length + "\\n" +
    "Điểm trung bình: " + avg + "\\n" +
    "Điểm cao nhất: " + topScore + "\\n\\n" +
    "TOP 3 THÍ SINH:\\n" + top3Text + "\\n\\n" +
    "Vui lòng xem báo cáo chi tiết tại file PDF đính kèm hoặc mở trên Google Drive: " + target.ReportURL + "\\n\\nTrân trọng.";

  try {
    GmailApp.sendEmail(recipients, "[THI TRỰC TUYẾN] Báo cáo kết quả kỳ thi " + cfg.examName, body, {
      attachments: [pdfFile.getAs(MimeType.PDF)]
    });
    rptSheet.getRange(target._rowIndex, 6).setValue("sent");
    logExamActivity_(spreadsheetId, examId, "sendFinalExamReport", "Đã gửi email báo cáo PDF tới: " + recipients, "success", "");
    return { status: "sent", reportId: target.ReportID };
  } catch (err) {
    rptSheet.getRange(target._rowIndex, 6).setValue("failed");
    logExamActivity_(spreadsheetId, examId, "sendFinalExamReport", "Lỗi gửi email báo cáo PDF", "error", err.toString());
    throw err;
  }
}

function retryFailedReport(examId, spreadsheetId, reportId) {
  return sendFinalExamReport(examId, spreadsheetId, reportId);
}

// ============================================================================
// PHẦN 2.5: MODULE TỰ ĐỘNG ĐIỀN & GỬI NHIỀU GOOGLE FORM (BATCH v4.0)
// ============================================================================

const BATCH_REGISTRY_PROP_KEY = "MEDFORM_BATCH_REGISTRY_JSON";
const BATCH_TABS = {
  CAMPAIGNS: "BATCH_CAMPAIGNS",
  FORMS: "BATCH_FORMS",
  FIELDS: "BATCH_FIELDS",
  FIELD_VALUES: "BATCH_FIELD_VALUES",
  SCHEDULES: "BATCH_SCHEDULES",
  RESPONSES: "BATCH_RESPONSES",
  LOGS: "BATCH_LOGS"
};

const BATCH_HEADERS = {
  BATCH_CAMPAIGNS: ["CampaignID", "CampaignName", "Status", "Mode", "CreatedAt", "UpdatedAt", "StartTimeLocal", "EstimatedEndLocal", "TotalForms", "TotalPlanned", "CompletedCount", "FailedCount", "SpreadsheetID", "ConfigJSON"],
  BATCH_FORMS: ["CampaignID", "FormOrder", "FormID", "FormTitle", "IsAccepting", "IsQuiz", "TotalQuestions", "GradedQuestions", "MaxScore", "TargetCount", "MinGapDays", "ScoreTargetEnabled", "MinScore", "MaxScoreTarget", "CompletedCount", "FailedCount"],
  BATCH_FIELDS: ["CampaignID", "FieldKey", "DisplayTitle", "FieldType", "FormsCount", "FormIDsJSON", "MemberQuestionsJSON", "IsConfirmed"],
  BATCH_FIELD_VALUES: ["CampaignID", "FieldKey", "InputMode", "RawText", "ParsedValuesJSON", "DateStart", "DateEnd", "TimeStart", "TimeEnd"],
  BATCH_SCHEDULES: ["SubmissionKey", "CampaignID", "GlobalIndex", "FormID", "FormTitle", "FormSubmissionIndex", "PlannedIso", "PlannedDateLocal", "PlannedTimeLocal", "Status", "RetryCount", "ProjectedScore", "FieldValuesJSON", "QuizAnswersJSON", "ResponseID", "ActualScore", "ScoreStatus", "ErrorMessage", "SubmittedAt"],
  BATCH_RESPONSES: ["SubmissionKey", "CampaignID", "SubmittedAt", "FormID", "FormTitle", "FormSubmissionIndex", "ResponseID", "ValuesSummary", "ProjectedScore", "ActualScore", "ScoreStatus", "Status", "ErrorMessage"],
  BATCH_LOGS: ["LogID", "CampaignID", "Timestamp", "Level", "FormID", "SubmissionKey", "Message"]
};

function initBatchSheets_(spreadsheetId) {
  if (!spreadsheetId) throw new Error("Thiếu spreadsheetId cho chiến dịch Batch.");
  const ss = SpreadsheetApp.openById(spreadsheetId);
  Object.keys(BATCH_TABS).forEach(function(k) {
    const tabName = BATCH_TABS[k];
    let sheet = ss.getSheetByName(tabName);
    if (!sheet) {
      sheet = ss.insertSheet(tabName);
      sheet.getRange(1, 1, 1, BATCH_HEADERS[tabName].length).setValues([BATCH_HEADERS[tabName]]);
    } else if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, BATCH_HEADERS[tabName].length).setValues([BATCH_HEADERS[tabName]]);
    }
  });
  return ss;
}

function appendBatchLog_(ss, campaignId, level, formId, submissionKey, message) {
  try {
    const sheet = ss.getSheetByName(BATCH_TABS.LOGS);
    if (!sheet) return;
    const logId = "BL_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
    sheet.appendRow([logId, campaignId || "", new Date().toISOString(), level || "info", formId || "", submissionKey || "", String(message || "").slice(0, 1000)]);
  } catch (e) {
    // ignore logging failure
  }
}

function registerBatchSpreadsheet_(spreadsheetId) {
  try {
    const props = PropertiesService.getScriptProperties();
    let list = [];
    try { list = JSON.parse(props.getProperty(BATCH_REGISTRY_PROP_KEY) || "[]"); } catch (e) { list = []; }
    if (list.indexOf(spreadsheetId) === -1) {
      list.unshift(spreadsheetId);
      props.setProperty(BATCH_REGISTRY_PROP_KEY, JSON.stringify(list.slice(0, 15)));
    }
  } catch (e) {}
}

function ensureBatchTimeTrigger_() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    const exists = triggers.some(function(t) { return t.getHandlerFunction() === "batchScheduledWorker"; });
    if (!exists) {
      ScriptApp.newTrigger("batchScheduledWorker").timeBased().everyMinutes(1).create();
      return { triggerActive: true, created: true };
    }
    return { triggerActive: true, created: false };
  } catch (err) {
    return { triggerActive: false, created: false, message: err.toString() };
  }
}

function setBatchCampaignStatus_(spreadsheetId, campaignId, nextStatus, note) {
  const ss = initBatchSheets_(spreadsheetId);
  const sheet = ss.getSheetByName(BATCH_TABS.CAMPAIGNS);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) throw new Error("Không tìm thấy bản ghi chiến dịch trong BATCH_CAMPAIGNS.");
  const values = sheet.getRange(2, 1, lastRow - 1, 14).getValues();
  let updated = false;
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0]) === String(campaignId) || values.length === 1) {
      sheet.getRange(i + 2, 3).setValue(nextStatus);
      sheet.getRange(i + 2, 6).setValue(new Date().toISOString());
      try {
        const cfg = JSON.parse(values[i][13] || "{}");
        cfg.status = nextStatus;
        cfg.updatedAt = new Date().toISOString();
        sheet.getRange(i + 2, 14).setValue(JSON.stringify(cfg));
      } catch (e) {}
      updated = true;
      break;
    }
  }
  if (!updated) throw new Error("Không khớp CampaignID: " + campaignId);
  if (nextStatus === "running") registerBatchSpreadsheet_(spreadsheetId);
  appendBatchLog_(ss, campaignId, "info", "", "", note || ("Chuyển trạng thái chiến dịch sang: " + nextStatus));
  return { status: "success", campaignStatus: nextStatus };
}

function retryBatchFailed_(spreadsheetId, campaignId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = initBatchSheets_(spreadsheetId);
    const schedSheet = ss.getSheetByName(BATCH_TABS.SCHEDULES);
    const lastRow = schedSheet.getLastRow();
    let resetCount = 0;
    if (lastRow >= 2) {
      const data = schedSheet.getRange(2, 1, lastRow - 1, 19).getValues();
      for (let i = 0; i < data.length; i++) {
        if (String(data[i][1]) === String(campaignId) && String(data[i][9]) === "failed") {
          schedSheet.getRange(i + 2, 10).setValue("pending");
          schedSheet.getRange(i + 2, 18).setValue("");
          resetCount++;
        }
      }
    }
    if (resetCount > 0) {
      setBatchCampaignStatus_(spreadsheetId, campaignId, "running", "Đưa " + resetCount + " lượt thất bại trở lại hàng chờ.");
      ensureBatchTimeTrigger_();
    }
    return { status: "success", resetCount: resetCount };
  } finally {
    lock.releaseLock();
  }
}

function buildItemResponseValue_(item, rawValue, quizOptions) {
  const type = item.getType();
  // Quiz question answers (array of option strings)
  if (Array.isArray(quizOptions) && quizOptions.length > 0) {
    if (type === FormApp.ItemType.MULTIPLE_CHOICE) {
      return item.asMultipleChoiceItem().createResponse(String(quizOptions[0]));
    }
    if (type === FormApp.ItemType.LIST) {
      return item.asListItem().createResponse(String(quizOptions[0]));
    }
    if (type === FormApp.ItemType.CHECKBOX) {
      return item.asCheckboxItem().createResponse(quizOptions.map(String));
    }
  }
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === "") return null;
  const valStr = String(rawValue).trim();

  if (type === FormApp.ItemType.TEXT) return item.asTextItem().createResponse(valStr);
  if (type === FormApp.ItemType.PARAGRAPH_TEXT) return item.asParagraphTextItem().createResponse(valStr);
  if (type === FormApp.ItemType.MULTIPLE_CHOICE) return item.asMultipleChoiceItem().createResponse(valStr);
  if (type === FormApp.ItemType.LIST) return item.asListItem().createResponse(valStr);
  if (type === FormApp.ItemType.CHECKBOX) {
    let arr = [valStr];
    try {
      const parsed = JSON.parse(valStr);
      if (Array.isArray(parsed)) arr = parsed.map(String);
    } catch (e) {
      if (valStr.indexOf(",") !== -1) arr = valStr.split(",").map(function(s) { return s.trim(); }).filter(Boolean);
    }
    return item.asCheckboxItem().createResponse(arr);
  }
  if (type === FormApp.ItemType.SCALE) {
    const num = Math.round(Number(valStr));
    if (!isNaN(num)) return item.asScaleItem().createResponse(num);
    return null;
  }
  if (type === FormApp.ItemType.DATE) {
    const parts = valStr.match(/^(\\d{4})-(\\d{2})-(\\d{2})/);
    if (parts) {
      const d = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
      return item.asDateItem().createResponse(d);
    }
    return null;
  }
  if (type === FormApp.ItemType.DATETIME) {
    const m = valStr.match(/^(\\d{4})-(\\d{2})-(\\d{2})(?:[ T](\\d{1,2}):(\\d{2}))?/);
    if (m) {
      const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0));
      return item.asDateTimeItem().createResponse(dt);
    }
    return null;
  }
  if (type === FormApp.ItemType.TIME) {
    const tm = valStr.match(/^(\\d{1,2}):(\\d{2})/);
    if (tm) {
      return item.asTimeItem().createResponse(Number(tm[1]), Number(tm[2]));
    }
    return null;
  }
  return null;
}

function normalizeBatchTitle_(raw) {
  return String(raw || "")
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/\\s+/g, " ")
    .replace(/[:?.!;,]+$/g, "")
    .trim();
}

function addIdVariants_(mapObj, rawId, value) {
  if (rawId === undefined || rawId === null || rawId === "") return;
  const s = String(rawId).trim();
  mapObj[s] = value;
  // Google Forms REST API v1 returns hex itemId/questionId while FormApp uses decimal integer item.getId()
  if (/^[0-9a-fA-F]+$/.test(s)) {
    const dec = parseInt(s, 16);
    if (!isNaN(dec) && isFinite(dec)) {
      mapObj[String(dec)] = value;
    }
  }
}

function submitSingleBatchRow_(formId, fieldValuesMap, quizAnswersMap, fieldByTitleMap, quizByTitleMap) {
  const form = FormApp.openById(formId);
  if (!form.isAcceptingResponses()) {
    throw new Error("Biểu mẫu hiện đang ngừng nhận phản hồi.");
  }
  const formResponse = form.createResponse();
  const items = form.getItems();
  let attachedCount = 0;
  let itemErrors = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const idStr = String(item.getId());
    const normTitle = normalizeBatchTitle_(item.getTitle());
    const qVal =
      fieldValuesMap && fieldValuesMap[idStr] !== undefined
        ? fieldValuesMap[idStr]
        : (fieldByTitleMap && fieldByTitleMap[normTitle] !== undefined ? fieldByTitleMap[normTitle] : null);
    const quizVal =
      quizAnswersMap && quizAnswersMap[idStr] !== undefined
        ? quizAnswersMap[idStr]
        : (quizByTitleMap && quizByTitleMap[normTitle] !== undefined ? quizByTitleMap[normTitle] : null);

    if (qVal === null && (!Array.isArray(quizVal) || quizVal.length === 0)) continue;

    try {
      const ir = buildItemResponseValue_(item, qVal, quizVal);
      if (ir) {
        formResponse.withItemResponse(ir);
        attachedCount++;
      }
    } catch (itemErr) {
      itemErrors.push(item.getTitle() + ": " + itemErr.toString());
    }
  }

  if (itemErrors.length > 0) {
    throw new Error("Lỗi gán giá trị câu hỏi — " + itemErrors.slice(0, 3).join("; "));
  }
  if (attachedCount === 0 && (Object.keys(fieldValuesMap || {}).length > 0 || Object.keys(quizAnswersMap || {}).length > 0)) {
    throw new Error("Không khớp được câu hỏi nào giữa Google Forms API và FormApp (kiểm tra ID/tiêu đề biểu mẫu).");
  }

  // Đánh dấu tạm thời để onFormSubmitTrigger không xóa nhầm phản hồi tự động khi Form bật whitelist email
  let batchCache = null;
  try {
    batchCache = CacheService.getScriptCache();
    batchCache.put("BATCH_SUBMIT_ACTIVE_" + formId, String(Date.now()), 90);
  } catch (cacheErr) {}

  const submitted = formResponse.submit();
  const responseId = submitted.getId();
  if (batchCache) {
    try {
      batchCache.put("BATCH_BYPASS_RESP_" + formId + "_" + responseId, "1", 600);
    } catch (cacheErr2) {}
  }
  let actualScore = null;
  let scoreStatus = form.isQuiz() ? "unknown" : "not_quiz";

  if (form.isQuiz()) {
    try {
      const saved = form.getResponse(responseId);
      const gradables = saved.getGradableItemResponses();
      let sum = 0;
      let hasManual = false;
      for (let g = 0; g < gradables.length; g++) {
        const sc = gradables[g].getScore();
        if (sc === null || sc === undefined) hasManual = true;
        else sum += Number(sc);
      }
      if (gradables.length > 0) {
        actualScore = Math.round(sum * 100) / 100;
        scoreStatus = hasManual ? "manual_review" : "auto_graded";
      }
    } catch (scoreErr) {
      scoreStatus = "unknown";
    }
  }

  return {
    responseId: responseId,
    attachedCount: attachedCount,
    actualScore: actualScore,
    scoreStatus: scoreStatus
  };
}

function batchRunTick_(spreadsheetId, campaignId, maxItemsPerTick) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { status: "success", processed: 0, message: "Đang có tiến trình khác xử lý." };
  }

  const startedMs = Date.now();
  const maxRunMs = 4 * 60 * 1000; // Safe buffer under Apps Script 6-minute execution cap
  const maxCount = Math.max(1, Math.min(20, Number(maxItemsPerTick || 5)));

  try {
    const ss = initBatchSheets_(spreadsheetId);
    const campSheet = ss.getSheetByName(BATCH_TABS.CAMPAIGNS);
    if (campSheet.getLastRow() < 2) return { status: "success", processed: 0, message: "Chưa có chiến dịch." };

    const campRows = campSheet.getRange(2, 1, campSheet.getLastRow() - 1, 14).getValues();
    let campRowIdx = -1;
    let campCfg = null;
    let campStatus = "";
    for (let i = 0; i < campRows.length; i++) {
      if (!campaignId || String(campRows[i][0]) === String(campaignId)) {
        campRowIdx = i + 2;
        campStatus = String(campRows[i][2]);
        campaignId = String(campRows[i][0]);
        try { campCfg = JSON.parse(campRows[i][13] || "{}"); } catch (e) { campCfg = {}; }
        break;
      }
    }

    if (campRowIdx === -1 || campStatus !== "running") {
      return { status: "success", processed: 0, campaignStatus: campStatus };
    }

    // Build lookup map from BATCH_FIELDS (both Nhóm A and Nhóm B QUIZ_B) for hex itemId/questionId -> FormApp decimal ID + title fallback
    const questionMetaLookup = {};
    const fieldsSheet = ss.getSheetByName(BATCH_TABS.FIELDS);
    if (fieldsSheet && fieldsSheet.getLastRow() >= 2) {
      const fRows = fieldsSheet.getRange(2, 1, fieldsSheet.getLastRow() - 1, 8).getValues();
      for (let i = 0; i < fRows.length; i++) {
        try {
          const members = JSON.parse(fRows[i][6] || "[]");
          members.forEach(function(m) {
            if (m.formId && m.questionId) {
              questionMetaLookup[String(m.formId) + "::" + String(m.questionId)] = {
                itemId: String(m.itemId || ""),
                title: String(m.originalTitle || "")
              };
            }
          });
        } catch (e) {}
      }
    }

    // Read existing completed SubmissionKeys in BATCH_RESPONSES for strict idempotency
    const respSheet = ss.getSheetByName(BATCH_TABS.RESPONSES);
    const doneKeys = {};
    if (respSheet && respSheet.getLastRow() >= 2) {
      const rKeys = respSheet.getRange(2, 1, respSheet.getLastRow() - 1, 12).getValues();
      for (let i = 0; i < rKeys.length; i++) {
        if (String(rKeys[i][11]) === "completed") doneKeys[String(rKeys[i][0])] = true;
      }
    }

    const schedSheet = ss.getSheetByName(BATCH_TABS.SCHEDULES);
    if (schedSheet.getLastRow() < 2) return { status: "success", processed: 0 };
    const rows = schedSheet.getRange(2, 1, schedSheet.getLastRow() - 1, 19).getValues();

    const nowMs = Date.now();
    const runNowMode = campCfg && campCfg.mode === "run_now";
    const maxFormsPerDay = Math.max(1, Number((campCfg && campCfg.maxFormsPerDay) || 9999));
    const excludedDatesSet = {};
    if (campCfg && Array.isArray(campCfg.excludedDates)) {
      campCfg.excludedDates.forEach(function(d) { excludedDatesSet[String(d)] = true; });
    }
    const excludedWeekdaysSet = {};
    if (campCfg && Array.isArray(campCfg.excludedWeekdays)) {
      campCfg.excludedWeekdays.forEach(function(w) { excludedWeekdaysSet[Number(w)] = true; });
    }

    // Track distinct completed formIds per plannedDateLocal for strict runtime cap enforcement
    const completedFormsByDate = {};
    for (let k = 0; k < rows.length; k++) {
      if (String(rows[k][1]) !== String(campaignId)) continue;
      if (String(rows[k][9]) !== "completed") continue;
      const dKey = String(rows[k][7] || "");
      const fId = String(rows[k][3] || "");
      if (!dKey || !fId) continue;
      if (!completedFormsByDate[dKey]) completedFormsByDate[dKey] = {};
      completedFormsByDate[dKey][fId] = true;
    }

    let processed = 0;
    let succeeded = 0;
    let failed = 0;
    let remainingPending = 0;

    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][1]) !== String(campaignId)) continue;
      const st = String(rows[i][9]);
      if (st !== "pending") continue;
      remainingPending++;

      const plannedIso = String(rows[i][6] || "");
      const plannedDateLocal = String(rows[i][7] || "");
      const plannedMs = plannedIso ? new Date(plannedIso).getTime() : 0;
      if (!runNowMode && plannedMs > nowMs) continue;

      if (processed >= maxCount || (Date.now() - startedMs) > maxRunMs) continue;

      const subKey = String(rows[i][0]);
      if (doneKeys[subKey]) {
        schedSheet.getRange(i + 2, 10).setValue("completed");
        remainingPending--;
        continue;
      }

      const formId = String(rows[i][3]);
      const formTitle = String(rows[i][4]);
      const formSubIdx = Number(rows[i][5] || 1);

      // Runtime safety guards for scheduled mode
      if (!runNowMode && plannedDateLocal) {
        if (excludedDatesSet[plannedDateLocal]) {
          continue;
        }
        const dayParts = plannedDateLocal.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (dayParts) {
          const vnWd = new Date(Date.UTC(Number(dayParts[1]), Number(dayParts[2]) - 1, Number(dayParts[3]))).getUTCDay();
          if (excludedWeekdaysSet[vnWd]) {
            continue;
          }
        }
        const dayMap = completedFormsByDate[plannedDateLocal] || {};
        if (dayMap[formId]) {
          continue; // Never submit the same form twice on the same date
        }
        if (Object.keys(dayMap).length >= maxFormsPerDay) {
          continue; // Daily maxFormsPerDay cap already reached
        }
      }

      const projectedScore = rows[i][11] === "" ? null : Number(rows[i][11]);
      let rawFieldMap = {};
      let rawQuizMap = {};
      try { rawFieldMap = JSON.parse(rows[i][12] || "{}"); } catch (e) {}
      try { rawQuizMap = JSON.parse(rows[i][13] || "{}"); } catch (e) {}

      // Remap questionId -> hex itemId + decimal FormApp item.getId() + normalized title fallback
      const remappedFields = {};
      const fieldByTitle = {};
      Object.keys(rawFieldMap).forEach(function(qid) {
        const val = rawFieldMap[qid];
        addIdVariants_(remappedFields, qid, val);
        const meta = questionMetaLookup[formId + "::" + qid];
        if (meta) {
          addIdVariants_(remappedFields, meta.itemId, val);
          if (meta.title) fieldByTitle[normalizeBatchTitle_(meta.title)] = val;
        }
      });

      const remappedQuiz = {};
      const quizByTitle = {};
      Object.keys(rawQuizMap).forEach(function(qid) {
        const val = rawQuizMap[qid];
        addIdVariants_(remappedQuiz, qid, val);
        const meta = questionMetaLookup[formId + "::" + qid];
        if (meta) {
          addIdVariants_(remappedQuiz, meta.itemId, val);
          if (meta.title) quizByTitle[normalizeBatchTitle_(meta.title)] = val;
        }
      });

      processed++;
      try {
        const res = submitSingleBatchRow_(formId, remappedFields, remappedQuiz, fieldByTitle, quizByTitle);
        const nowIso = new Date().toISOString();
        schedSheet.getRange(i + 2, 10).setValue("completed");
        schedSheet.getRange(i + 2, 15).setValue(res.responseId);
        schedSheet.getRange(i + 2, 16).setValue(res.actualScore === null ? "" : res.actualScore);
        schedSheet.getRange(i + 2, 17).setValue(res.scoreStatus);
        schedSheet.getRange(i + 2, 18).setValue("");
        schedSheet.getRange(i + 2, 19).setValue(nowIso);

        respSheet.appendRow([
          subKey,
          campaignId,
          nowIso,
          formId,
          formTitle,
          formSubIdx,
          res.responseId,
          JSON.stringify(rawFieldMap).slice(0, 500),
          projectedScore === null ? "" : projectedScore,
          res.actualScore === null ? "" : res.actualScore,
          res.scoreStatus,
          "completed",
          ""
        ]);

        appendBatchLog_(ss, campaignId, "success", formId, subKey, "Gửi thành công #" + formSubIdx + " (" + formTitle + "), ResponseID=" + res.responseId);
        succeeded++;
        remainingPending--;
        doneKeys[subKey] = true;
        if (plannedDateLocal) {
          if (!completedFormsByDate[plannedDateLocal]) completedFormsByDate[plannedDateLocal] = {};
          completedFormsByDate[plannedDateLocal][formId] = true;
        }
      } catch (err) {
        const errMsg = err.toString();
        const retries = Number(rows[i][10] || 0) + 1;
        schedSheet.getRange(i + 2, 10).setValue("failed");
        schedSheet.getRange(i + 2, 11).setValue(retries);
        schedSheet.getRange(i + 2, 18).setValue(errMsg);
        respSheet.appendRow([
          subKey,
          campaignId,
          new Date().toISOString(),
          formId,
          formTitle,
          formSubIdx,
          "",
          JSON.stringify(rawFieldMap).slice(0, 500),
          projectedScore === null ? "" : projectedScore,
          "",
          "unknown",
          "failed",
          errMsg
        ]);
        appendBatchLog_(ss, campaignId, "error", formId, subKey, "Lỗi gửi #" + formSubIdx + ": " + errMsg);
        failed++;
        remainingPending--;
      }

      if (processed < maxCount && campCfg && campCfg.cooldownSeconds > 0) {
        Utilities.sleep(Math.min(15000, Number(campCfg.cooldownSeconds) * 1000));
      }
    }

    // Recompute campaign progress counters
    const latestRows = schedSheet.getRange(2, 1, schedSheet.getLastRow() - 1, 10).getValues();
    let totalDone = 0;
    let totalFail = 0;
    let totalLeft = 0;
    for (let j = 0; j < latestRows.length; j++) {
      if (String(latestRows[j][1]) !== String(campaignId)) continue;
      const s = String(latestRows[j][9]);
      if (s === "completed") totalDone++;
      else if (s === "failed") totalFail++;
      else if (s === "pending") totalLeft++;
    }

    campSheet.getRange(campRowIdx, 11).setValue(totalDone);
    campSheet.getRange(campRowIdx, 12).setValue(totalFail);
    campSheet.getRange(campRowIdx, 6).setValue(new Date().toISOString());

    if (totalLeft === 0) {
      const finalStatus = totalDone > 0 ? "completed" : "failed";
      campSheet.getRange(campRowIdx, 3).setValue(finalStatus);
      appendBatchLog_(ss, campaignId, finalStatus === "completed" ? "success" : "error", "", "", "Chiến dịch kết thúc: " + totalDone + " thành công, " + totalFail + " thất bại.");
    }

    return {
      status: "success",
      processed: processed,
      succeeded: succeeded,
      failed: failed,
      remainingPending: totalLeft,
      completedCount: totalDone,
      failedCount: totalFail
    };
  } finally {
    lock.releaseLock();
  }
}

function batchScheduledWorker() {
  const props = PropertiesService.getScriptProperties();
  let list = [];
  try { list = JSON.parse(props.getProperty(BATCH_REGISTRY_PROP_KEY) || "[]"); } catch (e) { list = []; }
  for (let i = 0; i < list.length; i++) {
    try {
      batchRunTick_(list[i], "", 4);
    } catch (e) {}
  }
}

// ============================================================================
// PHẦN 3: ROUTER API doPost() CHO TẤT CẢ TÁC VỤ
// ============================================================================

function jsonOk_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const params = JSON.parse(e.postData.contents);
    const action = params.action;
    const formId = params.formId;

    // --- Các action quản lý Form cũ (bảo toàn 100%) ---
    if (action === "delete_response" && formId && params.responseId) {
      FormApp.openById(formId).deleteResponse(params.responseId);
      return jsonOk_({ status: "success", message: "Đã xóa thành công trong Form!" });
    }
    if (action === "delete_responses" && formId && Array.isArray(params.responseIds)) {
      const targetForm = FormApp.openById(formId);
      let deletedCount = 0;
      const failedIds = [];
      const errors = [];
      for (let i = 0; i < params.responseIds.length; i++) {
        const rid = String(params.responseIds[i] || "").trim();
        if (!rid) continue;
        try {
          targetForm.deleteResponse(rid);
          deletedCount += 1;
        } catch (delErr) {
          failedIds.push(rid);
          if (errors.length < 5) {
            errors.push(delErr.toString());
          }
        }
      }
      return jsonOk_({
        status: failedIds.length === 0 ? "success" : deletedCount > 0 ? "partial" : "error",
        deletedCount: deletedCount,
        failedCount: failedIds.length,
        failedIds: failedIds,
        error: errors.length > 0 ? errors[0] : "",
        errors: errors
      });
    }
    if (action === "delete_all_responses" && formId) {
      FormApp.openById(formId).deleteAllResponses();
      return jsonOk_({ status: "success", message: "Đã xóa toàn bộ phản hồi trong Form thành công!" });
    }
    if (action === "ensure_time_trigger" || action === "exam_ensure_triggers") {
      const triggerInfo = ensureExamTriggers();
      let syncResult = null;
      try {
        syncResult = checkScheduledForms();
      } catch (syncErr) {
        syncResult = { error: syncErr.toString() };
      }
      let statusInfo = null;
      try {
        statusInfo = getTimeTriggerStatus_();
      } catch (statusErr) {
        statusInfo = null;
      }
      return jsonOk_({
        status: "success",
        version: "4.0",
        triggerActive: triggerInfo.active,
        created: triggerInfo.created,
        examTriggerCount: statusInfo ? statusInfo.examTriggerCount : (triggerInfo.active ? 1 : 0),
        batchTriggerCount: statusInfo ? statusInfo.batchTriggerCount : 0,
        triggerError: triggerInfo.error || null,
        syncResult: syncResult,
        message: triggerInfo.active
          ? "Đã kích hoạt bộ đếm giờ chạy ngầm 24/7 (mỗi 1 phút) trên Google Cloud!"
          : "Không thể tự tạo Trigger: " + (triggerInfo.error || "Vui lòng bật thủ công checkScheduledForms.")
      });
    }
    if (action === "get_time_trigger_status") {
      return jsonOk_(getTimeTriggerStatus_());
    }
    if (action === "disable_time_trigger") {
      return jsonOk_(disableTimeTriggers_(params.includeBatch !== false));
    }
    if (action === "toggle_accepting" && formId) {
      const form = FormApp.openById(formId);
      const isAccepting = params.isAccepting === true;
      form.setAcceptingResponses(isAccepting);
      const config = getFolderConfig();
      if (config && config[formId]) {
        config[formId].isAcceptingResponses = isAccepting;
        saveFolderConfig(config);
      }
      const triggerActive = params.ensureTrigger === true ? ensureExamTriggers().active : false;
      return jsonOk_({ status: "success", triggerActive: triggerActive, message: "Cập nhật trạng thái nhận phản hồi: " + isAccepting });
    }
    if (action === "create_linked_docx_form" && params.folderId && params.title) {
      const folder = DriveApp.getFolderById(params.folderId);
      const form = FormApp.create(params.title);
      if (params.description) form.setDescription(params.description);
      const ss = params.sheetId ? SpreadsheetApp.openById(params.sheetId) : SpreadsheetApp.create(params.title + " (Responses)");
      form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
      const formFile = DriveApp.getFileById(form.getId());
      folder.addFile(formFile);
      if (!params.sheetId) {
        const ssFile = DriveApp.getFileById(ss.getId());
        folder.addFile(ssFile);
        try { DriveApp.getRootFolder().removeFile(ssFile); } catch (ex) {}
      }
      try { DriveApp.getRootFolder().removeFile(formFile); } catch (ex) {}
      const questions = params.questions || [];
      let hasQuiz = params.isQuiz === true || questions.some(function(q) { return q.points && q.points > 0; });
      if (hasQuiz) form.setIsQuiz(true);
      if (params.shuffleQuestions === true) form.setShuffleQuestions(true);
      if (params.collectEmail === true) form.setCollectEmail(true);
      questions.forEach(function(q) {
        const correctList = Array.isArray(q.correctAnswers) && q.correctAnswers.length > 0 ? q.correctAnswers : (q.correctAnswer ? [q.correctAnswer] : []);
        let item;
        if (q.type === "SECTION" || q.isSectionHeader) {
          item = form.addPageBreakItem().setTitle(q.title || "Phần mới");
          if (q.description) item.setHelpText(q.description);
        } else if (q.type === "MULTIPLE_CHOICE" || q.type === "CHECKBOX" || q.type === "DROP_DOWN") {
          item = q.type === "MULTIPLE_CHOICE" ? form.addMultipleChoiceItem() : q.type === "CHECKBOX" ? form.addCheckboxItem() : form.addListItem();
          item.setTitle(q.title).setRequired(q.required === true);
          if (q.options && q.options.length > 0) {
            item.setChoices(q.options.map(function(opt) { return item.createChoice(opt, correctList.indexOf(opt) !== -1); }));
          }
          if (hasQuiz && q.points !== undefined && q.points >= 0) item.setPoints(q.points);
        } else if (q.type === "PARAGRAPH") {
          item = form.addParagraphTextItem().setTitle(q.title).setRequired(q.required === true);
          if (hasQuiz && q.points > 0) item.setPoints(q.points);
        } else {
          item = form.addTextItem().setTitle(q.title).setRequired(q.required === true);
          if (hasQuiz && q.points > 0) item.setPoints(q.points);
        }
      });
      return jsonOk_({ status: "success", formId: form.getId(), sheetId: ss.getId(), responderUri: form.getPublishedUrl() });
    }

    // --- Các action THI TRỰC TUYẾN (v3.0) ---
    if (action === "exam_create") return jsonOk_(createExam(params));
    if (action === "exam_update") return jsonOk_(updateExamConfig(params));
    if (action === "exam_status") return jsonOk_(getExamStatus(params.examId, params.spreadsheetId));
    if (action === "exam_start") return jsonOk_(startExam(params.examId, params.spreadsheetId));
    if (action === "exam_pause") return jsonOk_(pauseExam(params.examId, params.spreadsheetId));
    if (action === "exam_resume") return jsonOk_(resumeExam(params.examId, params.spreadsheetId));
    if (action === "exam_end") return jsonOk_(endExam(params.examId, params.spreadsheetId, params.options || {}));
    if (action === "exam_close_now") return jsonOk_(closeExamForm(params.examId, params.spreadsheetId));
    if (action === "exam_list") {
      const ss = getExamSpreadsheet_(params.spreadsheetId);
      const rows = readSheetObjects_(ss.getSheetByName(EXAM_TABS.CONFIG));
      return jsonOk_({ status: "success", exams: rows.map(function(r) { try { return JSON.parse(r.ConfigJSON || "{}"); } catch (e) { return r; } }) });
    }
    if (action === "exam_dashboard") {
      const ss = getExamSpreadsheet_(params.spreadsheetId);
      const found = findExamConfigRow_(params.spreadsheetId, params.examId);
      const calc = calculateExamResults(params.examId, params.spreadsheetId);
      const participants = getActiveParticipants(params.examId, params.spreadsheetId);
      const logs = readSheetObjects_(ss.getSheetByName(EXAM_TABS.LOGS)).filter(function(r) { return String(r.ExamID) === String(params.examId); });
      return jsonOk_({ status: "success", exam: found ? found.config : null, participants: participants, results: calc.results, ranking: calc.ranking, logs: logs, serverTime: new Date().toISOString() });
    }
    if (action === "exam_ranking") {
      const calc = calculateExamResults(params.examId, params.spreadsheetId);
      return jsonOk_({ status: "success", ranking: calc.ranking, top3: calc.ranking.slice(0, 3) });
    }
    if (action === "exam_results") {
      const calc = calculateExamResults(params.examId, params.spreadsheetId);
      return jsonOk_({ status: "success", results: calc.results });
    }
    if (action === "exam_report") {
      const report = generateExamReport(params.examId, params.spreadsheetId, params.aiAnalysis || null);
      let emailRes = null;
      if (params.sendEmail === true) {
        emailRes = sendFinalExamReport(params.examId, params.spreadsheetId, report.reportId);
      }
      return jsonOk_({ status: "success", report: report, email: emailRes });
    }
    if (action === "exam_report_retry") {
      return jsonOk_(retryFailedReport(params.examId, params.spreadsheetId, params.reportId));
    }
    if (action === "exam_register_participant") {
      return jsonOk_(registerExamParticipant(params));
    }
    if (action === "exam_heartbeat") {
      return jsonOk_(updateParticipantHeartbeat(params));
    }

    // --- Các action Batch Form Automation (v4.0) ---
    if (action === "batch_init_sheets") {
      initBatchSheets_(params.spreadsheetId);
      registerBatchSpreadsheet_(params.spreadsheetId);
      return jsonOk_({ status: "success" });
    }
    if (action === "batch_ensure_trigger") {
      const trig = ensureBatchTimeTrigger_();
      return jsonOk_({ status: "success", triggerActive: trig.triggerActive, created: trig.created, message: trig.message || "" });
    }
    if (action === "batch_start") {
      const res = setBatchCampaignStatus_(params.spreadsheetId, params.campaignId, "running", "Bắt đầu chạy chiến dịch tự động điền nhiều biểu mẫu.");
      const trig = ensureBatchTimeTrigger_();
      return jsonOk_({ status: "success", campaignStatus: res.campaignStatus, triggerActive: trig.triggerActive });
    }
    if (action === "batch_pause") {
      return jsonOk_(setBatchCampaignStatus_(params.spreadsheetId, params.campaignId, "paused", "Tạm dừng chiến dịch."));
    }
    if (action === "batch_resume") {
      const res = setBatchCampaignStatus_(params.spreadsheetId, params.campaignId, "running", "Tiếp tục chạy chiến dịch.");
      ensureBatchTimeTrigger_();
      return jsonOk_(res);
    }
    if (action === "batch_stop") {
      return jsonOk_(setBatchCampaignStatus_(params.spreadsheetId, params.campaignId, "stopped", "Dừng chiến dịch theo yêu cầu quản trị viên."));
    }
    if (action === "batch_retry_failed") {
      return jsonOk_(retryBatchFailed_(params.spreadsheetId, params.campaignId));
    }
    if (action === "batch_run_tick") {
      return jsonOk_(batchRunTick_(params.spreadsheetId, params.campaignId, params.maxItemsPerTick || 3));
    }

    return jsonOk_({ status: "error", error: "Action không được hỗ trợ: " + action });
  } catch (err) {
    return jsonOk_({ status: "error", error: err.toString() });
  }
}
`;
}
