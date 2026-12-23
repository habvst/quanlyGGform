import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

// Shared server-side Gemini client with required User-Agent header
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const ALLOWED_MULTIMODAL_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const ALLOWED_APPS_SCRIPT_HOSTS = new Set([
  "script.google.com",
  "script.googleusercontent.com",
]);

function isValidAppsScriptUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    return ALLOWED_APPS_SCRIPT_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const QUIZ_DOCUMENT_SCHEMA = {
  type: "object",
  required: ["title", "description", "groups", "questions", "answerKeyEntries"],
  properties: {
    title: { type: "string", description: "Tiêu đề chính của đề thi hoặc bộ câu hỏi" },
    description: { type: "string", description: "Mô tả, hướng dẫn làm bài, số văn bản/thông tư nếu có" },
    totalPages: { type: "integer", description: "Tổng số trang ước tính của tài liệu (nếu xác định được)" },
    groups: {
      type: "array",
      description: "Các nhóm/phần câu hỏi (ví dụ: Lượng giá đầu vào, Lượng giá đầu ra/đầu da, Phần I, Nhóm 1...)",
      items: {
        type: "object",
        required: ["title"],
        properties: {
          title: { type: "string" },
          description: { type: "string" },
          expectedAnswerCount: { type: "integer" },
          sourcePage: { type: "integer" },
        },
      },
    },
    questions: {
      type: "array",
      items: {
        type: "object",
        required: ["groupIndex", "title", "type", "options", "required", "answerStatus", "confidence"],
        properties: {
          groupIndex: { type: "integer", description: "Chỉ số nhóm câu hỏi (0-based)" },
          sourceQuestionNumber: { type: "integer", description: "Số thứ tự câu hỏi gốc trong nhóm" },
          title: { type: "string", description: "Nội dung câu hỏi sạch tiếng Việt có dấu, không kèm số thứ tự đầu dòng" },
          type: {
            type: "string",
            enum: ["MULTIPLE_CHOICE", "CHECKBOX", "DROP_DOWN", "TEXT", "PARAGRAPH"],
          },
          options: {
            type: "array",
            items: {
              type: "object",
              required: ["label", "text"],
              properties: {
                label: { type: "string", description: "Nhãn A, B, C, D, E, F" },
                text: { type: "string", description: "Nội dung phương án gốc, không kèm tiền tố A./B." },
                markedCorrectInSource: { type: "boolean", description: "true nếu phương án được in đậm, gạch chân hoặc đánh dấu * trong tài liệu gốc" },
                confidence: { type: "integer", description: "Độ tin cậy nhận diện phương án (0-100)" },
              },
            },
          },
          correctAnswerLabels: {
            type: "array",
            items: { type: "string" },
            description: "CHỈ điền nhãn đáp án đúng (ví dụ ['A']) nếu có căn cứ rõ ràng từ bảng đáp án hoặc dấu đánh dấu trong tài liệu gốc. Để [] nếu tài liệu không cung cấp đáp án.",
          },
          answerStatus: {
            type: "string",
            enum: ["verified", "needs_review", "missing"],
            description: "verified: chắc chắn từ tài liệu gốc; needs_review: không rõ/xung đột; missing: không có đáp án trong tài liệu",
          },
          answerSource: {
            type: "string",
            enum: ["answer_key", "inline_marker", "none"],
          },
          explanation: { type: "string", description: "Giải thích đáp án nếu tài liệu gốc có cung cấp" },
          points: { type: "integer", description: "Điểm số câu hỏi nếu ghi trong tài liệu (mặc định 1)" },
          required: { type: "boolean" },
          confidence: { type: "integer", description: "Độ tin cậy nhận diện riêng cho câu hỏi này (0-100)" },
          optionConfidence: { type: "integer", description: "Độ tin cậy riêng cho danh sách phương án (0-100)" },
          answerConfidence: { type: "integer", description: "Độ tin cậy riêng cho đáp án (0-100)" },
          sourcePage: { type: "integer", description: "Số trang nguồn nếu xác định được" },
          hasUncertainText: { type: "boolean", description: "true nếu có ký tự mờ/khó đọc/nghi lỗi OCR" },
          containsMediaNote: { type: "boolean", description: "true nếu câu hỏi có kèm bảng biểu hoặc hình ảnh minh họa" },
          rawExtractedText: { type: "string", description: "Đoạn văn bản gốc của câu hỏi để đối chiếu" },
        },
      },
    },
    answerKeyEntries: {
      type: "array",
      description: "Toàn bộ các mục đọc được từ các bảng đáp án / danh sách đáp án trong tài liệu gốc",
      items: {
        type: "object",
        required: ["groupIndex", "questionNumber", "answerLabels"],
        properties: {
          groupIndex: { type: "integer", description: "Chỉ số nhóm tương ứng (0-based), hoặc -1 nếu chưa rõ nhóm" },
          groupTitle: { type: "string" },
          questionNumber: { type: "integer" },
          answerLabels: { type: "array", items: { type: "string" } },
          rawText: { type: "string" },
          sourcePage: { type: "integer" },
          ambiguous: { type: "boolean" },
        },
      },
    },
  },
};

const QUIZ_EXTRACTION_SYSTEM_INSTRUCTION = `Bạn là chuyên gia AI cao cấp về OCR tiếng Việt, phân tích tài liệu y tế/pháp quy và bóc tách đề thi trắc nghiệm sang JSON có cấu trúc.

NGUYÊN TẮC BẮT BUỘC:
1. BẢO TOÀN NGUYÊN VĂN TIẾNG VIỆT:
   - Giữ chính xác dấu thanh, dấu câu, thuật ngữ chuyên ngành y tế, số hiệu văn bản/thông tư (ví dụ TT20, Bộ Y tế...).
   - TUYỆT ĐỐI KHÔNG tự sửa câu chữ, không diễn giải lại, không lược bỏ nội dung gốc.
   - Nếu gặp ký tự mờ/khó đọc/lỗi OCR, giữ dấu hiệu [?] tại chỗ đó và đặt hasUncertainText = true thay vì tự bịa từ.

2. NHẬN DIỆN NHÓM CÂU HỎI (groups):
   - Tách chính xác từng phần/nhóm/bộ câu hỏi trong tài liệu (ví dụ: "LƯỢNG GIÁ ĐẦU VÀO", "LƯỢNG GIÁ ĐẦU RA" hoặc "LƯỢNG GIÁ ĐẦU DA", "PHẦN I", "NHÓM 1"...).
   - Giữ nguyên thứ tự các nhóm và đánh chỉ số groupIndex bắt đầu từ 0.
   - Nếu tài liệu chỉ có một bộ câu hỏi không chia phần, tạo 1 group mặc định.

3. NHẬN DIỆN CÂU HỎI VÀ PHƯƠNG ÁN:
   - Phân tích ngữ cảnh thay vì cắt dòng máy móc. Hỗ trợ câu hỏi nhiều dòng, phương án nhiều dòng, ngắt trang giữa câu hỏi và phương án.
   - Hỗ trợ câu hỏi có ít hơn hoặc nhiều hơn 4 phương án (A, B, C, D, E, F).
   - Loại bỏ tiền tố số thứ tự khỏi title câu hỏi ("Câu 1.", "1/", "Question 1:"). Giữ số gốc trong sourceQuestionNumber.
   - Loại bỏ nhãn đầu dòng ("A.", "B)", "*C.") khỏi text phương án nhưng giữ đúng ký tự nhãn ở trường label ("A", "B", "C"...).
   - TUYỆT ĐỐI không tách nhầm từ tiếng Việt viết hoa như "Bộ Y tế", "Cấp cứu", "Điều dưỡng", "An toàn" thành nhãn phương án.
   - Phân biệt rõ ràng câu hỏi (trắc nghiệm) và bảng/danh sách đáp án. KHÔNG biến bảng đáp án thành câu hỏi!
   - Nếu trong câu hỏi có dấu hiệu in đậm <b>...</b>, gạch chân <u>...</u> hoặc dấu * gắn vào phương án nào, đặt markedCorrectInSource = true cho phương án đó.

4. ĐÁP ÁN & NGUYÊN TẮC KHÔNG SUY ĐOÁN (QUAN TRỌNG NHẤT):
   - Tìm TẤT CẢ các phần đáp án trong toàn bộ tài liệu (cuối tài liệu, trang riêng, bảng nhiều hàng nhiều cột, hoặc ngay sau mỗi nhóm): "ĐÁP ÁN", "ĐÁP ÁN ĐÚNG", "BẢNG ĐÁP ÁN", "KEY ANSWER", "ANSWER KEY".
   - Hỗ trợ định dạng: "1A – 2B – 3C", "Câu 1: A; Câu 2: B", bảng ngang/dọc, danh sách từng dòng.
   - Ghi lại toàn bộ các cặp số câu - đáp án tìm được vào mảng answerKeyEntries kèm groupIndex tương ứng (nếu có nhiều nhóm câu hỏi mà mỗi nhóm đều đánh số từ 1, PHẢI ghép bảng đáp án đúng với từng nhóm theo tiêu đề/thứ tự xuất hiện).
   - Ghép đáp án theo ĐÚNG số thứ tự (sourceQuestionNumber) trong ĐÚNG nhóm (groupIndex). TUYỆT ĐỐI không ghép máy móc theo dòng.
   - TUYỆT ĐỐI KHÔNG tự chọn đáp án dựa trên kiến thức riêng của bạn!
     * Chỉ đặt answerStatus = "verified" khi tài liệu gốc cung cấp đáp án rõ ràng (bảng đáp án hoặc dấu đánh dấu trực tiếp).
     * Đặt answerStatus = "needs_review" khi đáp án mâu thuẫn, mờ, không rõ ràng, hoặc nhãn không khớp phương án.
     * Đặt answerStatus = "missing" và correctAnswerLabels = [] khi tài liệu không cung cấp đáp án.

5. ĐÁNH GIÁ ĐỘ TIN CẬY RIÊNG BIỆT:
   - Chấm điểm confidence (câu hỏi), optionConfidence (phương án), answerConfidence (đáp án) từ 0 đến 100 cho TỪNG câu riêng lẻ.

6. Chỉ trả về đúng JSON hợp lệ theo schema được yêu cầu.`;

function isRetryableGeminiError(error: any): boolean {
  const status = error?.status ?? error?.code;
  const msg = String(error?.message || "").toLowerCase();
  if (status === 429 || status === 503 || status === 500 || status === 502 || status === 504) {
    return true;
  }
  return msg.includes("temporarily unavailable") || msg.includes("timeout") || msg.includes("overloaded");
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      if (attempt < maxRetries && isRetryableGeminiError(err)) {
        const delayMs = 800 * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      break;
    }
  }
  throw lastError;
}

function formatGeminiErrorResponse(error: any): { status: number; message: string } {
  const rawStatus = Number(error?.status ?? error?.statusCode ?? 0);
  const msg = String(error?.message || "");
  const lower = msg.toLowerCase();

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      message: "Máy chủ chưa được cấu hình khóa API Gemini. Vui lòng kiểm tra cấu hình trong mục Settings > Secrets hoặc sử dụng trình đọc cấu trúc trực tiếp.",
    };
  }
  if (rawStatus === 401 || rawStatus === 403 || lower.includes("permission_denied") || lower.includes("api_key_invalid")) {
    return {
      status: 403,
      message: "Không thể xác thực dịch vụ AI Gemini (API key không hợp lệ hoặc thiếu quyền). Vui lòng kiểm tra cấu hình khóa API trong Settings > Secrets.",
    };
  }
  if (rawStatus === 429 || lower.includes("resource_exhausted")) {
    return {
      status: 429,
      message: "Dịch vụ AI Gemini tạm thời đạt giới hạn tần suất (429). Vui lòng chờ giây lát rồi thử lại.",
    };
  }
  if (rawStatus === 404 || lower.includes("not_found")) {
    return {
      status: 404,
      message: "Không tìm thấy mô hình AI Gemini đã cấu hình.",
    };
  }
  return {
    status: 500,
    message: msg || "Không thể phân tích tài liệu bằng AI Gemini. Vui lòng thử lại.",
  };
}

function parseJsonFromModelText(raw: string): any {
  const trimmed = (raw || "").trim();
  if (!trimmed) {
    throw new Error("AI trả về kết quả rỗng.");
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("Không thể đọc định dạng JSON từ phản hồi AI.");
  }
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "35mb" }));

  // Upgraded Multimodal OCR + Structured Quiz Extraction endpoint using Interactions API
  app.post("/api/gemini/parse-document", async (req, res) => {
    try {
      const { text, fileBase64, mimeType, fileName } = req.body || {};

      const hasText = typeof text === "string" && text.trim().length > 0;
      const hasFile = typeof fileBase64 === "string" && fileBase64.length > 0;

      if (!hasText && !hasFile) {
        return res.status(400).json({ error: "Thiếu nội dung tài liệu hoặc tệp đính kèm để phân tích." });
      }

      if (hasFile) {
        if (!mimeType || !ALLOWED_MULTIMODAL_MIMES.has(String(mimeType).toLowerCase())) {
          if (String(mimeType).toLowerCase() === "application/msword") {
            return res.status(400).json({
              error: "Định dạng Word cũ (.doc) chưa thể OCR nhị phân trực tiếp. Vui lòng mở tệp bằng Word và lưu dưới dạng .docx hoặc PDF để đảm bảo độ chính xác cao nhất.",
            });
          }
          return res.status(400).json({
            error: `Định dạng tệp "${mimeType || "không xác định"}" chưa được hỗ trợ OCR đa phương thức. Hỗ trợ: PDF, JPG, JPEG, PNG, WEBP và DOCX.`,
          });
        }
        // ~25MB base64 ceiling safeguard
        if (fileBase64.length > 30 * 1024 * 1024) {
          return res.status(413).json({
            error: "Tệp vượt quá dung lượng tối đa cho phép (20MB). Vui lòng nén hoặc chia nhỏ tài liệu.",
          });
        }
      }

      if (hasText && text.length > 400_000) {
        return res.status(413).json({
          error: "Nội dung văn bản quá dài để xử lý trong một lượt. Vui lòng chia thành từng phần nhỏ hơn.",
        });
      }

      if (!process.env.GEMINI_API_KEY) {
        const formatted = formatGeminiErrorResponse(new Error("Missing key"));
        return res.status(formatted.status).json({ error: formatted.message, code: "API_KEY_MISSING" });
      }

      const contentBlocks: any[] = [];
      const safeFileLabel = typeof fileName === "string" ? fileName.slice(0, 120) : "tài liệu";

      if (hasFile) {
        const normalizedMime = String(mimeType).toLowerCase();
        if (normalizedMime === "application/pdf") {
          contentBlocks.push({
            type: "document",
            mime_type: "application/pdf",
            data: fileBase64,
          });
        } else {
          contentBlocks.push({
            type: "image",
            mime_type: normalizedMime,
            data: fileBase64,
          });
        }
      }

      if (hasText) {
        contentBlocks.push({
          type: "text",
          text: `Tên tệp: ${safeFileLabel}
Dưới đây là toàn bộ nội dung tài liệu đã trích xuất cấu trúc (giữ nguyên bảng |...|, thẻ in đậm <b>...</b>, gạch chân <u>...</u>, và vị trí hình ảnh). Hãy thực hiện đọc hiểu toàn diện, tách đúng tất cả các nhóm câu hỏi, từng câu hỏi, toàn bộ phương án và đối chiếu bảng đáp án theo đúng số thứ tự trong từng nhóm:
---
${text}
---`,
        });
      } else {
        contentBlocks.push({
          type: "text",
          text: `Tên tệp: ${safeFileLabel}
Hãy thực hiện OCR tiếng Việt chính xác cao và đọc hiểu toàn diện tài liệu đính kèm này. Tách đầy đủ các nhóm câu hỏi, tất cả câu hỏi (kể cả câu ngắt dòng/ngắt trang), tất cả phương án trả lời, và tìm/đối chiếu toàn bộ bảng đáp án hoặc dấu đánh dấu đáp án trong tài liệu gốc. Không tự suy đoán đáp án nếu tài liệu không cung cấp.`,
        });
      }

      const interaction = await callGeminiWithRetry(() =>
        ai.interactions.create({
          model: "gemini-helium",
          system_instruction: QUIZ_EXTRACTION_SYSTEM_INSTRUCTION,
          input: contentBlocks,
          generation_config: {
            thinking_level: "high",
          },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: QUIZ_DOCUMENT_SCHEMA,
          },
          store: false,
        })
      );

      const outputText = interaction.output_text;
      if (!outputText) {
        return res.status(502).json({
          error: "Mô hình AI không trả về nội dung phân tích. Vui lòng thử lại hoặc kiểm tra chất lượng tệp tải lên.",
        });
      }

      const parsed = parseJsonFromModelText(outputText);
      return res.json(parsed);
    } catch (error: any) {
      console.error("[Gemini Parse Document Error]:", error?.status || "", error?.message || error);
      const formatted = formatGeminiErrorResponse(error);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Separate, opt-in AI answer suggestion endpoint (NEVER mixed silently with source answers)
  app.post("/api/gemini/suggest-answers", async (req, res) => {
    try {
      const { questions } = req.body || {};
      if (!Array.isArray(questions) || questions.length === 0) {
        return res.status(400).json({ error: "Danh sách câu hỏi cần gợi ý đang trống." });
      }
      if (!process.env.GEMINI_API_KEY) {
        const formatted = formatGeminiErrorResponse(new Error("Missing key"));
        return res.status(formatted.status).json({ error: formatted.message });
      }

      const compactList = questions.slice(0, 40).map((q: any) => ({
        id: String(q.id || ""),
        title: String(q.title || ""),
        type: String(q.type || "MULTIPLE_CHOICE"),
        options: Array.isArray(q.options)
          ? q.options.map((o: any) => ({ label: String(o.label || ""), text: String(o.text || "") }))
          : [],
      }));

      const suggestionSchema = {
        type: "object",
        required: ["suggestions"],
        properties: {
          suggestions: {
            type: "array",
            items: {
              type: "object",
              required: ["id", "suggestedLabels", "explanation"],
              properties: {
                id: { type: "string" },
                suggestedLabels: { type: "array", items: { type: "string" } },
                explanation: { type: "string" },
              },
            },
          },
        },
      };

      const interaction = await callGeminiWithRetry(() =>
        ai.interactions.create({
          model: "gemini-helium",
          system_instruction:
            "Bạn là chuyên gia y tế/giáo dục. Hãy đề xuất đáp án tham khảo ngắn gọn, chính xác dựa trên kiến thức chuyên môn chuẩn Việt Nam cho từng câu hỏi trắc nghiệm sau. Ghi rõ ngắn gọn lý do trong trường explanation. Đây chỉ là ĐỀ XUẤT THAM KHẢO để người dùng tự kiểm duyệt trước khi chọn.",
          input: JSON.stringify(compactList),
          generation_config: {
            thinking_level: "medium",
          },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: suggestionSchema,
          },
          store: false,
        })
      );

      const outputText = interaction.output_text;
      if (!outputText) {
        return res.status(502).json({ error: "Không nhận được gợi ý từ AI." });
      }
      return res.json(parseJsonFromModelText(outputText));
    } catch (error: any) {
      console.error("[Gemini Suggest Answers Error]:", error?.message || error);
      const formatted = formatGeminiErrorResponse(error);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Legacy endpoint preserved for backwards compatibility (uses gemini-helium via Interactions API)
  app.post("/api/gemini/parse-form", async (req, res) => {
    try {
      const { text } = req.body || {};
      if (!text || typeof text !== "string") {
        return res.status(400).json({ error: "Thiếu văn bản đầu vào" });
      }

      if (!process.env.GEMINI_API_KEY) {
        const formatted = formatGeminiErrorResponse(new Error("Missing key"));
        return res.status(formatted.status).json({ error: formatted.message });
      }

      const interaction = await callGeminiWithRetry(() =>
        ai.interactions.create({
          model: "gemini-helium",
          system_instruction: QUIZ_EXTRACTION_SYSTEM_INSTRUCTION,
          input: `Phân tích nội dung sau:\n---\n${text}\n---`,
          generation_config: { thinking_level: "high" },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: QUIZ_DOCUMENT_SCHEMA,
          },
          store: false,
        })
      );

      const parsed = parseJsonFromModelText(interaction.output_text || "{}");
      return res.json(parsed);
    } catch (error: any) {
      console.error("Lỗi parse AI từ server:", error?.message || error);
      const formatted = formatGeminiErrorResponse(error);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // =========================================================================
  // HOSPITAL QUALITY ANALYTICS — LAYER-2 GEMINI AI ENDPOINTS
  // =========================================================================
  const serverRedactPii = (text: string): string =>
    String(text || "")
      .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[EMAIL ĐÃ ẨN]")
      .replace(/(?:\+84|0)(?:[\s.-]*\d){8,10}\b/g, "[SĐT ĐÃ ẨN]")
      .replace(/\b\d{9}\b|\b\d{12}\b/g, "[MÃ ĐỊNH DANH ĐÃ ẨN]")
      .slice(0, 400);

  const HOSPITAL_ANALYSIS_SCHEMA = {
    type: "object",
    required: [
      "executiveSummary",
      "overallAssessment",
      "criteriaAssessments",
      "anomalies",
      "qualitativeSynthesis",
      "improvementPlans",
      "conclusion",
    ],
    properties: {
      executiveSummary: {
        type: "object",
        required: ["overview", "highlights", "limitations", "notableIssues", "leadershipAttention"],
        properties: {
          overview: { type: "string" },
          highlights: { type: "array", items: { type: "string" } },
          limitations: { type: "array", items: { type: "string" } },
          notableIssues: { type: "array", items: { type: "string" } },
          leadershipAttention: { type: "array", items: { type: "string" } },
        },
      },
      overallAssessment: {
        type: "object",
        required: [
          "summary",
          "strongPoints",
          "weakPoints",
          "topDepartments",
          "improvementNeededDepartments",
          "lowCriteria",
          "recurringIssues",
          "periodComparisonComment",
        ],
        properties: {
          summary: { type: "string" },
          strongPoints: { type: "array", items: { type: "string" } },
          weakPoints: { type: "array", items: { type: "string" } },
          topDepartments: { type: "array", items: { type: "string" } },
          improvementNeededDepartments: { type: "array", items: { type: "string" } },
          lowCriteria: { type: "array", items: { type: "string" } },
          recurringIssues: { type: "array", items: { type: "string" } },
          periodComparisonComment: { type: "string" },
        },
      },
      criteriaAssessments: {
        type: "array",
        items: {
          type: "object",
          required: ["criteriaName", "scoreSummary", "performanceComment", "strengths", "limitations", "recommendations"],
          properties: {
            criteriaName: { type: "string" },
            scoreSummary: { type: "string" },
            performanceComment: { type: "string" },
            strengths: { type: "array", items: { type: "string" } },
            limitations: { type: "array", items: { type: "string" } },
            recommendations: { type: "array", items: { type: "string" } },
          },
        },
      },
      anomalies: {
        type: "array",
        items: {
          type: "object",
          required: ["title", "evidence", "severity", "verificationNote"],
          properties: {
            title: { type: "string" },
            evidence: { type: "string" },
            severity: { type: "string", enum: ["Cao", "Trung bình", "Thấp"] },
            verificationNote: { type: "string" },
          },
        },
      },
      qualitativeSynthesis: {
        type: "object",
        required: [
          "themes",
          "positiveFeedback",
          "negativeFeedback",
          "mentionedCauses",
          "suggestions",
          "priorityIssues",
          "dataLimitationNote",
        ],
        properties: {
          themes: {
            type: "array",
            items: {
              type: "object",
              required: ["theme", "frequencyNote", "summary"],
              properties: {
                theme: { type: "string" },
                frequencyNote: { type: "string" },
                summary: { type: "string" },
              },
            },
          },
          positiveFeedback: { type: "array", items: { type: "string" } },
          negativeFeedback: { type: "array", items: { type: "string" } },
          mentionedCauses: { type: "array", items: { type: "string" } },
          suggestions: { type: "array", items: { type: "string" } },
          priorityIssues: { type: "array", items: { type: "string" } },
          dataLimitationNote: { type: "string" },
        },
      },
      improvementPlans: {
        type: "array",
        items: {
          type: "object",
          required: [
            "issue",
            "evidence",
            "possibleCause",
            "proposedSolution",
            "suggestedUnit",
            "priority",
            "trackingMetric",
            "suggestedTimeline",
          ],
          properties: {
            issue: { type: "string" },
            evidence: { type: "string" },
            possibleCause: { type: "string" },
            proposedSolution: { type: "string" },
            suggestedUnit: { type: "string" },
            priority: { type: "string", enum: ["Khẩn cấp", "Cao", "Trung bình", "Thấp"] },
            trackingMetric: { type: "string" },
            suggestedTimeline: { type: "string" },
          },
        },
      },
      conclusion: { type: "string" },
    },
  };

  const HOSPITAL_AI_SYSTEM_INSTRUCTION = `Bạn là chuyên gia Quản lý Chất lượng Bệnh viện tại Việt Nam. Bạn nhận dữ liệu thống kê ĐÃ ĐƯỢC XÁC MINH bởi chương trình (Lớp 1) và các trích đoạn phản hồi tự do ĐÃ ẨN THÔNG TIN CÁ NHÂN để viết phân tích chuyên sâu, đánh giá chất lượng và đề xuất cải tiến cho báo cáo bệnh viện.

NGUYÊN TẮC BẮT BUỘC:
1. KHÔNG TỰ BỊA SỐ LIỆU: Chỉ trích dẫn đúng con số có trong dữ liệu đầu vào. Nếu một chỉ số là null hoặc thiếu dữ liệu, nêu rõ "chưa đủ dữ liệu".
2. KHÔNG KẾT LUẬN VI PHẠM / SỰ CỐ CHUYÊN MÔN CHỈ TỪ MỘT DẤU HIỆU THỐNG KÊ: Mọi bất thường phải ghi rõ là "dấu hiệu cần xác minh thực tế".
3. KHÔNG ĐƯA RA CHẨN ĐOÁN Y KHOA.
4. PHÂN TÍCH PHẢN HỒI TỰ DO TRUNG THỰC: Phản ánh đúng nội dung trích đoạn được cung cấp, không tự sáng tác ý kiến không tồn tại. Nếu không có phản hồi tự do, ghi rõ trong dataLimitationNote.
5. ĐỀ XUẤT CẢI TIẾN KHẢ THI, ĐÚNG PHẠM VI: suggestedUnit và suggestedTimeline chỉ là "gợi ý đề xuất để lãnh đạo xem xét", KHÔNG viết như quyết định chính thức của bệnh viện.
6. VĂN PHONG HÀNH CHÍNH - Y TẾ TIẾNG VIỆT CHUẨN MỰC, khách quan, ngắn gọn, có dẫn chứng bằng số liệu rõ ràng.
7. Chỉ trả về đúng JSON hợp lệ theo schema được yêu cầu.`;

  const sanitizeHospitalPayloadForAi = (body: any) => {
    const stats = body?.stats || {};
    const rawSamples: any[] = Array.isArray(body?.textSamples) ? body.textSamples : [];
    const textSamples = rawSamples.slice(0, 80).map((s) => ({
      formTitle: String(s?.formTitle || "").slice(0, 120),
      department: String(s?.department || "Chưa xác định").slice(0, 80),
      questionTitle: String(s?.questionTitle || "").slice(0, 150),
      text: serverRedactPii(s?.text || ""),
      categoryHint: String(s?.categoryHint || "general"),
    }));
    const selectedReportTypes = Array.isArray(body?.selectedReportTypes)
      ? body.selectedReportTypes.slice(0, 15).map((x: any) => String(x || "").slice(0, 100))
      : [];
    const selectedContentSections = Array.isArray(body?.selectedContentSections)
      ? body.selectedContentSections.slice(0, 20).map((x: any) => String(x || "").slice(0, 100))
      : [];
    return {
      reportContext: {
        hospitalName: String(body?.reportConfig?.hospitalName || "Bệnh viện (chưa đặt tên)").slice(0, 150),
        periodLabel: String(stats?.periodLabel || "").slice(0, 120),
        previousPeriodLabel: String(stats?.previousPeriodLabel || "").slice(0, 120),
        ...(selectedReportTypes.length > 0 ? { selectedReportTypes } : {}),
        ...(selectedContentSections.length > 0 ? { selectedContentSections } : {}),
      },
      verifiedStatistics: stats,
      deIdentifiedTextSamples: textSamples,
    };
  };

  app.post("/api/gemini/hospital-analyze", async (req, res) => {
    try {
      const body = req.body || {};
      if (!body.stats || typeof body.stats !== "object") {
        return res.status(400).json({ error: "Thiếu dữ liệu thống kê đã xác minh để AI phân tích." });
      }
      if (!process.env.GEMINI_API_KEY) {
        const formatted = formatGeminiErrorResponse(new Error("Missing key"));
        return res.status(formatted.status).json({ error: formatted.message, code: "API_KEY_MISSING" });
      }

      const compactInput = sanitizeHospitalPayloadForAi(body);
      const interaction = await callGeminiWithRetry(() =>
        ai.interactions.create({
          model: "gemini-helium",
          system_instruction: HOSPITAL_AI_SYSTEM_INSTRUCTION,
          input: `Hãy phân tích toàn diện dữ liệu báo cáo chất lượng bệnh viện sau đây và trả về JSON đầy đủ:\n${JSON.stringify(compactInput)}`,
          generation_config: {
            thinking_level: "high",
          },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: HOSPITAL_ANALYSIS_SCHEMA,
          },
          store: false,
        })
      );

      const parsed = parseJsonFromModelText(interaction.output_text || "{}");
      return res.json({
        ...parsed,
        generatedAt: new Date().toISOString(),
        modelUsed: "gemini-helium",
      });
    } catch (error: any) {
      console.error("[Gemini Hospital Analyze Error]:", error?.status || "", error?.message || error);
      const formatted = formatGeminiErrorResponse(error);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/gemini/hospital-regenerate-section", async (req, res) => {
    try {
      const { section } = req.body || {};
      const allowedSections = [
        "executiveSummary",
        "overallAssessment",
        "criteriaAssessments",
        "anomalies",
        "qualitativeSynthesis",
        "improvementPlans",
        "conclusion",
      ];
      if (!allowedSections.includes(section)) {
        return res.status(400).json({ error: "Phần báo cáo cần tạo lại không hợp lệ." });
      }
      if (!process.env.GEMINI_API_KEY) {
        const formatted = formatGeminiErrorResponse(new Error("Missing key"));
        return res.status(formatted.status).json({ error: formatted.message });
      }

      const sectionSchema = {
        type: "object",
        required: [section],
        properties: {
          [section]: (HOSPITAL_ANALYSIS_SCHEMA.properties as any)[section],
        },
      };

      const compactInput = sanitizeHospitalPayloadForAi(req.body);
      const interaction = await callGeminiWithRetry(() =>
        ai.interactions.create({
          model: "gemini-helium",
          system_instruction: HOSPITAL_AI_SYSTEM_INSTRUCTION,
          input: `Hãy tạo lại DUY NHẤT phần "${section}" bằng văn phong rõ ràng, chính xác hơn dựa trên số liệu đã xác minh sau:\n${JSON.stringify(compactInput)}`,
          generation_config: { thinking_level: "medium" },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: sectionSchema,
          },
          store: false,
        })
      );

      const parsed = parseJsonFromModelText(interaction.output_text || "{}");
      return res.json({ section, value: parsed[section], generatedAt: new Date().toISOString() });
    } catch (error: any) {
      console.error("[Gemini Hospital Regenerate Section Error]:", error?.message || error);
      const formatted = formatGeminiErrorResponse(error);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Proxy endpoint to execute Google Apps Script requests server-side bypassing CORS restrictions
  app.post("/api/apps-script-proxy", async (req, res) => {
    try {
      const { url, payload } = req.body || {};
      if (!url || typeof url !== "string") {
        return res.status(400).json({ error: "Thiếu địa chỉ URL Apps Script Web App" });
      }

      if (!isValidAppsScriptUrl(url.trim())) {
        return res.status(400).json({
          error: "Địa chỉ URL Apps Script không hợp lệ. Chỉ chấp nhận liên kết https://script.google.com/...",
        });
      }

      const response = await fetch(url.trim(), {
        method: "POST",
        headers: {
          "Content-Type": "text/plain",
        },
        redirect: "follow",
        body: JSON.stringify(payload),
      });

      const responseText = await response.text();
      const trimmed = responseText.trim();
      const finalUrl = response.url || "";
      let finalHost = "";
      try {
        finalHost = finalUrl ? new URL(finalUrl).hostname : "";
      } catch {
        finalHost = "";
      }

      if (response.status === 404) {
        return res.status(200).json({
          status: "not_found",
          httpStatus: 404,
          error:
            "Không tìm thấy Web App tại URL này (HTTP 404). Hãy kiểm tra lại xem bạn đã dán đúng URL từ mục Triển khai → Quản lý bản triển khai hay chưa.",
        });
      }

      if (!trimmed) {
        return res.status(200).json({
          status: "empty_response",
          httpStatus: response.status,
          finalHost,
          error:
            "Web App Apps Script trả về phản hồi rỗng (HTTP " +
            response.status +
            "). Nguyên nhân thường gặp: (1) đang chạy mã Apps Script cũ chưa hỗ trợ tác vụ này, hoặc (2) chưa chọn Triển khai → Triển khai mới (New deployment) sau khi dán mã v4.0.",
        });
      }

      try {
        const jsonData = JSON.parse(trimmed);
        return res.status(200).json(jsonData);
      } catch {
        const redirectedToLogin =
          /accounts\.google\.com/i.test(finalHost) ||
          /accounts\.google\.com|ServiceLogin|Sign in - Google Accounts/i.test(trimmed);
        const looksLikeHtml =
          redirectedToLogin ||
          /^<!doctype|^<html/i.test(trimmed) ||
          /Page Not Found|Unable to open the file|Google Drive/i.test(trimmed);

        if (redirectedToLogin) {
          return res.status(200).json({
            status: "auth_required",
            httpStatus: response.status,
            finalHost,
            error:
              "Google yêu cầu đăng nhập khi gọi Web App này. Hãy vào Apps Script → Triển khai → Quản lý bản triển khai → chỉnh 'Ai có quyền truy cập (Who has access)' thành 'Bất kỳ ai (Anyone)', dùng URL /exec (không phải /dev) rồi thử lại.",
          });
        }

        if (looksLikeHtml) {
          return res.status(200).json({
            status: "html_error",
            httpStatus: response.status,
            finalHost,
            error:
              "Apps Script trả về trang HTML lỗi thay vì JSON (HTTP " +
              response.status +
              "). Hãy kiểm tra URL phải kết thúc bằng /exec, hàm doPost() đã lưu và chọn Triển khai mới (New deployment).",
          });
        }

        return res.status(200).json({
          status: "invalid_json",
          httpStatus: response.status,
          finalHost,
          error: "Phản hồi từ Apps Script không đúng định dạng JSON (HTTP " + response.status + ").",
          rawPreview: trimmed.slice(0, 180),
        });
      }
    } catch (error: any) {
      console.error("[Apps Script Proxy Error]:", error?.message || error);
      return res.status(200).json({
        status: "network_error",
        error: error?.message || "Không thể kết nối tới Web App qua máy chủ trung gian.",
      });
    }
  });

  // Authoritative server clock endpoint (Vietnam UTC+7) for exam countdowns & validation
  app.get("/api/server-time", (_req, res) => {
    const now = new Date();
    res.setHeader("Cache-Control", "no-store");
    res.json({
      serverTimeMs: now.getTime(),
      iso: now.toISOString(),
      vietnamTime: now.toLocaleString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }),
    });
  });

  // Gemini AI Analysis endpoint strictly grounded in real exam statistics
  const EXAM_ANALYSIS_SCHEMA = {
    type: "object",
    required: [
      "overviewSummary",
      "completionAssessment",
      "scoreDistributionAnalysis",
      "tierAnalysis",
      "passFailAnalysis",
      "keyObservations",
      "qualityAssessment",
      "recommendations",
      "conclusion",
      "dataIntegrityNote",
    ],
    properties: {
      overviewSummary: { type: "string" },
      completionAssessment: { type: "string" },
      scoreDistributionAnalysis: { type: "string" },
      tierAnalysis: {
        type: "object",
        required: ["highGroup", "mediumGroup", "lowGroup"],
        properties: {
          highGroup: { type: "string" },
          mediumGroup: { type: "string" },
          lowGroup: { type: "string" },
        },
      },
      passFailAnalysis: { type: "string" },
      keyObservations: { type: "array", items: { type: "string" } },
      qualityAssessment: { type: "string" },
      recommendations: { type: "array", items: { type: "string" } },
      conclusion: { type: "string" },
      dataIntegrityNote: { type: "string" },
    },
  };

  app.post("/api/gemini/exam-analyze", async (req, res) => {
    try {
      const { exam, stats, topRanking } = req.body || {};
      if (!exam || !stats || typeof stats !== "object") {
        return res.status(400).json({ error: "Thiếu dữ liệu kỳ thi hoặc thống kê đã xác minh." });
      }
      if (!process.env.GEMINI_API_KEY) {
        const formatted = formatGeminiErrorResponse(new Error("Missing key"));
        return res.status(formatted.status).json({ error: formatted.message, code: "API_KEY_MISSING" });
      }

      // Send strictly aggregated, de-identified metrics to Gemini (no personal emails/names)
      const sanitizedContext = {
        examInfo: {
          examId: String(exam.examId || "").slice(0, 60),
          examName: String(exam.examName || "").slice(0, 200),
          durationMinutes: Number(exam.durationMinutes || 0),
          maxScore: Number(exam.maxScore || 0),
          passScorePercent: Number(exam.passScorePercent || 0),
          isQuizForm: Boolean(exam.isQuizForm),
        },
        verifiedStatistics: stats,
        rankingScoreSummary: Array.isArray(topRanking)
          ? topRanking.slice(0, 20).map((r: any) => ({
              rank: Number(r.rank || 0),
              score: Number(r.score || 0),
              maxScore: Number(r.maxScore || 0),
              scorePercent: Number(r.scorePercent || 0),
              durationLabel: String(r.durationLabel || "").slice(0, 40),
              isLate: Boolean(r.isLate),
            }))
          : [],
      };

      const systemInstruction =
        "Bạn là chuyên gia khảo thí và quản lý chất lượng đào tạo y tế. " +
        "Hãy phân tích CHÍNH XÁC dữ liệu thống kê kỳ thi được cung cấp bằng tiếng Việt chuyên nghiệp. " +
        "TUYỆT ĐỐI KHÔNG tự bịa thêm số liệu, KHÔNG suy đoán tên thí sinh hay thông tin không có trong dữ liệu đầu vào. " +
        "Nêu rõ phần nào là số liệu thống kê thực tế và phần nào là nhận định/đề xuất do AI tạo ra. " +
        "Nếu dữ liệu điểm số chưa có (ví dụ Form chưa bật Quiz), hãy nói rõ giới hạn đó.";

      const interaction = await callGeminiWithRetry(() =>
        ai.interactions.create({
          model: "gemini-helium",
          system_instruction: systemInstruction,
          input: `Hãy phân tích toàn diện kết quả kỳ thi trực tuyến sau đây và trả về đúng JSON schema:\n${JSON.stringify(sanitizedContext)}`,
          generation_config: { thinking_level: "medium" },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: EXAM_ANALYSIS_SCHEMA,
          },
          store: false,
        })
      );

      const parsed = parseJsonFromModelText(interaction.output_text || "{}");
      return res.json({
        ...parsed,
        generatedAt: new Date().toISOString(),
        modelUsed: "gemini-helium",
      });
    } catch (error: any) {
      console.error("[Gemini Exam Analyze Error]:", error?.status || "", error?.message || error);
      const formatted = formatGeminiErrorResponse(error);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Secured Online Exam Apps Script Action Router (admin vs participant separation)
  const EXAM_ADMIN_ACTIONS = new Set([
    "exam_list",
    "exam_create",
    "exam_update",
    "exam_status",
    "exam_start",
    "exam_pause",
    "exam_resume",
    "exam_end",
    "exam_close_now",
    "exam_dashboard",
    "exam_ranking",
    "exam_results",
    "exam_report",
    "exam_report_retry",
    "exam_ensure_triggers",
  ]);
  const EXAM_PARTICIPANT_ACTIONS = new Set([
    "exam_register_participant",
    "exam_heartbeat",
  ]);

  app.post("/api/exam/action", async (req, res) => {
    try {
      const { url, action, payload } = req.body || {};
      if (!action || typeof action !== "string") {
        return res.status(400).json({ status: "error", error: "Thiếu tham số action." });
      }
      const isAdminAction = EXAM_ADMIN_ACTIONS.has(action);
      const isParticipantAction = EXAM_PARTICIPANT_ACTIONS.has(action);
      if (!isAdminAction && !isParticipantAction) {
        return res.status(403).json({ status: "error", error: `Thao tác không được phép: ${action}` });
      }
      if (!url || typeof url !== "string" || !isValidAppsScriptUrl(url.trim())) {
        return res.status(400).json({
          status: "error",
          error: "Địa chỉ Apps Script Web App không hợp lệ.",
        });
      }

      // Enforce bearer token verification on every admin exam mutation/query
      if (isAdminAction) {
        const authHeader = String(req.headers.authorization || "");
        const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
        if (!bearerToken) {
          return res.status(401).json({
            status: "error",
            error: "Thiếu mã xác thực quản trị viên. Vui lòng đăng nhập lại Google.",
          });
        }
        try {
          const verifyRes = await fetch(
            `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(bearerToken)}`
          );
          if (!verifyRes.ok) {
            return res.status(401).json({
              status: "error",
              error: "Phiên xác thực quản trị viên đã hết hạn hoặc không hợp lệ.",
            });
          }
        } catch {
          return res.status(401).json({
            status: "error",
            error: "Không thể xác minh phiên đăng nhập Google.",
          });
        }
      }

      const forwardPayload = {
        ...(payload && typeof payload === "object" ? payload : {}),
        action,
        serverTimestampIso: new Date().toISOString(),
      };

      const upstream = await fetch(url.trim(), {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify(forwardPayload),
      });
      const text = await upstream.text();
      try {
        return res.json(JSON.parse(text));
      } catch {
        return res.status(502).json({
          status: "error",
          error: "Phản hồi từ Apps Script không đúng định dạng JSON. Hãy kiểm tra quyền Web App (Anyone).",
        });
      }
    } catch (error: any) {
      console.error("[Exam Action Proxy Error]:", error?.message || error);
      return res.status(500).json({ status: "error", error: error?.message || "Lỗi kết nối máy chủ trung gian." });
    }
  });

  // Secured Batch Form Automation Apps Script Action Router (admin-only)
  const BATCH_ADMIN_ACTIONS = new Set([
    "batch_init_sheets",
    "batch_start",
    "batch_pause",
    "batch_resume",
    "batch_stop",
    "batch_retry_failed",
    "batch_run_tick",
    "batch_ensure_trigger",
  ]);

  app.post("/api/batch/action", async (req, res) => {
    try {
      const { url, action, payload } = req.body || {};
      if (!action || typeof action !== "string" || !BATCH_ADMIN_ACTIONS.has(action)) {
        return res.status(403).json({ status: "error", error: `Thao tác batch không được phép: ${String(action || "")}` });
      }
      if (!url || typeof url !== "string" || !isValidAppsScriptUrl(url.trim())) {
        return res.status(400).json({
          status: "error",
          error: "Địa chỉ Apps Script Web App không hợp lệ.",
        });
      }

      const authHeader = String(req.headers.authorization || "");
      const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!bearerToken) {
        return res.status(401).json({
          status: "error",
          error: "Thiếu mã xác thực quản trị viên. Vui lòng đăng nhập lại Google.",
        });
      }
      try {
        const verifyRes = await fetch(
          `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(bearerToken)}`
        );
        if (!verifyRes.ok) {
          return res.status(401).json({
            status: "error",
            error: "Phiên xác thực quản trị viên đã hết hạn hoặc không hợp lệ.",
          });
        }
      } catch {
        return res.status(401).json({
          status: "error",
          error: "Không thể xác minh phiên đăng nhập Google.",
        });
      }

      // Explicitly exclude any accidental token field from forwarded Apps Script payload
      const safePayload: Record<string, any> =
        payload && typeof payload === "object" ? { ...payload } : {};
      delete safePayload.accessToken;
      delete safePayload.token;
      delete safePayload.authorization;

      const upstream = await fetch(url.trim(), {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({
          ...safePayload,
          action,
          serverTimestampIso: new Date().toISOString(),
        }),
      });
      const text = await upstream.text();
      try {
        return res.json(JSON.parse(text));
      } catch {
        return res.status(502).json({
          status: "error",
          error: "Phản hồi từ Apps Script không đúng định dạng JSON. Hãy kiểm tra quyền Web App (Anyone) và cập nhật mã v4.0.",
        });
      }
    } catch (error: any) {
      console.error("[Batch Action Proxy Error]:", error?.message || error);
      return res.status(500).json({ status: "error", error: error?.message || "Lỗi kết nối máy chủ trung gian." });
    }
  });

  // Vite middleware development / production
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });

    // Vite 6 client-inject still invokes transport.connect() toward port 24678
    // in middlewareMode even when hmr is false, causing "WebSocket closed without opened."
    // Neutralize only the WebSocket connect call while preserving Vite client helpers.
    app.get("/@vite/client", async (_req, res, next) => {
      try {
        const result = await vite.transformRequest("/@vite/client");
        if (!result) return next();
        const patched = result.code
          .replace(
            /transport\.connect\(createHMRHandler\(handleMessage\)\);/g,
            "/* HMR WebSocket disabled in middleware mode */"
          )
          .replace(
            /throw new Error\("send was called before connect"\);/g,
            "return;"
          )
          .replace(
            /throw new Error\("invoke was called before connect"\);/g,
            "return;"
          );
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
