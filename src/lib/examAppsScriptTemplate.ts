/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Generates the unified Google Apps Script v3.0 code containing:
 *  - Original MEDFORM OS Form Manager automation (100% preserved)
 *  - Complete Online Exam Mode automation engine (24/7 triggers, FormApp control,
 *    6-sheet structured storage, LockService, deduplication, Gmail TOP 3 alerts,
 *    PDF report generation & Drive archival, and full doPost API router).
 */
export function buildUnifiedAppsScriptCode(folderId: string, folderName: string): string {
  const safeFolderId = (folderId || '').replace(/"/g, '\\"');
  const safeFolderName = (folderName || 'MEDFORM OS').replace(/"/g, '\\"');

  return `/**
 * ============================================================================
 * MEDFORM OS v3.0 - QUẢN LÝ BIỂU MẪU & HỆ THỐNG THI TRỰC TUYẾN 24/7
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
      const whitelist = settings.emailWhitelist.split(",").map(function(item) { return item.trim().toLowerCase(); });
      let isAllowed = false;
      if (respondentEmail) {
        for (let i = 0; i < whitelist.length; i++) {
          const rule = whitelist[i];
          if (rule.startsWith("@") && respondentEmail.toLowerCase().endsWith(rule)) {
            isAllowed = true;
            break;
          } else if (respondentEmail.toLowerCase() === rule) {
            isAllowed = true;
            break;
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
    if (action === "delete_all_responses" && formId) {
      FormApp.openById(formId).deleteAllResponses();
      return jsonOk_({ status: "success", message: "Đã xóa toàn bộ phản hồi trong Form thành công!" });
    }
    if (action === "ensure_time_trigger" || action === "exam_ensure_triggers") {
      const triggerInfo = ensureExamTriggers();
      const syncResult = checkScheduledForms();
      return jsonOk_({
        status: "success",
        version: "3.0",
        triggerActive: triggerInfo.active,
        created: triggerInfo.created,
        triggerError: triggerInfo.error || null,
        syncResult: syncResult,
        message: triggerInfo.active
          ? "Đã kích hoạt bộ đếm giờ chạy ngầm 24/7 (mỗi 1 phút) trên Google Cloud!"
          : "Không thể tự tạo Trigger: " + (triggerInfo.error || "Vui lòng bật thủ công checkScheduledForms.")
      });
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

    return jsonOk_({ status: "error", error: "Action không được hỗ trợ: " + action });
  } catch (err) {
    return jsonOk_({ status: "error", error: err.toString() });
  }
}
`;
}
