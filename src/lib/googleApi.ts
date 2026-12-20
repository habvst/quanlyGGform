/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DriveFolder, GoogleFormInfo, FormConfigSettings, FormResponseData, FormPermission } from '../types';
import { CollectedFormDataset, HospitalDataset } from './hospitalAnalyticsTypes';

const DRIVE_API_URL = 'https://www.googleapis.com/drive/v3';
const SHEETS_API_URL = 'https://sheets.googleapis.com/v4/spreadsheets';
const FORMS_API_URL = 'https://forms.googleapis.com/v1';

// Headers helper
const getHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
});

// 1. Get List of Drive Folders
export const getDriveFolders = async (token: string): Promise<DriveFolder[]> => {
  let allFolders: DriveFolder[] = [];
  let nextPageToken = '';
  const query = encodeURIComponent("mimeType = 'application/vnd.google-apps.folder' and trashed = false");
  let pageCount = 0;

  do {
    let url = `${DRIVE_API_URL}/files?q=${query}&fields=files(id,name,parents),nextPageToken&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true`;
    if (nextPageToken) {
      url += `&pageToken=${encodeURIComponent(nextPageToken)}`;
    }

    const res = await fetch(url, { headers: getHeaders(token) });
    if (!res.ok) {
      let extraInfo = '';
      try {
        const errData = await res.json();
        if (errData.error?.message) {
          extraInfo = ` Chi tiết lỗi: "${errData.error.message}"`;
        }
      } catch (e) {}

      if (res.status === 401) {
        throw new Error(`TOKEN_EXPIRED: Phiên xác thực Google của bạn đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại để làm mới danh sách thư mục.${extraInfo}`);
      }

      if (res.status === 403) {
        let errMsg = 'GOOGLE_API_DISABLED: Bạn chưa kích hoạt hoặc cấp đủ quyền truy cập (API) trên Google Cloud Console của dự án của bạn.' + extraInfo;
        throw new Error(errMsg);
      }
      throw new Error(`Không thể tải danh sách thư mục từ Google Drive (Mã lỗi: ${res.status}).${extraInfo}`);
    }
    const data = await res.json();
    const files = data.files || [];
    allFolders = allFolders.concat(files);
    nextPageToken = data.nextPageToken || '';
    pageCount++;
  } while (nextPageToken && pageCount < 10);

  // Sort them alphabetically by name in Vietnamese
  allFolders.sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  // Include real My Drive root folder so users can access Drive root or use the app even with 0 subfolders
  try {
    const rootRes = await fetch(`${DRIVE_API_URL}/files/root?fields=id,name`, {
      headers: getHeaders(token),
    });
    if (rootRes.ok) {
      const rootData = await rootRes.json();
      if (rootData?.id && !allFolders.some((f) => f.id === rootData.id)) {
        allFolders.unshift({
          id: rootData.id,
          name: 'Drive của tôi (Thư mục gốc)',
          parents: [],
        });
      }
    }
  } catch (e) {
    // Ignore if root metadata cannot be fetched
  }

  return allFolders;
};

export interface ScannedDriveItem {
  id: string;
  name: string;
  folderId?: string;
  folderPath?: string;
}

// Helper to query Drive files with pagination and auth error detection
const fetchDriveFilesByQuery = async (
  token: string,
  queryStr: string,
  fields = 'files(id,name,mimeType,parents),nextPageToken',
  maxPages = 10
): Promise<any[]> => {
  let allFiles: any[] = [];
  let nextPageToken = '';
  let pageCount = 0;

  do {
    let url = `${DRIVE_API_URL}/files?q=${encodeURIComponent(queryStr)}&fields=${encodeURIComponent(fields)}&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true`;
    if (nextPageToken) {
      url += `&pageToken=${encodeURIComponent(nextPageToken)}`;
    }

    const res = await fetch(url, { headers: getHeaders(token) });
    if (!res.ok) {
      if (res.status === 401) {
        throw new Error('TOKEN_EXPIRED: Phiên xác thực Google của bạn đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.');
      }
      throw new Error('Không thể tải các tệp trong thư mục đã chọn');
    }
    const data = await res.json();
    allFiles = allFiles.concat(data.files || []);
    nextPageToken = data.nextPageToken || '';
    pageCount++;
  } while (nextPageToken && pageCount < maxPages);

  return allFiles;
};

// 2. Search for Forms and Google Sheets in a selected folder (and optionally all nested subfolders)
export const getFolderContents = async (
  token: string,
  folderId: string,
  options?: { includeSubfolders?: boolean; knownFolders?: DriveFolder[] }
): Promise<{ forms: ScannedDriveItem[]; sheets: ScannedDriveItem[] }> => {
  if (!options?.includeSubfolders) {
    const files = await fetchDriveFilesByQuery(token, `'${folderId}' in parents and trashed = false`);
    const forms = files
      .filter((f: any) => f.mimeType === 'application/vnd.google-apps.form')
      .map((f: any) => ({ id: f.id, name: f.name, folderId, folderPath: '' }));
    const sheets = files
      .filter((f: any) => f.mimeType === 'application/vnd.google-apps.spreadsheet')
      .map((f: any) => ({ id: f.id, name: f.name, folderId, folderPath: '' }));
    return { forms, sheets };
  }

  // Build descendant folder map from knownFolders if available to detect very large subtrees early
  const buildKnownDescendantPaths = (foldersList: DriveFolder[]) => {
    const childrenByParent = new Map<string, DriveFolder[]>();
    foldersList.forEach((f) => {
      (f.parents || []).forEach((pId) => {
        const list = childrenByParent.get(pId) || [];
        list.push(f);
        childrenByParent.set(pId, list);
      });
    });

    const paths = new Map<string, string>([[folderId, '']]);
    const queue: string[] = [folderId];
    while (queue.length > 0) {
      const currId = queue.shift()!;
      const currPath = paths.get(currId) || '';
      const children = childrenByParent.get(currId) || [];
      for (const child of children) {
        if (!paths.has(child.id)) {
          const nextPath = currPath ? `${currPath} / ${child.name}` : child.name;
          paths.set(child.id, nextPath);
          queue.push(child.id);
        }
      }
    }
    return paths;
  };

  const scanViaGlobalFilter = async (folderPaths: Map<string, string>) => {
    const allItems = await fetchDriveFilesByQuery(
      token,
      "(mimeType = 'application/vnd.google-apps.form' or mimeType = 'application/vnd.google-apps.spreadsheet') and trashed = false"
    );
    const formsMap = new Map<string, ScannedDriveItem>();
    const sheetsMap = new Map<string, ScannedDriveItem>();

    for (const f of allItems) {
      const matchedParent = (f.parents || []).find((pId: string) => folderPaths.has(pId));
      if (!matchedParent) continue;
      const item: ScannedDriveItem = {
        id: f.id,
        name: f.name,
        folderId: matchedParent,
        folderPath: folderPaths.get(matchedParent) || '',
      };
      if (f.mimeType === 'application/vnd.google-apps.form') {
        formsMap.set(f.id, item);
      } else if (f.mimeType === 'application/vnd.google-apps.spreadsheet') {
        sheetsMap.set(f.id, item);
      }
    }

    return {
      forms: Array.from(formsMap.values()),
      sheets: Array.from(sheetsMap.values()),
    };
  };

  // Fast path for huge folder trees (e.g., My Drive root with hundreds of subfolders)
  if (options.knownFolders && options.knownFolders.length > 0) {
    const knownPaths = buildKnownDescendantPaths(options.knownFolders);
    if (knownPaths.size > 45) {
      return await scanViaGlobalFilter(knownPaths);
    }
  }

  // Live batched BFS for normal-sized trees (also catches newly created subfolders)
  const formsMap = new Map<string, ScannedDriveItem>();
  const sheetsMap = new Map<string, ScannedDriveItem>();
  const folderPaths = new Map<string, string>([[folderId, '']]);
  let currentLevelIds: string[] = [folderId];
  let depth = 0;
  const CHUNK_SIZE = 12;

  while (currentLevelIds.length > 0 && depth < 15) {
    // If subtree grows unexpectedly large mid-BFS, switch to global filtered scan
    if (folderPaths.size > 60) {
      const freshFolders = options.knownFolders && options.knownFolders.length > 0
        ? options.knownFolders
        : await getDriveFolders(token);
      const fullPaths = buildKnownDescendantPaths(freshFolders);
      // Merge any newly discovered paths from BFS
      folderPaths.forEach((p, id) => {
        if (!fullPaths.has(id)) fullPaths.set(id, p);
      });
      return await scanViaGlobalFilter(fullPaths);
    }

    const nextLevelIds: string[] = [];

    for (let i = 0; i < currentLevelIds.length; i += CHUNK_SIZE) {
      const chunk = currentLevelIds.slice(i, i + CHUNK_SIZE);
      const parentClause = chunk.map((id) => `'${id}' in parents`).join(' or ');
      const queryStr = `(${parentClause}) and trashed = false`;
      const files = await fetchDriveFilesByQuery(token, queryStr);

      for (const f of files) {
        const matchedParent = (f.parents || []).find((pId: string) => folderPaths.has(pId)) || chunk[0];
        const parentPath = folderPaths.get(matchedParent) || '';

        if (f.mimeType === 'application/vnd.google-apps.folder') {
          if (!folderPaths.has(f.id)) {
            const subPath = parentPath ? `${parentPath} / ${f.name}` : f.name;
            folderPaths.set(f.id, subPath);
            nextLevelIds.push(f.id);
          }
        } else if (f.mimeType === 'application/vnd.google-apps.form') {
          if (!formsMap.has(f.id)) {
            formsMap.set(f.id, {
              id: f.id,
              name: f.name,
              folderId: matchedParent,
              folderPath: parentPath,
            });
          }
        } else if (f.mimeType === 'application/vnd.google-apps.spreadsheet') {
          if (!sheetsMap.has(f.id)) {
            sheetsMap.set(f.id, {
              id: f.id,
              name: f.name,
              folderId: matchedParent,
              folderPath: parentPath,
            });
          }
        }
      }
    }

    currentLevelIds = nextLevelIds;
    depth++;
  }

  return {
    forms: Array.from(formsMap.values()),
    sheets: Array.from(sheetsMap.values()),
  };
};

// 3. Get Specific Google Form Information via Google Forms v1 API
export const getFormDetails = async (token: string, formId: string): Promise<GoogleFormInfo> => {
  const url = `${FORMS_API_URL}/forms/${formId}`;
  const res = await fetch(url, { headers: getHeaders(token) });
  if (!res.ok) {
    throw new Error(`Không thể lấy chi tiết biểu mẫu: ${formId}`);
  }
  const data = await res.json();

  // Extract questions
  const questions: Array<{ id: string; title: string; type: string }> = [];
  if (data.items) {
    data.items.forEach((item: any) => {
      if (item.questionItem) {
        const q = item.questionItem.question;
        let qType = 'TEXT';
        if (q.choiceQuestion) qType = q.choiceQuestion.type;
        else if (q.scaleQuestion) qType = 'SCALE';
        else if (q.dateQuestion) qType = 'DATE';
        else if (q.timeQuestion) qType = 'TIME';
        else if (q.fileUploadQuestion) qType = 'FILE';

        questions.push({
          id: q.questionId,
          title: item.title || 'Không có tiêu đề',
          type: qType,
        });
      } else if (item.questionGroupItem && item.questionGroupItem.questions) {
        item.questionGroupItem.questions.forEach((q: any) => {
          questions.push({
            id: q.questionId,
            title: item.title 
              ? `${item.title} [${q.rowQuestion?.title || 'Câu hỏi phụ'}]` 
              : (q.rowQuestion?.title || 'Không có tiêu đề'),
            type: q.choiceQuestion?.type || 'TEXT',
          });
        });
      }
    });
  }

  return {
    id: data.formId,
    title: data.info?.title || 'Biểu mẫu không có tiêu đề',
    description: data.info?.description || '',
    responderUri: data.responderUri || '',
    isAcceptingResponses: data.publishSettings?.publishState?.isAcceptingResponses ?? true,
    linkedSheetId: data.linkedSheetId || null,
    responsesCount: 0, // Will be fetched from sheet or responses API
    questions,
  };
};

// 4. Get Google Form Responses
export const getFormResponses = async (token: string, formId: string): Promise<FormResponseData[]> => {
  const url = `${FORMS_API_URL}/forms/${formId}/responses`;
  const res = await fetch(url, { headers: getHeaders(token) });
  if (res.status === 404 || res.status === 403) {
    // If the Google Form has no responses yet or API requires sheet reading
    return [];
  }
  if (!res.ok) {
    // Return empty array and fallback to Sheets API instead of throwing crash
    console.warn(`Forms Responses API not loaded for ${formId}, will fallback to Google Sheets.`);
    return [];
  }
  const data = await res.json();
  const rawResponses = data.responses || [];

  return rawResponses.map((r: any) => {
    const answers: Record<string, string> = {};
    if (r.answers) {
      Object.keys(r.answers).forEach((qId) => {
        const textAnsList = r.answers[qId].textAnswers?.answers || [];
        answers[qId] = textAnsList.map((a: any) => a.value).join(', ');
      });
    }

    return {
      responseId: r.responseId,
      timestamp: r.createTime,
      email: r.respondentEmail || 'Ẩn danh',
      answers,
    };
  });
};

// 5. Read Excel-like Google Sheet Values representing form responses
export const getLinkedSheetData = async (
  token: string,
  spreadsheetId: string,
  formTitle?: string,
  range?: string
): Promise<{ headers: string[]; rows: string[][]; sheetTitle: string }> => {
  if (!spreadsheetId || spreadsheetId === 'undefined' || spreadsheetId === 'null') {
    throw new Error('Mã ID trang tính không hợp lệ hoặc rỗng. Hãy kiểm tra liên kết của biểu mẫu.');
  }

  let bestSheetTitle = '';
  let maxColCount = 60;
  let maxRowCount = 5000;
  let availableTabs: Array<{ title: string; colCount: number; rowCount: number }> = [];

  // Step 1: Fetch spreadsheet metadata to discover exact tab names and grid dimensions
  const metaUrl = `${SHEETS_API_URL}/${spreadsheetId}?fields=sheets(properties(title,gridProperties(rowCount,columnCount)))`;
  let metaRes: Response;
  try {
    metaRes = await fetchWithRetry(metaUrl, { headers: getHeaders(token) });
  } catch (metaErr: any) {
    if (metaErr?.message === 'Failed to fetch') {
      throw new Error('Không thể kết nối đến máy chủ Google Sheets (mất mạng hoặc bị chặn). Vui lòng kiểm tra kết nối Internet.');
    }
    throw metaErr;
  }

  if (metaRes.status === 401) {
    throw new Error('TOKEN_EXPIRED: Phiên xác thực Google đã hết hạn. Vui lòng đăng nhập lại.');
  }
  if (metaRes.status === 403) {
    throw new Error('Bạn không có quyền truy cập tệp Google Sheets liên kết (HTTP 403). Vui lòng kiểm tra quyền chia sẻ của trang tính.');
  }
  if (metaRes.status === 404) {
    throw new Error('Không tìm thấy tệp Google Sheets liên kết (HTTP 404). Tệp có thể đã bị xóa hoặc chuyển vị trí.');
  }

  if (metaRes.ok) {
    const metaData = await metaRes.json();
    const sheets: any[] = Array.isArray(metaData.sheets) ? metaData.sheets : [];
    availableTabs = sheets
      .filter((s: any) => s?.properties?.title)
      .map((s: any) => ({
        title: String(s.properties.title),
        colCount: Math.min(200, Math.max(26, Number(s?.properties?.gridProperties?.columnCount) || 60)),
        rowCount: Math.min(50000, Math.max(500, Number(s?.properties?.gridProperties?.rowCount) || 5000)),
      }));

    if (sheets.length > 0) {
      let matchedSheet: any = sheets[0];

      if (formTitle) {
        const normalizeStr = (str: string) =>
          (str || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/[^a-z0-9]/g, '');

        const normForm = normalizeStr(formTitle);

        // 1. Exact normalized match
        matchedSheet =
          sheets.find((sheet: any) => normalizeStr(sheet.properties?.title || '') === normForm) ||
          // 2. Substring match
          sheets.find((sheet: any) => {
            const normSheet = normalizeStr(sheet.properties?.title || '');
            return normSheet && normForm && (normSheet.includes(normForm) || normForm.includes(normSheet));
          });

        // 3. Stripped prefix match
        if (!matchedSheet) {
          const cleanForm = formTitle
            .toLowerCase()
            .replace('quy trình kỹ thuật', '')
            .replace('quy trình', '')
            .replace('đánh giá', '')
            .trim();
          if (cleanForm.length > 2) {
            const normCleanForm = normalizeStr(cleanForm);
            matchedSheet = sheets.find((sheet: any) => {
              const normSheet = normalizeStr(sheet.properties?.title || '');
              return normSheet && normCleanForm && (normSheet.includes(normCleanForm) || normCleanForm.includes(normSheet));
            });
          }
        }

        // 4. Prefer standard Google Form response tabs before blindly picking tab 0
        if (!matchedSheet) {
          matchedSheet =
            sheets.find((sheet: any) => {
              const nt = normalizeStr(sheet.properties?.title || '');
              return nt.includes('formresponses') || nt.includes('cautraloibieumau') || nt.includes('phanhoi');
            }) || sheets[0];
        }
      }

      bestSheetTitle = matchedSheet?.properties?.title || '';
      maxColCount = Math.min(200, Math.max(26, Number(matchedSheet?.properties?.gridProperties?.columnCount) || 60));
      maxRowCount = Math.min(50000, Math.max(500, Number(matchedSheet?.properties?.gridProperties?.rowCount) || 5000));
    }
  } else {
    console.warn(`Lỗi lấy metadata Google Sheets (HTTP ${metaRes.status}). Sẽ thử đọc phạm vi mặc định.`);
  }

  const colToLetter = (n: number): string => {
    let s = '';
    let num = n;
    while (num > 0) {
      const mod = (num - 1) % 26;
      s = String.fromCharCode(65 + mod) + s;
      num = Math.floor((num - 1) / 26);
    }
    return s || 'Z';
  };

  // Build candidate ranges: caller explicit range, matched tab (escaped single quotes), then fallback tab names
  const escapeTab = (name: string) => `'${name.replace(/'/g, "''")}'`;
  const endCol = colToLetter(maxColCount);
  const candidateRanges: Array<{ rangeStr: string; title: string }> = [];

  if (range) {
    candidateRanges.push({
      rangeStr: range,
      title: range.split('!')[0].replace(/^'|'$/g, '').replace(/''/g, "'"),
    });
  } else if (bestSheetTitle) {
    candidateRanges.push({
      rangeStr: `${escapeTab(bestSheetTitle)}!A1:${endCol}${maxRowCount}`,
      title: bestSheetTitle,
    });
    // Also try first tab if matched tab differed, using its own exact grid bounds
    const firstTab = availableTabs[0];
    if (firstTab && firstTab.title !== bestSheetTitle) {
      candidateRanges.push({
        rangeStr: `${escapeTab(firstTab.title)}!A1:${colToLetter(firstTab.colCount)}${firstTab.rowCount}`,
        title: firstTab.title,
      });
    }
  } else {
    candidateRanges.push({ rangeStr: `'Form Responses 1'!A1:Z5000`, title: 'Form Responses 1' });
    candidateRanges.push({ rangeStr: `'Câu trả lời biểu mẫu 1'!A1:Z5000`, title: 'Câu trả lời biểu mẫu 1' });
  }

  let lastError: Error | null = null;
  for (const cand of candidateRanges) {
    const url = `${SHEETS_API_URL}/${spreadsheetId}/values/${encodeURIComponent(cand.rangeStr)}?valueRenderOption=FORMATTED_VALUE`;
    try {
      const res = await fetchWithRetry(url, { headers: getHeaders(token) });
      if (res.status === 401) {
        throw new Error('TOKEN_EXPIRED: Phiên xác thực Google đã hết hạn. Vui lòng đăng nhập lại.');
      }
      if (res.status === 403) {
        throw new Error('Bạn không có quyền truy cập trang tính chứa câu trả lời (HTTP 403). Vui lòng kiểm tra quyền chia sẻ của tệp Google Sheets.');
      }
      if (res.status === 404) {
        throw new Error('Không tìm thấy tệp Google Sheets liên kết (HTTP 404).');
      }
      if (!res.ok) {
        lastError = new Error(`Không thể đọc dữ liệu tab "${cand.title}" trong Google Sheets (HTTP ${res.status}).`);
        continue;
      }
      const data = await res.json();
      const values: string[][] = Array.isArray(data.values) ? data.values : [];

      if (values.length === 0) {
        return { headers: [], rows: [], sheetTitle: cand.title };
      }

      const headers = (values[0] || []).map((h) => String(h ?? ''));
      const rows = values
        .slice(1)
        .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '')) : []))
        .filter((r) => r.some((cell) => cell.trim().length > 0));

      return {
        headers,
        rows,
        sheetTitle: cand.title,
      };
    } catch (err: any) {
      if (err?.message?.includes('TOKEN_EXPIRED') || err?.message?.includes('HTTP 403') || err?.message?.includes('HTTP 404')) {
        throw err;
      }
      if (err?.message === 'Failed to fetch') {
        throw new Error('Không thể kết nối đến máy chủ Google Sheets (Failed to fetch). Vui lòng kiểm tra kết nối mạng.');
      }
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError || new Error('Không thể đọc dữ liệu từ tệp Google Sheets liên kết.');
};

// 6. Delete a specific response row in Google Sheets
export const deleteSheetRow = async (
  token: string,
  spreadsheetId: string,
  sheetName: string,
  rowIndex: number // 1-indexed (with respect to Google Sheet, header is row 1, first data is row 2)
): Promise<boolean> => {
  // We need to resolve Sheet ID (gids) of the sheetName first
  const metaUrl = `${SHEETS_API_URL}/${spreadsheetId}?fields=sheets(properties(title,sheetId))`;
  const metaRes = await fetch(metaUrl, { headers: getHeaders(token) });
  if (!metaRes.ok) throw new Error('Không thể tải metadata của Google Sheet');
  const metaData = await metaRes.json();
  const matchingSheet = metaData.sheets?.find((s: any) => s.properties.title === sheetName);
  const sheetId = matchingSheet ? matchingSheet.properties.sheetId : 0;

  const url = `${SHEETS_API_URL}/${spreadsheetId}:batchUpdate`;
  const body = {
    requests: [
      {
        deleteDimension: {
          range: {
            sheetId: sheetId,
            dimension: 'ROWS',
            startIndex: rowIndex, // inclusive (0-based, so row 2 is index 1)
            endIndex: rowIndex + 1, // exclusive
          },
        },
      },
    ],
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify(body),
  });

  return res.ok;
};

// 6b. Delete multiple response rows in Google Sheets in a single batch update with index-shift safety
export const deleteSheetRows = async (
  token: string,
  spreadsheetId: string,
  sheetName: string,
  rowIndices: number[] // 0-indexed relative to data rows array (0 matches Sheet row index 1)
): Promise<boolean> => {
  if (rowIndices.length === 0) return true;

  const metaUrl = `${SHEETS_API_URL}/${spreadsheetId}?fields=sheets(properties(title,sheetId))`;
  const metaRes = await fetch(metaUrl, { headers: getHeaders(token) });
  if (!metaRes.ok) throw new Error('Không thể tải metadata của Google Sheet');
  const metaData = await metaRes.json();
  const matchingSheet = metaData.sheets?.find((s: any) => s.properties.title === sheetName);
  const sheetId = matchingSheet ? matchingSheet.properties.sheetId : 0;

  // Filter valid 0-based indices, deduplicate, and convert to 1-based sheet row indices (row 2 = index 1)
  // MUST sort indices in descending order before constructing delete requests to maintain index-shift safety
  const uniqueValidIndices = Array.from(
    new Set(rowIndices.filter((idx) => Number.isInteger(idx) && idx >= 0))
  );
  if (uniqueValidIndices.length === 0) return true;

  const sortedSheetIndices = uniqueValidIndices
    .map((idx) => idx + 1)
    .sort((a, b) => b - a);

  const requests = sortedSheetIndices.map(sheetIdx => ({
    deleteDimension: {
      range: {
        sheetId: sheetId,
        dimension: 'ROWS',
        startIndex: sheetIdx,
        endIndex: sheetIdx + 1,
      },
    },
  }));

  const url = `${SHEETS_API_URL}/${spreadsheetId}:batchUpdate`;
  const body = { requests };

  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify(body),
  });

  return res.ok;
};

// Delete all response rows in Google Sheets (clearing everything below header)
export const deleteAllSheetResponses = async (
  token: string,
  spreadsheetId: string,
  sheetName: string,
  rowCount: number
): Promise<boolean> => {
  if (rowCount <= 0) return true;

  // Sanitize sheet title by removing outer single quotes if they exist, then wrap in single quotes
  const sanitizedSheetName = sheetName.replace(/'/g, '');
  const range = `'${sanitizedSheetName}'!A2:ZZ100000`;
  const url = `${SHEETS_API_URL}/${spreadsheetId}/values/${encodeURIComponent(range)}:clear`;

  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
  });

  return res.ok;
};

// 7. Load / Save configuration inside the Google Drive folder safely in a (.gform_manager_settings.json) file
// This makes our app truly multi-device synchronized and storage-independent!
export const loadFolderSettings = async (
  token: string,
  folderId: string
): Promise<{ settings: Record<string, FormConfigSettings>; fileId: string | null }> => {
  const query = encodeURIComponent(`'${folderId}' in parents and name = '.gform_manager_settings.json' and trashed = false`);
  const url = `${DRIVE_API_URL}/files?q=${query}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`;

  const res = await fetch(url, { headers: getHeaders(token) });
  if (!res.ok) return { settings: {}, fileId: null };

  const data = await res.json();
  const files = data.files || [];

  if (files.length === 0) {
    return { settings: {}, fileId: null };
  }

  const fileId = files[0].id;
  // Fetch file content
  const contentUrl = `${DRIVE_API_URL}/files/${fileId}?alt=media&supportsAllDrives=true`;
  const contentRes = await fetch(contentUrl, { headers: getHeaders(token) });
  if (!contentRes.ok) return { settings: {}, fileId };

  try {
    const settings = await contentRes.json();
    return { settings, fileId };
  } catch (e) {
    return { settings: {}, fileId };
  }
};

export const saveFolderSettings = async (
  token: string,
  folderId: string,
  settings: Record<string, FormConfigSettings>,
  fileId: string | null
): Promise<string> => {
  const boundary = 'foo_bar_baz';
  
  if (fileId) {
    // Update existing configuration file
    const url = `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=multipart&supportsAllDrives=true`;
    const metadata = { name: '.gform_manager_settings.json' };
    
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
      metadata
    )}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(
      settings
    )}\r\n--${boundary}--`;

    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });

    if (!res.ok) {
      throw new Error('Không thể lưu cấu hình cập nhật lên Google Drive');
    }
    const data = await res.json();
    return data.id;
  } else {
    // Create new configuration file
    const url = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true';
    const metadata = {
      name: '.gform_manager_settings.json',
      parents: [folderId],
    };

    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
      metadata
    )}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(
      settings
    )}\r\n--${boundary}--`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });

    if (!res.ok) {
      throw new Error('Không thể tạo tệp cấu hình trên Google Drive');
    }
    const data = await res.json();
    return data.id;
  }
};

// 8. Close / Open Google Form Accepting response via Forms API v1 setPublishSettings
export const toggleFormAcceptingStatus = async (
  token: string,
  formId: string,
  isAccepting: boolean
): Promise<boolean> => {
  try {
    const getRes = await fetch(`${FORMS_API_URL}/forms/${formId}`, {
      headers: getHeaders(token),
    });
    if (!getRes.ok) return false;
    const formData = await getRes.json();

    // Legacy forms without publishSettings rely on Apps Script FormApp.setAcceptingResponses
    if (!formData?.publishSettings?.publishState) {
      return true;
    }

    const patchRes = await fetch(`${FORMS_API_URL}/forms/${formId}:setPublishSettings`, {
      method: 'POST',
      headers: getHeaders(token),
      body: JSON.stringify({
        publishSettings: {
          publishState: {
            isPublished: true,
            isAcceptingResponses: isAccepting,
          },
        },
        updateMask: 'publishState',
      }),
    });

    return patchRes.ok;
  } catch (e) {
    console.error('Lỗi khi cập nhật trạng thái nhận phản hồi trực tiếp qua Forms API:', e);
    return false;
  }
};

export type DirectPermissionRole = 'responder' | 'reader' | 'writer';

// Ensure Google Form is published so Drive API accepts view='published' responder permissions
export const ensureFormPublished = async (
  token: string,
  formId: string
): Promise<void> => {
  try {
    const res = await fetch(`${FORMS_API_URL}/forms/${formId}`, {
      headers: getHeaders(token),
    });
    if (!res.ok) return;
    const data = await res.json();
    const publishState = data?.publishSettings?.publishState;
    if (publishState && publishState.isPublished === false) {
      await fetch(`${FORMS_API_URL}/forms/${formId}:setPublishSettings`, {
        method: 'POST',
        headers: getHeaders(token),
        body: JSON.stringify({
          publishSettings: {
            publishState: {
              isPublished: true,
              isAcceptingResponses: publishState.isAcceptingResponses ?? true,
            },
          },
          updateMask: 'publishState',
        }),
      });
    }
  } catch (e) {
    console.warn(`Không thể kiểm tra/bật publishSettings cho form ${formId}:`, e);
  }
};

const fetchPermissionsPageList = async (
  token: string,
  formId: string,
  includePublishedView: boolean
): Promise<{permissions: FormPermission[]; status: number}> => {
  const collected: FormPermission[] = [];
  let pageToken: string | undefined = undefined;
  let lastStatus = 200;

  do {
    const params = new URLSearchParams({
      pageSize: '100',
      fields: 'nextPageToken,permissions(id,type,role,emailAddress,displayName,view)',
      supportsAllDrives: 'true',
    });
    if (includePublishedView) {
      params.set('includePermissionsForView', 'published');
    }
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const url = `${DRIVE_API_URL}/files/${formId}/permissions?${params.toString()}`;
    const res = await fetch(url, {
      headers: getHeaders(token),
      cache: 'no-store',
    });
    lastStatus = res.status;

    if (!res.ok) {
      return {permissions: collected, status: res.status};
    }

    const data = await res.json();
    if (Array.isArray(data.permissions)) {
      collected.push(...data.permissions);
    }
    pageToken = data.nextPageToken || undefined;
  } while (pageToken);

  return {permissions: collected, status: lastStatus};
};

// 9. Get Form Permissions (merges standard file ACLs and Google Forms published responder permissions)
export const getFormPermissions = async (
  token: string,
  formId: string
): Promise<FormPermission[]> => {
  const [publishedResult, standardResult] = await Promise.all([
    fetchPermissionsPageList(token, formId, true),
    fetchPermissionsPageList(token, formId, false),
  ]);

  // Surface token expiration or fatal permission failures cleanly
  if (publishedResult.status === 401 || standardResult.status === 401) {
    throw new Error('TOKEN_EXPIRED: Phiên xác thực Google đã hết hạn.');
  }

  if (publishedResult.status >= 400 && standardResult.status >= 400) {
    throw new Error(`error_${standardResult.status}`);
  }

  const merged = new Map<string, FormPermission>();

  for (const perm of standardResult.permissions) {
    if (perm?.id) merged.set(perm.id, perm);
  }

  for (const perm of publishedResult.permissions) {
    if (!perm?.id) continue;
    const existing = merged.get(perm.id);
    if (!existing) {
      merged.set(perm.id, perm);
    } else {
      merged.set(perm.id, {
        ...existing,
        ...perm,
        view: perm.view || existing.view,
      });
    }
  }

  const roleOrder = (p: FormPermission): number => {
    if (p.role === 'owner') return 0;
    if (p.role === 'writer' || p.role === 'editor') return 1;
    if (p.role === 'reader' && p.view === 'published') return 2;
    if (p.role === 'reader' || p.role === 'viewer') return 3;
    return 4;
  };

  return Array.from(merged.values()).sort((a, b) => roleOrder(a) - roleOrder(b));
};

const matchesDirectRole = (perm: FormPermission, targetRole: DirectPermissionRole): boolean => {
  if (targetRole === 'responder') {
    return perm.role === 'reader' && perm.view === 'published';
  }
  if (targetRole === 'writer') {
    return perm.role === 'writer' && perm.view !== 'published';
  }
  return perm.role === 'reader' && perm.view !== 'published';
};

const buildUserPermissionBody = (emailAddress: string, targetRole: DirectPermissionRole) => {
  if (targetRole === 'responder') {
    return {
      role: 'reader',
      view: 'published',
      type: 'user',
      emailAddress,
    };
  }
  if (targetRole === 'writer') {
    return {
      role: 'writer',
      type: 'user',
      emailAddress,
    };
  }
  return {
    role: 'reader',
    type: 'user',
    emailAddress,
  };
};

// 10. Add or Replace Form Permission (Grant responder [view=published], viewer, or writer access)
export const addFormPermission = async (
  token: string,
  formId: string,
  emailAddress: string,
  targetRole: DirectPermissionRole = 'responder'
): Promise<FormPermission> => {
  const emailNormalized = emailAddress.trim().toLowerCase();

  if (targetRole === 'responder') {
    await ensureFormPublished(token, formId);
  }

  const currentPerms = await getFormPermissions(token, formId);
  const existingForUser = currentPerms.filter(
    (p) =>
      p.type === 'user' &&
      p.role !== 'owner' &&
      (p.emailAddress || '').toLowerCase() === emailNormalized
  );

  const alreadyMatching = existingForUser.find((p) => matchesDirectRole(p, targetRole));
  if (alreadyMatching) {
    // Clean up any other conflicting role entries (e.g. an old Viewer permission alongside Responder)
    const conflicting = existingForUser.filter((p) => p.id !== alreadyMatching.id);
    for (const oldPerm of conflicting) {
      await deleteFormPermission(token, formId, oldPerm.id).catch(() => {});
    }
    return alreadyMatching;
  }

  const url = `${DRIVE_API_URL}/files/${formId}/permissions?sendNotificationEmail=false&supportsAllDrives=true`;
  const payload = buildUserPermissionBody(emailNormalized, targetRole);

  let res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify(payload),
  });

  if (res.ok) {
    const created: FormPermission = await res.json();
    // Remove old conflicting permissions for this user (e.g. previous Viewer/Editor role)
    for (const oldPerm of existingForUser) {
      if (oldPerm.id !== created.id) {
        await deleteFormPermission(token, formId, oldPerm.id).catch(() => {});
      }
    }
    return created;
  }

  // If POST failed while user already had another permission on this form, remove old permissions first then retry
  if (existingForUser.length > 0) {
    for (const oldPerm of existingForUser) {
      await deleteFormPermission(token, formId, oldPerm.id).catch(() => {});
    }
    res = await fetch(url, {
      method: 'POST',
      headers: getHeaders(token),
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      return await res.json();
    }
  }

  const errText = await res.text();
  throw new Error(`error_${res.status}: ${errText}`);
};

// 11. Delete Form Permission (Remove responder, viewer, or writer access)
export const deleteFormPermission = async (
  token: string,
  formId: string,
  permissionId: string
): Promise<boolean> => {
  const url = `${DRIVE_API_URL}/files/${formId}/permissions/${permissionId}?supportsAllDrives=true`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: getHeaders(token),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`error_${res.status}: ${errText}`);
  }
  return true;
};

// 12. Set or Change General Access (Independent controls for Editor view vs Responder published view)
export const updateFormGeneralAccess = async (
  token: string,
  formId: string,
  target: 'editor' | 'respondent',
  isPublic: boolean
): Promise<boolean> => {
  try {
    if (target === 'respondent' && isPublic) {
      await ensureFormPublished(token, formId);
    }

    // 1. Fetch current permissions including published view
    const permissions = await getFormPermissions(token, formId);

    if (target === 'respondent') {
      // Remove existing 'anyone' published responder permissions (and any legacy Drive 'anyone' reader without view)
      const respondentPerms = permissions.filter(
        (p) =>
          p.type === 'anyone' &&
          (p.view === 'published' || (p.view !== 'published' && (p.role === 'reader' || p.role === 'viewer')))
      );
      for (const perm of respondentPerms) {
        await deleteFormPermission(token, formId, perm.id);
      }

      if (isPublic) {
        const url = `${DRIVE_API_URL}/files/${formId}/permissions?supportsAllDrives=true`;
        const res = await fetch(url, {
          method: 'POST',
          headers: getHeaders(token),
          body: JSON.stringify({
            role: 'reader',
            view: 'published',
            type: 'anyone',
          }),
        });
        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`error_${res.status}: ${errText}`);
        }
      }
    } else {
      // Remove existing 'anyone' editor permissions without disturbing published responder permission
      const editorPerms = permissions.filter(
        (p) => p.type === 'anyone' && p.view !== 'published' && (p.role === 'writer' || p.role === 'editor')
      );
      for (const perm of editorPerms) {
        await deleteFormPermission(token, formId, perm.id);
      }

      if (isPublic) {
        const url = `${DRIVE_API_URL}/files/${formId}/permissions?supportsAllDrives=true`;
        const res = await fetch(url, {
          method: 'POST',
          headers: getHeaders(token),
          body: JSON.stringify({
            role: 'writer',
            type: 'anyone',
          }),
        });
        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`error_${res.status}: ${errText}`);
        }
      }
    }

    return true;
  } catch (error) {
    console.error("Lỗi khi cập nhật Quyền truy cập chung:", error);
    throw error;
  }
};

// 13. Create Google Form via Forms REST API
export const createFormREST = async (
  token: string,
  title: string
): Promise<{ formId: string; responderUri: string }> => {
  const cleanTitle = (title || 'Biểu mẫu mới').replace(/[\r\n]+/g, ' ').trim() || 'Biểu mẫu mới';
  const url = `${FORMS_API_URL}/forms`;
  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify({
      info: {
        title: cleanTitle,
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`error_create_form_${res.status}: ${errText}`);
  }
  const data = await res.json();
  return {
    formId: data.formId,
    responderUri: data.responderUri,
  };
};

// 14. Add Questions (and optional Sections, Quiz grading, Checkboxes multi-answer, Feedback, Shuffle Options) via Forms REST API BatchUpdate
export interface FormQuestionRESTInput {
  title: string;
  type: string;
  options?: string[];
  required: boolean;
  points?: number;
  correctAnswer?: string;
  correctAnswers?: string[];
  explanation?: string;
  isSectionHeader?: boolean;
  description?: string;
}

export interface AddQuestionsRESTOptions {
  isQuiz?: boolean;
  shuffleOptions?: boolean;
  collectEmail?: boolean;
}

export const addQuestionsREST = async (
  token: string,
  formId: string,
  questions: FormQuestionRESTInput[],
  description?: string,
  options?: AddQuestionsRESTOptions
): Promise<boolean> => {
  if (questions.length === 0 && !description) return true;
  const url = `${FORMS_API_URL}/forms/${formId}:batchUpdate`;

  const requests: any[] = [];

  if (description) {
    requests.push({
      updateFormInfo: {
        info: {
          description: description,
        },
        updateMask: 'description',
      },
    });
  }

  const hasQuiz =
    options?.isQuiz === true || questions.some((q) => !q.isSectionHeader && q.points !== undefined && q.points > 0);

  if (hasQuiz) {
    requests.push({
      updateSettings: {
        settings: {
          quizSettings: {
            isQuiz: true,
          },
        },
        updateMask: 'quizSettings.isQuiz',
      },
    });
  }

  questions.forEach((q, index) => {
    // Support Google Form Sections (pageBreakItem)
    if (q.isSectionHeader || q.type === 'SECTION') {
      const cleanSectionTitle = (q.title || `Phần ${index + 1}`).replace(/[\r\n]+/g, ' ').trim();
      const sectionItem: any = {
        title: cleanSectionTitle,
        pageBreakItem: {},
      };
      if (q.description && q.description.trim()) {
        sectionItem.description = q.description.trim();
      }
      requests.push({
        createItem: {
          item: sectionItem,
          location: {
            index,
          },
        },
      });
      return;
    }

    const isChoice = q.type === 'MULTIPLE_CHOICE' || q.type === 'CHECKBOX' || q.type === 'DROP_DOWN';
    const cleanQTitle = (q.title || `Câu hỏi ${index + 1}`).replace(/[\r\n]+/g, ' ').trim() || `Câu hỏi ${index + 1}`;

    const questionItem: any = {
      required: q.required,
    };

    let uniqueOptions: string[] = [];

    if (isChoice) {
      let apiType = 'RADIO';
      if (q.type === 'CHECKBOX') apiType = 'CHECKBOX';
      if (q.type === 'DROP_DOWN') apiType = 'DROP_DOWN';

      const cleanedOpts = (q.options || [])
        .map((opt) => (opt || '').replace(/[\r\n]+/g, ' ').trim())
        .filter(Boolean);
      uniqueOptions = Array.from(new Set(cleanedOpts));
      if (uniqueOptions.length === 0) {
        uniqueOptions = ['Lựa chọn 1'];
      }

      questionItem.choiceQuestion = {
        type: apiType,
        options: uniqueOptions.map((opt) => ({ value: opt })),
        ...(options?.shuffleOptions && q.type !== 'DROP_DOWN' ? { shuffle: true } : {}),
      };
    } else {
      questionItem.textQuestion = {
        paragraph: q.type === 'PARAGRAPH',
      };
    }

    const hasGradingPoints = q.points !== undefined && q.points > 0;
    const rawCorrectList =
      Array.isArray(q.correctAnswers) && q.correctAnswers.length > 0
        ? q.correctAnswers
        : q.correctAnswer
        ? [q.correctAnswer]
        : [];
    const cleanedCorrects = Array.from(
      new Set(rawCorrectList.map((c) => (c || '').replace(/[\r\n]+/g, ' ').trim()).filter(Boolean))
    );

    if (hasQuiz && (hasGradingPoints || cleanedCorrects.length > 0 || q.explanation)) {
      const grading: any = {
        pointValue: hasGradingPoints ? Math.max(0, Math.round(q.points!)) : 0,
      };

      if (cleanedCorrects.length > 0) {
        if (isChoice) {
          const validMatches = cleanedCorrects.filter((c) => uniqueOptions.includes(c));
          if (validMatches.length > 0) {
            grading.correctAnswers = {
              answers: (q.type === 'CHECKBOX' ? validMatches : [validMatches[0]]).map((value) => ({ value })),
            };
          }
        } else if (q.type !== 'PARAGRAPH') {
          grading.correctAnswers = {
            answers: [{ value: cleanedCorrects[0] }],
          };
        }
      }

      if (q.explanation && q.explanation.trim()) {
        if (isChoice) {
          grading.whenRight = { text: q.explanation.trim() };
          grading.whenWrong = { text: q.explanation.trim() };
        } else {
          grading.generalFeedback = { text: q.explanation.trim() };
        }
      }

      questionItem.grading = grading;
    }

    requests.push({
      createItem: {
        item: {
          title: cleanQTitle,
          questionItem: {
            question: questionItem,
          },
        },
        location: {
          index,
        },
      },
    });
  });

  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify({ requests }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`error_add_questions_${res.status}: ${errText}`);
  }

  // Optional best-effort email collection setting (some personal accounts/APIs reject emailCollectionType)
  if (options?.collectEmail) {
    try {
      await fetch(url, {
        method: 'POST',
        headers: getHeaders(token),
        body: JSON.stringify({
          requests: [
            {
              updateSettings: {
                settings: {
                  emailCollectionType: 'RESPONDER_INPUT',
                },
                updateMask: 'emailCollectionType',
              },
            },
          ],
        }),
      });
    } catch {
      // Non-fatal: caller displays note to verify email collection setting if needed
    }
  }

  return true;
};

// 14b. Verify a newly created Google Form directly from Google Forms v1 API
export const verifyCreatedFormREST = async (
  token: string,
  formId: string
): Promise<{
  verified: boolean;
  actualQuestionCount?: number;
  actualIsQuiz?: boolean;
  responderUri?: string;
  warning?: string;
}> => {
  try {
    const res = await fetch(`${FORMS_API_URL}/forms/${formId}`, {
      headers: getHeaders(token),
      cache: 'no-store',
    });
    if (!res.ok) {
      return {
        verified: false,
        warning: `Không thể đọc lại biểu mẫu để đối soát (HTTP ${res.status}).`,
      };
    }
    const data = await res.json();
    const items: any[] = Array.isArray(data.items) ? data.items : [];
    const actualQuestionCount = items.filter((it) => Boolean(it.questionItem)).length;
    const actualIsQuiz = Boolean(data.settings?.quizSettings?.isQuiz);
    return {
      verified: true,
      actualQuestionCount,
      actualIsQuiz,
      responderUri: data.responderUri,
    };
  } catch (err: any) {
    return {
      verified: false,
      warning: err?.message || 'Lỗi kết nối khi kiểm tra lại biểu mẫu sau khi tạo.',
    };
  }
};

// 15. Create Google Spreadsheet via Drive REST API
export const createSpreadsheetREST = async (
  token: string,
  title: string,
  folderId: string
): Promise<string> => {
  const url = `${DRIVE_API_URL}/files?supportsAllDrives=true`;
  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(token),
    body: JSON.stringify({
      name: title,
      mimeType: 'application/vnd.google-apps.spreadsheet',
      parents: [folderId],
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`error_create_sheet_${res.status}: ${errText}`);
  }
  const data = await res.json();
  return data.id;
};

// 16. Move file to folder via Drive REST API
export const moveFileToFolder = async (
  token: string,
  fileId: string,
  folderId: string
): Promise<boolean> => {
  try {
    // First, fetch current parents
    const getUrl = `${DRIVE_API_URL}/files/${fileId}?fields=parents&supportsAllDrives=true`;
    const getRes = await fetch(getUrl, { headers: getHeaders(token) });
    if (!getRes.ok) {
      throw new Error(`error_fetch_parents_${getRes.status}`);
    }
    const getData = await getRes.json();
    const currentParents = (getData.parents || []).join(',');

    // Move the file
    const patchUrl = `${DRIVE_API_URL}/files/${fileId}?addParents=${folderId}&removeParents=${currentParents}&supportsAllDrives=true`;
    const patchRes = await fetch(patchUrl, {
      method: 'PATCH',
      headers: getHeaders(token),
    });
    return patchRes.ok;
  } catch (err) {
    console.warn("Lỗi khi di chuyển tệp tin vào thư mục:", err);
    return false;
  }
};

// =========================================================================
// HOSPITAL QUALITY ANALYTICS — LARGE-SCALE PAGINATED DATA COLLECTORS
// =========================================================================

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  maxRetries = 2
): Promise<Response> {
  let lastErr: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, init);
      if (
        (res.status === 429 || res.status === 500 || res.status === 502 || res.status === 503 || res.status === 504) &&
        attempt < maxRetries
      ) {
        await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt)));
        continue;
      }
    }
  }
  throw lastErr || new Error('Lỗi kết nối mạng tới Google API.');
}

/**
 * Fetch ALL responses of a Google Form across all pages using nextPageToken.
 */
export const getFormResponsesAll = async (
  token: string,
  formId: string,
  maxPages = 100
): Promise<{
  responses: Array<{
    responseId: string;
    createTime: string;
    lastSubmittedTime?: string;
    respondentEmail: string;
    totalScore?: number;
    answers: Record<string, string>;
  }>;
  error?: string;
}> => {
  const results: Array<{
    responseId: string;
    createTime: string;
    lastSubmittedTime?: string;
    respondentEmail: string;
    totalScore?: number;
    answers: Record<string, string>;
  }> = [];
  let pageToken = '';
  let page = 0;

  try {
    do {
      let url = `${FORMS_API_URL}/forms/${formId}/responses?pageSize=100`;
      if (pageToken) {
        url += `&pageToken=${encodeURIComponent(pageToken)}`;
      }
      const res = await fetchWithRetry(url, { headers: getHeaders(token) });
      if (res.status === 401) {
        return {
          responses: results,
          error: 'TOKEN_EXPIRED: Phiên xác thực Google đã hết hạn. Vui lòng đăng nhập lại.',
        };
      }
      if (res.status === 404 || res.status === 403) {
        return { responses: results };
      }
      if (!res.ok) {
        return {
          responses: results,
          error: `Không thể đọc phản hồi Forms API (HTTP ${res.status}).`,
        };
      }

      const data = await res.json();
      const rawResponses: any[] = Array.isArray(data.responses) ? data.responses : [];
      for (const r of rawResponses) {
        const answers: Record<string, string> = {};
        if (r.answers && typeof r.answers === 'object') {
          Object.keys(r.answers).forEach((qId) => {
            const textAnsList = r.answers[qId]?.textAnswers?.answers || [];
            answers[qId] = textAnsList.map((a: any) => String(a.value ?? '')).join(', ');
          });
        }
        results.push({
          responseId: String(r.responseId || ''),
          createTime: String(r.createTime || r.lastSubmittedTime || ''),
          lastSubmittedTime: r.lastSubmittedTime ? String(r.lastSubmittedTime) : undefined,
          respondentEmail: r.respondentEmail ? String(r.respondentEmail) : '',
          totalScore: typeof r.totalScore === 'number' ? r.totalScore : undefined,
          answers,
        });
      }

      pageToken = data.nextPageToken || '';
      page += 1;
    } while (pageToken && page < maxPages);

    return { responses: results };
  } catch (err: any) {
    return {
      responses: results,
      error: err?.message || 'Lỗi khi tải phản hồi từ Google Forms API.',
    };
  }
};

/**
 * Read ALL rows & columns from the matching tab of a linked Google Sheet (beyond Z500).
 */
export const getLinkedSheetDataFull = async (
  token: string,
  spreadsheetId: string,
  formTitle?: string
): Promise<{ headers: string[]; rows: string[][]; sheetTitle: string }> => {
  if (!spreadsheetId || spreadsheetId === 'undefined' || spreadsheetId === 'null') {
    throw new Error('Mã ID Google Sheet không hợp lệ.');
  }

  let bestSheetTitle = 'Form Responses 1';
  let colCount = 60;
  let rowCount = 10000;

  const metaUrl = `${SHEETS_API_URL}/${spreadsheetId}?fields=sheets(properties(title,gridProperties(rowCount,columnCount)))`;
  const metaRes = await fetchWithRetry(metaUrl, { headers: getHeaders(token) });
  if (metaRes.status === 401) {
    throw new Error('TOKEN_EXPIRED: Phiên xác thực Google đã hết hạn. Vui lòng đăng nhập lại.');
  }
  if (metaRes.ok) {
    const metaData = await metaRes.json();
    const sheets: any[] = Array.isArray(metaData.sheets) ? metaData.sheets : [];
    if (sheets.length > 0) {
      let matchedSheet = sheets[0];
      if (formTitle) {
        const norm = (s: string) =>
          (s || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]/g, '');
        const normForm = norm(formTitle);
        matchedSheet =
          sheets.find((sh) => norm(sh.properties?.title || '') === normForm) ||
          sheets.find((sh) => {
            const ns = norm(sh.properties?.title || '');
            return ns && normForm && (ns.includes(normForm) || normForm.includes(ns));
          }) ||
          sheets[0];
      }
      bestSheetTitle = matchedSheet?.properties?.title || bestSheetTitle;
      colCount = Math.min(200, Math.max(26, Number(matchedSheet?.properties?.gridProperties?.columnCount) || 60));
      rowCount = Math.min(50000, Math.max(1000, Number(matchedSheet?.properties?.gridProperties?.rowCount) || 10000));
    }
  }

  const colToLetter = (n: number): string => {
    let s = '';
    let num = n;
    while (num > 0) {
      const mod = (num - 1) % 26;
      s = String.fromCharCode(65 + mod) + s;
      num = Math.floor((num - 1) / 26);
    }
    return s || 'Z';
  };

  const escapedTitle = bestSheetTitle.replace(/'/g, "''");
  const endCol = colToLetter(colCount);
  const fullRange = `'${escapedTitle}'!A1:${endCol}${rowCount}`;
  const url = `${SHEETS_API_URL}/${spreadsheetId}/values/${encodeURIComponent(fullRange)}?valueRenderOption=FORMATTED_VALUE`;
  const res = await fetchWithRetry(url, { headers: getHeaders(token) });
  if (res.status === 401) {
    throw new Error('TOKEN_EXPIRED: Phiên xác thực Google đã hết hạn. Vui lòng đăng nhập lại.');
  }
  if (!res.ok) {
    throw new Error(`Không thể đọc dữ liệu Google Sheets (HTTP ${res.status}).`);
  }
  const data = await res.json();
  const values: string[][] = Array.isArray(data.values) ? data.values : [];
  if (values.length === 0) {
    return { headers: [], rows: [], sheetTitle: bestSheetTitle };
  }
  return {
    headers: (values[0] || []).map((h) => String(h ?? '')),
    rows: values.slice(1).map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '')) : [])),
    sheetTitle: bestSheetTitle,
  };
};

/**
 * Scan a Drive folder (and optional subfolders) and collect ALL Google Forms
 * with full paginated responses for Hospital Quality Analytics.
 */
export const collectHospitalFormsDataset = async (
  token: string,
  folderId: string,
  folderName: string,
  options?: {
    includeSubfolders?: boolean;
    knownFolders?: DriveFolder[];
    fallbackForms?: Array<{ id: string; title: string; linkedSheetId?: string | null; folderPath?: string }>;
    concurrency?: number;
    onProgress?: (progress: {
      completed: number;
      total: number;
      inProgress: number;
      currentTitle: string;
      totalFoundResponses: number;
      duplicateRemoved: number;
      errorCount: number;
    }) => void;
  }
): Promise<HospitalDataset> => {
  const includeSubfolders = Boolean(options?.includeSubfolders);
  let { forms: driveForms, sheets: driveSheets } = await getFolderContents(token, folderId, {
    includeSubfolders,
    knownFolders: options?.knownFolders,
  });

  // Resilience: if Drive folder scan returned 0 forms (e.g. shortcuts/shared tree quirks)
  // while the app already loaded forms for this folder, scan those known forms live.
  if (
    driveForms.length === 0 &&
    includeSubfolders &&
    Array.isArray(options?.fallbackForms) &&
    options!.fallbackForms!.length > 0
  ) {
    driveForms = options!.fallbackForms!.map((f) => ({
      id: f.id,
      name: f.title,
      folderId,
      folderPath: f.folderPath || '',
    }));
  }

  const sheetsByNormName = new Map<string, string>();
  const normKey = (s: string) =>
    (s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  driveSheets.forEach((sh) => {
    sheetsByNormName.set(normKey(sh.name), sh.id);
    sheetsByNormName.set(normKey(sh.name.replace(/\(responses\)|\(câu trả lời\)/gi, '')), sh.id);
  });
  (options?.fallbackForms || []).forEach((f) => {
    if (f.linkedSheetId) {
      sheetsByNormName.set(normKey(f.title), f.linkedSheetId);
    }
  });

  const collected: CollectedFormDataset[] = new Array(driveForms.length);
  const concurrency = Math.max(1, Math.min(5, options?.concurrency ?? 4));
  let completed = 0;
  let inProgress = 0;
  let totalFoundResponses = 0;
  let totalDupRemoved = 0;
  let errorCount = 0;

  const emitProgress = (title: string) => {
    options?.onProgress?.({
      completed,
      total: driveForms.length,
      inProgress,
      currentTitle: title,
      totalFoundResponses,
      duplicateRemoved: totalDupRemoved,
      errorCount,
    });
  };

  if (driveForms.length > 0) {
    emitProgress('Bắt đầu quét biểu mẫu trong thư mục...');
  }

  const processSingleForm = async (idx: number) => {
    const item = driveForms[idx];
    const syncedAt = new Date().toISOString();
    inProgress += 1;
    emitProgress(item.name);

    try {
      const details = await getFormDetails(token, item.id);
      const qById = new Map(details.questions.map((q) => [q.id, q]));
      const fallbackSheetId =
        details.linkedSheetId ||
        sheetsByNormName.get(normKey(details.title)) ||
        sheetsByNormName.get(normKey(item.name)) ||
        null;

      let headers: string[] = [];
      let rows: string[][] = [];
      let responseIds: string[] = [];
      let source: CollectedFormDataset['source'] = 'none';
      let lastError: string | undefined;

      // Strategy 1: Prefer full linked Google Sheet when available (preserves exact Form Responses sheet values & scores)
      if (fallbackSheetId) {
        try {
          const sheetData = await getLinkedSheetDataFull(token, fallbackSheetId, details.title);
          if (sheetData.headers.length > 0) {
            headers = sheetData.headers;
            rows = sheetData.rows.filter((r) => r.some((cell) => cell && cell.trim().length > 0));
            responseIds = rows.map((_, rIdx) => `sheet_${item.id}_${rIdx + 2}`);
            source = 'sheets_api';
          }
        } catch (sheetErr: any) {
          lastError = sheetErr?.message;
        }
      }

      // Strategy 2: If no Sheet data or empty, read full paginated Google Forms Responses API
      if (source === 'none' || rows.length === 0) {
        const apiData = await getFormResponsesAll(token, item.id);
        if (apiData.error && source === 'none') {
          lastError = apiData.error;
        }
        if (apiData.responses.length > 0) {
          const orderedQuestions = details.questions;
          const hasAnyEmail = apiData.responses.some((r) => Boolean(r.respondentEmail));
          const hasAnyScore = apiData.responses.some((r) => typeof r.totalScore === 'number');
          headers = [
            'Dấu thời gian',
            ...(hasAnyEmail ? ['Địa chỉ email'] : []),
            ...(hasAnyScore ? ['Điểm số'] : []),
            ...orderedQuestions.map((q) => q.title),
          ];
          rows = apiData.responses.map((r) => [
            r.createTime || r.lastSubmittedTime || '',
            ...(hasAnyEmail ? [r.respondentEmail || ''] : []),
            ...(hasAnyScore ? [typeof r.totalScore === 'number' ? String(r.totalScore) : ''] : []),
            ...orderedQuestions.map((q) => r.answers[q.id] || ''),
          ]);
          responseIds = apiData.responses.map((r, rIdx) => r.responseId || `form_${item.id}_${rIdx}`);
          source = 'forms_api';
          // Keep any question titles that appeared in responses even if deleted from form structure
          const extraQIds = new Set<string>();
          apiData.responses.forEach((r) => {
            Object.keys(r.answers).forEach((qid) => {
              if (!qById.has(qid)) extraQIds.add(qid);
            });
          });
          if (extraQIds.size > 0) {
            const extraList = Array.from(extraQIds);
            headers = headers.concat(extraList.map((id) => `Câu hỏi bổ sung (${id.slice(0, 6)})`));
            rows = apiData.responses.map((r, rIdx) =>
              rows[rIdx].concat(extraList.map((id) => r.answers[id] || ''))
            );
          }
        }
      }

      // Deduplicate strictly by unique response ID (Forms API) or exact timestamp+email+content (Sheets API).
      // Never drop two responses solely because their answer text happens to be identical.
      const seenKeys = new Set<string>();
      const dedupedRows: string[][] = [];
      const dedupedIds: string[] = [];
      let duplicateRemovedCount = 0;

      const normHeaderForDedup = (h: string) =>
        (h || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/g, 'd')
          .trim();
      const tsIdx = headers.findIndex((h) => {
        const nh = normHeaderForDedup(h);
        return nh.includes('dau thoi gian') || nh.includes('timestamp') || nh.includes('thoi gian gui');
      });
      const emailIdx = headers.findIndex((h) => normHeaderForDedup(h).includes('email'));

      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const row = rows[rIdx];
        let dedupKey: string | null = null;
        if (source === 'forms_api' && responseIds[rIdx]) {
          dedupKey = `id:${responseIds[rIdx]}`;
        } else if (source === 'sheets_api') {
          const tsVal = tsIdx >= 0 ? String(row[tsIdx] || '').trim() : '';
          const emailVal = emailIdx >= 0 ? String(row[emailIdx] || '').trim().toLowerCase() : '';
          if (tsVal) {
            dedupKey = `sheet:${tsVal}|~|${emailVal}|~|${row.map((c) => (c || '').trim()).join('|~|')}`;
          }
        }
        if (dedupKey && seenKeys.has(dedupKey)) {
          duplicateRemovedCount += 1;
          continue;
        }
        if (dedupKey) seenKeys.add(dedupKey);
        dedupedRows.push(row);
        dedupedIds.push(responseIds[rIdx] || `${item.id}_${rIdx}`);
      }

      totalFoundResponses += rows.length;
      totalDupRemoved += duplicateRemovedCount;
      if (dedupedRows.length === 0 && lastError) errorCount += 1;

      collected[idx] = {
        formId: item.id,
        title: details.title || item.name,
        description: details.description || '',
        folderPath: item.folderPath || '',
        isAcceptingResponses: details.isAcceptingResponses,
        linkedSheetId: fallbackSheetId,
        source,
        syncStatus:
          dedupedRows.length > 0 ? 'ok' : lastError ? 'error' : 'empty',
        errorMessage: dedupedRows.length === 0 ? lastError : undefined,
        headers,
        rows: dedupedRows,
        responseIds: dedupedIds,
        questions: details.questions,
        syncedAt,
        rawResponseCount: rows.length,
        duplicateRemovedCount,
      };
    } catch (err: any) {
      const msg = err?.message || 'Không thể tải dữ liệu biểu mẫu.';
      if (msg.includes('TOKEN_EXPIRED')) {
        throw err;
      }
      errorCount += 1;
      collected[idx] = {
        formId: item.id,
        title: item.name,
        description: '',
        folderPath: item.folderPath || '',
        isAcceptingResponses: false,
        linkedSheetId: null,
        source: 'none',
        syncStatus: 'error',
        errorMessage: msg,
        headers: [],
        rows: [],
        responseIds: [],
        questions: [],
        syncedAt,
        rawResponseCount: 0,
        duplicateRemovedCount: 0,
      };
    } finally {
      inProgress = Math.max(0, inProgress - 1);
      completed += 1;
      emitProgress(item.name);
    }
  };

  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, driveForms.length) }, async () => {
    while (cursor < driveForms.length) {
      const idx = cursor++;
      await processSingleForm(idx);
    }
  });
  await Promise.all(workers);

  const validCollected = collected.filter(Boolean);
  return {
    folderId,
    folderName,
    includeSubfolders,
    forms: validCollected,
    totalFormsScanned: validCollected.length,
    totalRawResponses: validCollected.reduce((s, f) => s + f.rows.length, 0),
    syncedAt: new Date().toISOString(),
  };
};
