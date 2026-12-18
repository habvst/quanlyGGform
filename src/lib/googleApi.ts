/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DriveFolder, GoogleFormInfo, FormConfigSettings, FormResponseData, FormPermission } from '../types';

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
  range = 'Form Responses 1!A1:Z500' // Google Form default sheet page name
): Promise<{ headers: string[]; rows: string[][]; sheetTitle: string }> => {
  if (!spreadsheetId || spreadsheetId === 'undefined' || spreadsheetId === 'null') {
    throw new Error('Mã ID trang tính không hợp lệ hoặc rỗng. Hãy kiểm tra liên kết của biểu mẫu.');
  }

  // First, check spreadsheet sheets/pages name list to target the matching tab
  let targetRange = range;
  try {
    const metaUrl = `${SHEETS_API_URL}/${spreadsheetId}?fields=sheets(properties(title))`;
    const metaRes = await fetch(metaUrl, { headers: getHeaders(token) });
    if (metaRes.ok) {
      const metaData = await metaRes.json();
      let bestSheetTitle = metaData.sheets?.[0]?.properties?.title;

      if (formTitle && metaData.sheets && metaData.sheets.length > 0) {
        const normalizeStr = (str: string) => {
          if (!str) return '';
          return str
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '') // strip Vietnamese accents
            .replace(/[^a-z0-9]/g, ''); // alphanumeric only
        };

        const normForm = normalizeStr(formTitle);

        // 1. Try exact normalized match
        let matchedSheet = metaData.sheets.find((sheet: any) => {
          const title = sheet.properties?.title || '';
          return normalizeStr(title) === normForm;
        });

        // 2. Try substring match (e.g. Sheet title contains Form title or vice-versa)
        if (!matchedSheet) {
          matchedSheet = metaData.sheets.find((sheet: any) => {
            const title = sheet.properties?.title || '';
            const normSheet = normalizeStr(title);
            return normSheet.includes(normForm) || normForm.includes(normSheet);
          });
        }

        // 3. Try stripped matching (remove common prefixes/suffixes)
        if (!matchedSheet) {
          const cleanForm = formTitle.toLowerCase()
            .replace('quy trình kỹ thuật', '')
            .replace('quy trình', '')
            .replace('đánh giá', '')
            .trim();
          if (cleanForm.length > 2) {
            const normCleanForm = normalizeStr(cleanForm);
            matchedSheet = metaData.sheets.find((sheet: any) => {
              const title = sheet.properties?.title || '';
              const normSheet = normalizeStr(title);
              return normSheet.includes(normCleanForm) || normCleanForm.includes(normSheet);
            });
          }
        }

        if (matchedSheet) {
          bestSheetTitle = matchedSheet.properties.title;
        }
      }

      if (bestSheetTitle) {
        targetRange = `'${bestSheetTitle}'!A1:Z500`;
      }
    } else {
      console.warn(`Lỗi khi lấy thông tin danh sách tệp Google Sheets (Mã lỗi: ${metaRes.status}). Sẽ sử dụng tab mặc định.`);
    }
  } catch (e: any) {
    console.warn('Lỗi khi lấy cấu trúc các tab của trang tính:', e?.message || e);
  }

  const url = `${SHEETS_API_URL}/${spreadsheetId}/values/${encodeURIComponent(targetRange)}`;
  try {
    const res = await fetch(url, { headers: getHeaders(token) });
    if (!res.ok) {
      if (res.status === 403) {
        throw new Error('Bạn không có quyền truy cập trang tính chứa câu trả lời. Vui lòng kiểm tra lại liên kết hoặc quyền chia sẻ của tệp Google Sheets tương ứng.');
      }
      throw new Error(`Thất bại khi liên kết đọc dữ liệu trang tính Google Sheets (Mã lỗi từ máy chủ: ${res.status}).`);
    }
    const data = await res.json();
    const values: string[][] = data.values || [];

    if (values.length === 0) {
      return { headers: [], rows: [], sheetTitle: targetRange.split('!')[0].replace(/'/g, '') };
    }

    const headers = values[0];
    const rows = values.slice(1);

    return {
      headers,
      rows,
      sheetTitle: targetRange.split('!')[0].replace(/'/g, ''),
    };
  } catch (err: any) {
    if (err.message === 'Failed to fetch') {
      throw new Error('Không thể kết nối đến máy chủ Google Sheets (Failed to fetch). Vui lòng kiểm tra lại trạng thái mạng Internet hoặc quyền chia sẻ công khai của tệp trang tính liên kết.');
    }
    throw err;
  }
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

// 14. Add Questions to Form via Forms REST API BatchUpdate
export const addQuestionsREST = async (
  token: string,
  formId: string,
  questions: { title: string; type: string; options?: string[]; required: boolean; points?: number; correctAnswer?: string }[],
  description?: string
): Promise<boolean> => {
  if (questions.length === 0 && !description) return true;
  const url = `${FORMS_API_URL}/forms/${formId}:batchUpdate`;
  
  const requests: any[] = [];
  
  if (description) {
    requests.push({
      updateFormInfo: {
        info: {
          description: description
        },
        updateMask: "description"
      }
    });
  }

  const hasQuiz = questions.some(q => q.points !== undefined && q.points > 0);
  
  if (hasQuiz) {
    requests.push({
      updateSettings: {
        settings: {
          quizSettings: {
            isQuiz: true
          }
        },
        updateMask: "quizSettings.isQuiz"
      }
    });
  }

  questions.forEach((q, index) => {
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
        .map(opt => (opt || '').replace(/[\r\n]+/g, ' ').trim())
        .filter(Boolean);
      uniqueOptions = Array.from(new Set(cleanedOpts));
      if (uniqueOptions.length === 0) {
        uniqueOptions = ['Lựa chọn 1'];
      }

      questionItem.choiceQuestion = {
        type: apiType,
        options: uniqueOptions.map(opt => ({ value: opt })),
      };
    } else {
      questionItem.textQuestion = {
        paragraph: q.type === 'PARAGRAPH',
      };
    }

    if (q.points !== undefined && q.points > 0) {
      questionItem.grading = {
        pointValue: Math.max(1, Math.round(q.points)),
      };
      const cleanCorrect = (q.correctAnswer || '').replace(/[\r\n]+/g, ' ').trim();
      if (cleanCorrect) {
        if (isChoice) {
          if (uniqueOptions.includes(cleanCorrect)) {
            questionItem.grading.correctAnswers = {
              answers: [{ value: cleanCorrect }]
            };
          }
        } else if (q.type !== 'PARAGRAPH') {
          questionItem.grading.correctAnswers = {
            answers: [{ value: cleanCorrect }]
          };
        }
      }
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
          index: index,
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
  return true;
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



