<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# MEDFORM OS – Hệ thống quản lý biểu mẫu, báo cáo & phân tích chất lượng bệnh viện bằng AI

Ứng dụng quản lý, khảo sát, bảo mật Google Forms y tế và phân hệ **Báo cáo phân tích & đánh giá hoạt động bệnh viện bằng AI** (tích hợp trực tiếp trong menu **Bảng vận hành**).

View your app in AI Studio: https://ai.studio/apps/ec0f6313-1b75-4ee8-950b-b4fc8fdbabb0

## Tính năng chính của phân hệ Báo cáo & Phân tích AI

- **Thu thập dữ liệu thực tế đa biểu mẫu**: Quét toàn bộ Google Forms trong thư mục Google Drive đang liên kết (hỗ trợ tùy chọn quét cả thư mục con), đọc đầy đủ các trang phản hồi (`pageToken`) và dữ liệu Google Sheets liên kết, khử trùng lặp và theo dõi tiến độ đồng bộ.
- **Lớp 1 – Tính toán xác định (Deterministic Engine)**: Toàn bộ số liệu thống kê, tỷ trọng, trung bình, độ lệch chuẩn, trung vị, min/max, phân bổ khoa/phòng, nhóm tiêu chí, Pareto và so sánh kỳ theo múi giờ chuẩn Việt Nam (`Asia/Ho_Chi_Minh`) được tính toán bằng code TypeScript, tuyệt đối không để AI bịa số.
- **Lớp 2 – Phân tích chuyên sâu bằng Gemini AI**: Gọi qua backend proxy (`/api/gemini/hospital-analyze` và `/api/gemini/hospital-regenerate-section`), ẩn danh hóa dữ liệu định danh cá nhân (email, số điện thoại, CCCD/CMND) trước khi gửi tới AI.
- **10 biểu đồ tương tác & 10 mục báo cáo chuẩn bệnh viện**: Hỗ trợ tải ảnh PNG từng biểu đồ, chỉnh sửa nội dung báo cáo, lưu lịch sử phiên bản báo cáo và so sánh giữa các phiên bản.
- **Xuất báo cáo đa định dạng chuẩn tiếng Việt**:
  - **Word (`.docx`)**: Times New Roman, trang bìa, Quốc hiệu/tiêu ngữ (tùy chọn), mục lục, bảng biểu, biểu đồ nhúng PNG, header/footer có số trang và khối chữ ký.
  - **PDF (`.pdf`)**: Kết xuất đa trang A4 hỗ trợ đầy đủ dấu tiếng Việt (không dùng `window.open`).
  - **Excel (`.xlsx`)**: 7 sheet thống kê đồng bộ với báo cáo Word/PDF.

## Cấu hình & Chạy cục bộ

**Yêu cầu:** Node.js 18+

1. Cài đặt thư viện:
   ```bash
   npm install
   ```
2. Sao chép `.env.example` thành `.env.local` và cấu hình các biến môi trường:
   ```env
   GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
   APP_URL="http://localhost:3000"
   ```
   > **Bảo mật:** Không đưa `GEMINI_API_KEY` vào mã nguồn frontend hoặc commit lên Git. Khóa API chỉ được sử dụng phía máy chủ (`server.ts`).
3. Bật các API trên Google Cloud Console cho dự án OAuth của bạn:
   - **Google Drive API** (liệt kê thư mục, thư mục con, tìm kiếm Google Forms)
   - **Google Forms API** (đọc cấu trúc câu hỏi và phân trang phản hồi)
   - **Google Sheets API** (đọc đầy đủ dữ liệu phản hồi liên kết)
4. Các OAuth Scopes cần thiết:
   - `https://www.googleapis.com/auth/drive` (hoặc quyền đọc Drive phù hợp cho các chức năng quản lý biểu mẫu)
   - `https://www.googleapis.com/auth/forms.body.readonly` / `forms.responses.readonly` (hoặc quyền Forms tương ứng với luồng tạo/chỉnh sửa biểu mẫu hiện có)
   - `https://www.googleapis.com/auth/spreadsheets.readonly` (hoặc `spreadsheets` nếu xóa phản hồi từ Sheet)
5. Chạy môi trường phát triển (cổng 3000):
   ```bash
   npm run dev
   ```
6. Biên dịch sản xuất:
   ```bash
   npm run build
   npm start
   ```
