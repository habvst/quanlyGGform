/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Clipboard, Check, HelpCircle, Activity, FileCode, Calendar, Globe, Save, AlertCircle, Loader2, Clock, Zap } from 'lucide-react';
import { copyTextSafely } from '../lib/clipboard';

interface AppsScriptGuideProps {
  folderId: string;
  folderName: string;
  globalAppsScriptUrl: string;
  setGlobalAppsScriptUrl: (url: string) => void;
  onSaveGlobalAppsScript: () => void;
  isSavingGlobalAppsScript: boolean;
}

export default function AppsScriptGuide({ 
  folderId, 
  folderName,
  globalAppsScriptUrl,
  setGlobalAppsScriptUrl,
  onSaveGlobalAppsScript,
  isSavingGlobalAppsScript
}: AppsScriptGuideProps) {
  const [copied, setCopied] = useState(false);
  const [isTestingTrigger, setIsTestingTrigger] = useState(false);
  const [triggerStatus, setTriggerStatus] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  // Generate perfect robust Apps Script code configured with folderId
  const appsScriptCode = `/**
 * GOOGLE FORMS MANAGER - REAL-TIME AUTOMATION & SECURITY ENGINE 
 * Thư mục liên kết: "${folderName}"
 * ID thư mục: "${folderId}"
 */

const FOLDER_ID = "${folderId}";
const CONFIG_FILE_NAME = ".gform_manager_settings.json";

/**
 * Trigger tự động chạy mỗi khi có phản hồi mới từ Google Forms
 */
function onFormSubmitTrigger(e) {
  try {
    const sheet = e ? e.range.getSheet() : SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    const formUrl = sheet.getFormUrl();
    if (!formUrl) {
      Logger.log("Không tìm thấy Google Form liên kết với trang tính: " + sheet.getName());
      return;
    }
    const form = FormApp.openByUrl(formUrl);
    const formId = form.getId();
    
    // 1. Đọc tệp cấu hình từ thư mục Google Drive
    const config = getFolderConfig();
    if (!config || !config[formId]) {
      Logger.log("Không tìm thấy cấu hình cho Form ID: " + formId);
      return;
    }
    
    const settings = config[formId];
    const responses = form.getResponses();
    const lastResponse = responses[responses.length - 1];
    
    if (!lastResponse) return;
    
    const responseId = lastResponse.getId();
    const respondentEmail = lastResponse.getRespondentEmail() || "";
    const timestamp = lastResponse.getTimestamp();
    
    // 2. Kiểm tra danh sách Whitelist Email / Domain
    if (settings.enableEmailWhitelist && settings.emailWhitelist) {
      const whitelist = settings.emailWhitelist.split(",").map(item => item.trim().toLowerCase());
      let isAllowed = false;
      
      if (respondentEmail) {
        for (let rule of whitelist) {
          if (rule.startsWith("@") && respondentEmail.endsWith(rule)) {
            isAllowed = true;
            break;
          } else if (respondentEmail === rule) {
            isAllowed = true;
            break;
          }
        }
      }
      
      if (!isAllowed) {
        // Xóa phản hồi không thuộc whitelist tận gốc
        deleteResponseFromFormAndSheet(form, sheet, responseId, e);
        sendAlertEmail(respondentEmail || "Ẩn danh", "Từ chối do tài khoản không thuộc danh sách được quyền phản hồi.");
        return;
      }
    }
    
    // 3. Kiểm tra Giới hạn số lượng phản hồi tối đa (Max Responses)
    if (settings.enableMaxResponses) {
      const maxRes = Number(settings.maxResponses);
      const currentCount = responses.length;
      
      if (currentCount >= maxRes) {
        // Tắt nhận phản hồi của form
        form.setAcceptingResponses(false);
        sendAlertEmail("Hệ thống", "Form đã tự động ĐÓNG vì chạm ngưỡng số lượng phản hồi tối đa: " + maxRes);
        
        if (currentCount > maxRes) {
          // Xóa phản hồi vượt luồng
          deleteResponseFromFormAndSheet(form, sheet, responseId, e);
          return;
        }
      }
    }
    
    // 4. Kiểm tra giới hạn Thời gian Nhận phản hồi (Cấu hình tự động đồng bộ thời hạn theo múi giờ chuẩn UTC)
    if (settings.enableTimeLimit) {
      const now = new Date();
      const startTime = parseScheduleDate(settings.startTime, settings.startTimeIso);
      const endTime = parseScheduleDate(settings.endTime, settings.endTimeIso);
      
      let expired = false;
      let notStarted = false;
      
      if (startTime && now < startTime) {
        notStarted = true;
      }
      if (endTime && now > endTime) {
        expired = true;
      }
      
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
    
    // Gửi thông báo email thời gian thực cho Admin khi một biểu mẫu được nộp thành công
    sendNewResponseNotification(form.getTitle(), respondentEmail || "Ẩn danh", timestamp);
    
  } catch (error) {
    Logger.log("Lỗi xử lý onFormSubmit: " + error.toString());
  }
}

/**
 * Chuyển đổi chuỗi ngày giờ cấu hình sang đối tượng Date chuẩn giờ Việt Nam (ưu tiên ISO UTC; nếu chuỗi thiếu múi giờ thì gắn +07:00)
 */
function parseScheduleDate(localStr, isoStr) {
  if (isoStr) {
    const dIso = new Date(isoStr);
    if (!isNaN(dIso.getTime())) return dIso;
  }
  if (!localStr) return null;
  const trimmed = String(localStr).trim();
  if (/(Z|[+-]\d{2}:\d{2})$/i.test(trimmed)) {
    const d = new Date(trimmed);
    return isNaN(d.getTime()) ? null : d;
  }
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? trimmed + ":00+07:00"
    : trimmed + "+07:00";
  const parsed = new Date(normalized);
  return isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Định dạng thời gian hiển thị chuẩn Giờ Việt Nam (Asia/Ho_Chi_Minh, UTC+7)
 */
function formatVietnamTime(dateInput) {
  try {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (isNaN(d.getTime())) return String(dateInput || "");
    return Utilities.formatDate(d, "Asia/Ho_Chi_Minh", "HH:mm 'ngày' dd/MM/yyyy") + " (Giờ VN UTC+7)";
  } catch (e) {
    return String(dateInput || "");
  }
}

/**
 * Trigger chạy ngầm 24/7 mỗi phút trên máy chủ Google Cloud (hoạt động kể cả khi tắt app/máy tính)
 */
function checkScheduledForms() {
  const result = { checked: 0, updated: 0 };
  try {
    const config = getFolderConfig();
    if (!config) return result;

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
              sendAlertEmail(
                "Hệ thống hẹn giờ 24/7",
                "Biểu mẫu \\"" + form.getTitle() + "\\" đã tự động ĐÓNG đúng thời hạn kết thúc (" + formatVietnamTime(endTime) + ")."
              );
            }
          }

          config[formId].isAcceptingResponses = shouldAccept;
          hasConfigChanges = true;
        } catch (formErr) {
          Logger.log("Không thể cập nhật trạng thái hẹn giờ cho Form " + formId + ": " + formErr.toString());
        }
      }
    }

    if (hasConfigChanges) {
      saveFolderConfig(config);
    }
  } catch (err) {
    Logger.log("Lỗi chạy ngầm checkScheduledForms: " + err.toString());
  }
  return result;
}

/**
 * Tự động đăng ký bộ đếm giờ chạy ngầm mỗi 1 phút trên Google Cloud
 */
function ensureTimeScheduleTrigger() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    const matching = triggers.filter(function(t) {
      return t.getHandlerFunction() === "checkScheduledForms";
    });

    if (matching.length > 1) {
      for (let i = 1; i < matching.length; i++) {
        ScriptApp.deleteTrigger(matching[i]);
      }
    }

    if (matching.length === 0) {
      ScriptApp.newTrigger("checkScheduledForms")
        .timeBased()
        .everyMinutes(1)
        .create();
      return { active: true, created: true };
    }

    return { active: true, created: false };
  } catch (err) {
    Logger.log("Không thể đăng ký time trigger: " + err.toString());
    return { active: false, created: false, error: err.toString() };
  }
}

/**
 * Đọc File Cấu Hình .gform_manager_settings.json trên Google Drive
 */
function getFolderConfig() {
  try {
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const files = folder.getFilesByName(CONFIG_FILE_NAME);
    if (files.hasNext()) {
      const file = files.next();
      const content = file.getBlob().getDataAsString("UTF-8");
      return JSON.parse(content);
    }
  } catch (e) {
    Logger.log("Lỗi đọc file cấu hình: " + e.toString());
  }
  return null;
}

/**
 * Ghi cập nhật File Cấu Hình .gform_manager_settings.json trên Google Drive
 */
function saveFolderConfig(config) {
  try {
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const files = folder.getFilesByName(CONFIG_FILE_NAME);
    const jsonStr = JSON.stringify(config, null, 2);
    if (files.hasNext()) {
      const file = files.next();
      file.setContent(jsonStr);
    } else {
      folder.createFile(CONFIG_FILE_NAME, jsonStr, MimeType.PLAIN_TEXT);
    }
  } catch (e) {
    Logger.log("Lỗi ghi file cấu hình: " + e.toString());
  }
}

/**
 * Xóa phản hồi tận gốc khỏi biểu mẫu Form và dòng tương ứng trong trang tính Google Sheets
 */
function deleteResponseFromFormAndSheet(form, sheet, responseId, e) {
  try {
    // 1. Xóa phản hồi trên Google Form
    form.deleteResponse(responseId);
    Logger.log("Đã xóa phản hồi " + responseId + " trên Google Form");
    
    // 2. Tìm và xóa dòng trên Spreadsheet
    if (e && e.range) {
      const rowNum = e.range.getRow();
      sheet.deleteRow(rowNum);
      Logger.log("Đã xóa dòng " + rowNum + " khớp với sự kiện kích hoạt");
    } else {
      const data = sheet.getDataRange().getValues();
      for (let i = data.length - 1; i >= 1; i--) {
        // Đoán xem dòng nào khớp: dòng vừa thêm thường là dòng cuối cùng
        if (i === data.length - 1) {
          sheet.deleteRow(i + 1);
          Logger.log("Đã xóa dòng cuối cùng vừa thêm khỏi Google Sheet do thiếu tham số e");
          break;
        }
      }
    }
  } catch (e) {
    Logger.log("Lỗi khi thực hiện xóa triệt để: " + e.toString());
  }
}

/**
 * Gửi email thông báo cho Admin khi có phản hồi mới hợp lệ
 */
function sendNewResponseNotification(formTitle, email, timestamp) {
  const adminEmail = Session.getActiveUser().getEmail();
  const subject = "📝 [Google Forms Manager] Phản hồi mới từ Form: " + formTitle;
  const body = "Xin chào,\\n\\nBiểu mẫu \\"" + formTitle + "\\" vừa nhận được câu trả lời mới hợp lệ.\\n\\n" +
               "- Người nộp: " + email + "\\n" +
               "- Thời gian: " + formatVietnamTime(timestamp) + "\\n\\n" +
               "Xem phản hồi chi tiết tại bảng điều khiển của bạn.\\nTrân trọng!";
  
  if (adminEmail) {
    GmailApp.sendEmail(adminEmail, subject, body);
  }
}

/**
 * Gửi thông báo Gmail cảnh báo quy tắc vi phạm
 */
function sendAlertEmail(recipient, reason) {
  const adminEmail = Session.getActiveUser().getEmail();
  const subject = "⚠️ [Google Forms Manager] Cập nhật / Vi phạm cài đặt";
  const body = "Xin chào,\\n\\nHệ thống đã phát hiện hoạt động nộp biểu mẫu không hợp lệ hoặc kích hoạt đóng tự động:\\n\\n" +
               "- Người gửi/Đối tượng: " + recipient + "\\n" +
               "- Lý do hành động: " + reason + "\\n" +
               "- Biện pháp: Dữ liệu phản hồi đó đã bị tự động hủy bỏ và xóa sạch khỏi biểu mẫu để đảm bảo sự nhất quán.\\n\\n" +
               "Xin hãy kiểm tra bảng điều khiển để cập nhật thông tin cài đặt mới nhất.\\nTrân trọng!";
  
  if (adminEmail) {
    GmailApp.sendEmail(adminEmail, subject, body);
  }
}

/**
 * API Web Service hỗ trợ giao diện Web quản lý Google Forms từ xa
 */
function doPost(e) {
  try {
    const params = JSON.parse(e.postData.contents);
    const action = params.action;
    const formId = params.formId;
    
    if (action === "delete_response" && formId && params.responseId) {
      const form = FormApp.openById(formId);
      form.deleteResponse(params.responseId);
      
      return ContentService.createTextOutput(JSON.stringify({ status: "success", message: "Đã xóa thành công trong Form!" }))
                           .setMimeType(ContentService.MimeType.JSON);
    }
    
    if (action === "delete_all_responses" && formId) {
      const form = FormApp.openById(formId);
      form.deleteAllResponses();
      
      return ContentService.createTextOutput(JSON.stringify({ status: "success", message: "Đã xóa toàn bộ phản hồi trong Form thành công!" }))
                           .setMimeType(ContentService.MimeType.JSON);
    }
    
    if (action === "ensure_time_trigger") {
      const triggerInfo = ensureTimeScheduleTrigger();
      const syncResult = checkScheduledForms();
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        version: "2.1",
        triggerActive: triggerInfo.active,
        created: triggerInfo.created,
        triggerError: triggerInfo.error || null,
        syncResult: syncResult,
        message: triggerInfo.active
          ? "Đã kích hoạt bộ đếm giờ chạy ngầm 24/7 (mỗi 1 phút) trên Google Cloud!"
          : "Không thể tự tạo Trigger: " + (triggerInfo.error || "Vui lòng bật thủ công checkScheduledForms.")
      })).setMimeType(ContentService.MimeType.JSON);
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

      let triggerActive = false;
      if (params.ensureTrigger === true) {
        const triggerInfo = ensureTimeScheduleTrigger();
        triggerActive = triggerInfo.active;
      }

      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        triggerActive: triggerActive,
        message: "Cập nhật trạng thái nhận phản hồi: " + isAccepting
      })).setMimeType(ContentService.MimeType.JSON);
    }
    
    if (action === "create_linked_docx_form" && params.folderId && params.title) {
      const folder = DriveApp.getFolderById(params.folderId);
      
      // 1. Tạo Google Form mới
      const form = FormApp.create(params.title);
      if (params.description) {
        form.setDescription(params.description);
      }
      
      // 2. Tìm hoặc Tạo Google Sheet để nhận câu trả lời
      var ss;
      var isNewSheet = true;
      if (params.sheetId) {
        ss = SpreadsheetApp.openById(params.sheetId);
        isNewSheet = false;
      } else {
        ss = SpreadsheetApp.create(params.title + " (Responses)");
      }
      
      // 3. Liên kết Form trực tiếp vào tệp Sheet đồng bộ
      form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
      
      // 4. Di chuyển các tệp tin mới tạo vào thư mục đã cấu hình
      const formFile = DriveApp.getFileById(form.getId());
      folder.addFile(formFile);
      
      if (isNewSheet) {
        const ssFile = DriveApp.getFileById(ss.getId());
        folder.addFile(ssFile);
        
        // Xóa liên kết tạm của Sheet tại Root Drive
        try {
          DriveApp.getRootFolder().removeFile(ssFile);
        } catch (ex) {}
      }
      
      // Xóa liên kết tạm của Form tại Root Drive
      try {
        DriveApp.getRootFolder().removeFile(formFile);
      } catch (ex) {}
      
      // 5. Thêm tất cả câu hỏi & phần (Section) bóc tách vào Form
      const questions = params.questions || [];
      var hasQuiz = params.isQuiz === true;
      if (!hasQuiz) {
        for (var i = 0; i < questions.length; i++) {
          if (questions[i].points && questions[i].points > 0) {
            hasQuiz = true;
            break;
          }
        }
      }
      if (hasQuiz) {
        form.setIsQuiz(true);
      }
      if (params.shuffleQuestions === true) {
        form.setShuffleQuestions(true);
      }
      if (params.collectEmail === true) {
        form.setCollectEmail(true);
      }

      for (var i = 0; i < questions.length; i++) {
        var q = questions[i];
        var correctList = Array.isArray(q.correctAnswers) && q.correctAnswers.length > 0
          ? q.correctAnswers
          : (q.correctAnswer ? [q.correctAnswer] : []);
        var item;
        if (q.type === "SECTION" || q.isSectionHeader) {
          item = form.addPageBreakItem();
          item.setTitle(q.title || "Phần mới");
          if (q.description) {
            item.setHelpText(q.description);
          }
        } else if (q.type === "MULTIPLE_CHOICE") {
          item = form.addMultipleChoiceItem();
          item.setTitle(q.title);
          if (q.options && q.options.length > 0) {
            item.setChoices(q.options.map(function(opt) {
              var isCorrect = correctList.indexOf(opt) !== -1;
              return item.createChoice(opt, isCorrect);
            }));
          }
          item.setRequired(q.required === true);
          if (hasQuiz && q.points !== undefined && q.points >= 0) {
            item.setPoints(q.points);
          }
          if (hasQuiz && q.explanation) {
            var fbMc = FormApp.createFeedback().setText(q.explanation).build();
            item.setFeedbackForCorrect(fbMc);
            item.setFeedbackForIncorrect(fbMc);
          }
        } else if (q.type === "CHECKBOX") {
          item = form.addCheckboxItem();
          item.setTitle(q.title);
          if (q.options && q.options.length > 0) {
            item.setChoices(q.options.map(function(opt) {
              var isCorrect = correctList.indexOf(opt) !== -1;
              return item.createChoice(opt, isCorrect);
            }));
          }
          item.setRequired(q.required === true);
          if (hasQuiz && q.points !== undefined && q.points >= 0) {
            item.setPoints(q.points);
          }
          if (hasQuiz && q.explanation) {
            var fbCb = FormApp.createFeedback().setText(q.explanation).build();
            item.setFeedbackForCorrect(fbCb);
            item.setFeedbackForIncorrect(fbCb);
          }
        } else if (q.type === "DROP_DOWN") {
          item = form.addListItem();
          item.setTitle(q.title);
          if (q.options && q.options.length > 0) {
            item.setChoices(q.options.map(function(opt) {
              var isCorrect = correctList.indexOf(opt) !== -1;
              return item.createChoice(opt, isCorrect);
            }));
          }
          item.setRequired(q.required === true);
          if (hasQuiz && q.points !== undefined && q.points >= 0) {
            item.setPoints(q.points);
          }
        } else if (q.type === "PARAGRAPH") {
          item = form.addParagraphTextItem();
          item.setTitle(q.title);
          item.setRequired(q.required === true);
          if (hasQuiz && q.points && q.points > 0) {
            item.setPoints(q.points);
          }
        } else {
          item = form.addTextItem();
          item.setTitle(q.title);
          item.setRequired(q.required === true);
          if (hasQuiz && q.points && q.points > 0) {
            item.setPoints(q.points);
          }
        }
      }
      
      return ContentService.createTextOutput(JSON.stringify({ 
        status: "success", 
        formId: form.getId(), 
        sheetId: ss.getId(),
        responderUri: form.getPublishedUrl()
      })).setMimeType(ContentService.MimeType.JSON);
    }
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: "error", error: err.toString() }))
                         .setMimeType(ContentService.MimeType.JSON);
  }
}
`;

  const copyToClipboard = async () => {
    const ok = await copyTextSafely(appsScriptCode);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleVerifyAndEnableCloudTrigger = async () => {
    if (!globalAppsScriptUrl || isTestingTrigger) return;
    setIsTestingTrigger(true);
    setTriggerStatus(null);
    try {
      const res = await fetch('/api/apps-script-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: globalAppsScriptUrl.trim(),
          payload: { action: 'ensure_time_trigger' },
        }),
      });
      const data = await res.json();
      if (data?.status === 'success' && data?.triggerActive) {
        setTriggerStatus({
          type: 'success',
          text: data.created
            ? 'Đã kích hoạt mới bộ đếm giờ chạy ngầm 24/7 trên Google Cloud! Lịch đóng/mở biểu mẫu sẽ chạy chính xác mỗi phút ngay cả khi tắt ứng dụng và máy tính.'
            : 'Bộ đếm giờ chạy ngầm 24/7 trên Google Cloud đang hoạt động bình thường (kiểm tra tự động mỗi 1 phút).',
        });
      } else if (data?.status === 'success' && data?.triggerActive === false) {
        setTriggerStatus({
          type: 'warning',
          text: data?.message || 'Web App đã phản hồi nhưng chưa cấp quyền tạo Trigger tự động. Hãy bật Trigger thủ công cho hàm checkScheduledForms theo Bước 3.',
        });
      } else {
        setTriggerStatus({
          type: 'warning',
          text: 'Apps Script hiện tại là phiên bản cũ (chưa có hàm checkScheduledForms). Vui lòng sao chép lại mã mới bên dưới, dán vào Apps Script và chọn "Triển khai mới (New deployment)".',
        });
      }
    } catch (err: any) {
      setTriggerStatus({
        type: 'error',
        text: `Không thể kết nối tới Web App Apps Script: ${err?.message || 'Vui lòng kiểm tra lại URL và quyền truy cập Anyone.'}`,
      });
    } finally {
      setIsTestingTrigger(false);
    }
  };

  return (
    <div id="apps-script-guide" className="bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] overflow-hidden mb-8 text-left">
      {/* Header Banner */}
      <div className="bg-[#101B2D] border-b border-slate-800 px-5 sm:px-6 py-5 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="p-2.5 bg-[#0F766E]/25 border border-[#14B8A6]/30 rounded-xl text-[#14B8A6] shrink-0">
            <Activity className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-base sm:text-lg text-white leading-snug">
              Đồng bộ tự động Google Apps Script
            </h3>
            <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
              Kết nối Web App để đồng bộ xóa phản hồi trên Google Form gốc và kích hoạt hẹn giờ đóng/mở 24/7 trên Google Cloud
            </p>
          </div>
        </div>
        <div className="shrink-0 self-start sm:self-center">
          {globalAppsScriptUrl ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <Check className="h-3.5 w-3.5" />
              <span>Đã kết nối Web App</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
              <AlertCircle className="h-3.5 w-3.5" />
              <span>Chưa liên kết Web App</span>
            </span>
          )}
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-6">
        {/* Global Apps Script Connection Section */}
        <div className="bg-[#F8FAFC] border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start gap-3 text-left">
            <div className="p-2.5 bg-[#F0FDFA] text-[#0F766E] rounded-xl border border-[#CCFBF1] shrink-0">
              <Globe className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h4 className="font-display font-bold text-sm text-[#172B3A]">
                Liên kết địa chỉ Google Apps Script Web App
              </h4>
              <p className="text-xs text-[#64748B] mt-1 max-w-3xl leading-relaxed">
                Dán URL <strong className="font-semibold text-[#172B3A]">Web App (/exec)</strong> sau khi triển khai trong Apps Script. Địa chỉ này áp dụng chung cho toàn bộ biểu mẫu trong thư mục <strong className="text-[#0F766E]">{folderName}</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
            <div className="flex-1 min-w-0">
              <input
                type="url"
                placeholder="https://script.google.com/macros/s/.../exec"
                value={globalAppsScriptUrl}
                onChange={(e) => setGlobalAppsScriptUrl(e.target.value)}
                className="w-full min-h-[44px] text-xs sm:text-sm border border-slate-200 rounded-xl px-4 py-2.5 bg-white focus:border-[#0F766E] outline-none transition-colors text-[#172B3A] font-medium font-mono"
              />
            </div>
            <button
              type="button"
              onClick={onSaveGlobalAppsScript}
              disabled={isSavingGlobalAppsScript}
              className="min-h-[44px] md:w-44 shrink-0 flex items-center justify-center gap-2 bg-[#0F766E] hover:bg-[#0D5E58] disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer shadow-sm"
            >
              {isSavingGlobalAppsScript ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Đang lưu...</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  <span>Lưu liên kết</span>
                </>
              )}
            </button>
          </div>

          {!globalAppsScriptUrl ? (
            <div className="flex items-start gap-2.5 text-xs text-amber-800 bg-amber-50 rounded-xl border border-amber-200 p-3.5">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <p className="leading-relaxed">
                Chưa có liên kết Apps Script Web App chung. Khi chưa kết nối, tính năng <strong className="font-semibold">hẹn giờ đóng/mở Form chỉ chạy khi trình duyệt mở</strong> và thao tác xóa phản hồi chỉ thực hiện trên Google Sheets.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-800 bg-emerald-50/70 rounded-xl border border-emerald-200 p-3.5">
                <div className="flex items-start gap-2.5">
                  <Check className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                  <p className="leading-relaxed">
                    Đã liên kết Web App. Sau khi dán mã mới và chọn <strong className="font-semibold">Triển khai mới (New deployment)</strong>, hãy nhấn nút bên cạnh để kích hoạt bộ đếm giờ chạy ngầm 24/7 trên Google Cloud.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleVerifyAndEnableCloudTrigger}
                  disabled={isTestingTrigger}
                  className="min-h-[40px] shrink-0 inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 text-white px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  {isTestingTrigger ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Đang kích hoạt...</span>
                    </>
                  ) : (
                    <>
                      <Clock className="h-3.5 w-3.5" />
                      <span>Kích hoạt hẹn giờ 24/7</span>
                    </>
                  )}
                </button>
              </div>

              {triggerStatus && (
                <div
                  className={`flex items-start gap-2.5 text-xs rounded-xl border p-3.5 ${
                    triggerStatus.type === 'success'
                      ? 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]'
                      : triggerStatus.type === 'warning'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-red-50 text-red-700 border-red-200'
                  }`}
                >
                  {triggerStatus.type === 'success' ? (
                    <Zap className="h-4 w-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  )}
                  <p className="leading-relaxed font-medium">{triggerStatus.text}</p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Instructions Column */}
          <div className="lg:col-span-5 space-y-4">
            <h4 className="font-display font-bold text-sm text-[#172B3A] flex items-center gap-2">
              <FileCode className="h-4.5 w-4.5 text-[#0F766E]" />
              <span>Quy trình cài đặt 3 bước</span>
            </h4>

            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <span className="flex items-center justify-center font-mono tabular-nums font-bold text-xs bg-slate-100 text-[#172B3A] h-7 w-7 rounded-lg shrink-0 border border-slate-200">
                  01
                </span>
                <p className="text-[#64748B] text-xs leading-relaxed pt-0.5">
                  Mở tệp <strong className="text-[#172B3A] font-semibold">Google Sheets</strong> chứa dữ liệu trả lời của biểu mẫu, chọn <strong className="text-[#172B3A] font-semibold">Tiện ích mở rộng &rarr; Apps Script</strong>.
                </p>
              </div>

              <div className="flex items-start gap-3">
                <span className="flex items-center justify-center font-mono tabular-nums font-bold text-xs bg-slate-100 text-[#172B3A] h-7 w-7 rounded-lg shrink-0 border border-slate-200">
                  02
                </span>
                <p className="text-[#64748B] text-xs leading-relaxed pt-0.5">
                  Xóa mã mặc định, <strong className="text-[#0F766E] font-semibold">dán đoạn mã bên phải</strong> vào và nhấn <kbd className="bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold text-[#172B3A]">Ctrl + S</kbd>. Sau đó chọn <strong className="text-[#172B3A] font-semibold">Triển khai &rarr; Triển khai mới (Web App, quyền truy cập: Anyone)</strong> và dán URL vào ô phía trên.
                </p>
              </div>

              <div className="flex items-start gap-3">
                <span className="flex items-center justify-center font-mono tabular-nums font-bold text-xs bg-[#0F766E] text-white h-7 w-7 rounded-lg shrink-0">
                  03
                </span>
                <div className="text-[#64748B] text-xs leading-relaxed pt-0.5 space-y-1.5">
                  <p className="font-semibold text-[#172B3A]">
                    Bật bộ kích hoạt theo dõi &amp; Hẹn giờ 24/7:
                  </p>
                  <ul className="list-disc pl-4 space-y-1">
                    <li>
                      Nhấn nút <strong className="text-emerald-700">"Kích hoạt hẹn giờ 24/7"</strong> ở trên để tự đăng ký hàm <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">checkScheduledForms</code> chạy mỗi phút trên Google Cloud.
                    </li>
                    <li>
                      Để lọc phản hồi tức thì khi nộp bài, vào mục <strong className="text-[#2563EB]">Trình kích hoạt (Triggers)</strong> &rarr; Thêm cho hàm <code className="font-mono text-[11px] text-[#172B3A] bg-slate-100 px-1 rounded">onFormSubmitTrigger</code> (Sự kiện: Khi gửi biểu mẫu).
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            <div className="bg-[#F0FDFA] rounded-xl border border-[#CCFBF1] p-4">
              <div className="flex gap-2.5 items-start">
                <HelpCircle className="h-4.5 w-4.5 text-[#0F766E] shrink-0 mt-0.5" />
                <div>
                  <h5 className="text-xs font-bold text-[#0F766E]">Chạy ngầm 24/7 trên Google Cloud (Giờ VN UTC+7)</h5>
                  <p className="text-[#172B3A]/80 text-xs leading-relaxed mt-1">
                    Nhờ mã UTC ISO chuẩn múi giờ và hàm <code className="font-mono bg-white px-1 rounded text-[11px]">checkScheduledForms</code>, biểu mẫu tự động mở và đóng đúng giờ Việt Nam ngay cả khi bạn tắt ứng dụng hoặc máy tính.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Code Viewer Column */}
          <div className="lg:col-span-7 min-w-0 flex flex-col h-[420px] sm:h-[460px] border border-slate-200 rounded-2xl overflow-hidden shadow-sm bg-[#101B2D]">
            <div className="bg-[#0B1320] px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0 select-none">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-red-400/80 shrink-0" />
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80 shrink-0" />
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80 shrink-0" />
                <span className="text-xs font-mono text-slate-300 pl-1.5 truncate">
                  {folderName
                    ? `medform_${folderName.toLowerCase().replace(/[^a-z0-9]/g, '_') || 'script'}.gs`
                    : 'medform_script.gs'}
                </span>
              </div>
              <button
                type="button"
                onClick={copyToClipboard}
                className="min-h-[36px] flex items-center gap-1.5 px-3 py-1.5 bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                    <span>Đã sao chép</span>
                  </>
                ) : (
                  <>
                    <Clipboard className="h-3.5 w-3.5" />
                    <span>Sao chép mã</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 text-xs font-mono overflow-auto select-all leading-relaxed flex-1 text-left bg-[#101B2D] text-slate-100 scrollbar-thin">
              {appsScriptCode}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
