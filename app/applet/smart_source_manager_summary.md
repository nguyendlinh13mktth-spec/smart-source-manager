# TỔNG HỢP HỆ THỐNG SMART SOURCE MANAGER (DỰ ÁN QUẢN LÝ VIDEO & KỊCH BẢN CHUYÊN NGHIỆP)

Dự án **Smart Source Manager** đã được xây dựng hoàn chỉnh với kiến trúc Modular React + TypeScript + Tailwind CSS (Client) và Express + Node.js + `@google/genai` (Server), tối ưu hóa đặc biệt cho quy mô lớn (hàng ngàn source video và hàng chục kịch bản song song).

---

## 1. TỔNG QUAN LUỒNG LÀM VIỆC 3 BƯỚC (QUY TRÌNH CHUẨN)

Hệ thống được thiết kế theo đúng luồng thực tế của đội ngũ sản xuất video ngắn (TikTok, Reels, YouTube Shorts, TVC):

1. **Bước 01 · Nhận Kịch bản (`ScriptPlannerView.tsx`):**
   - Hỗ trợ nhập kịch bản đa nguồn không phụ thuộc OAuth:
     - Dán link Google Sheets / Google Drive công khai (tự xuất CSV ngầm từ mọi tài khoản Gmail).
     - Copy-paste trực tiếp bảng kịch bản hoặc tải tệp `.csv` / `.tsv`.
     - Hỗ trợ chuẩn bảng kịch bản 8 cột: `Địa điểm`, `Cảnh`, `Nhân vật`, `Lời thoại`, `Cảnh quay`, `HOOK TEXT VIDEO`, `Thời gian`, `Ref` kèm trạng thái `ĐÃ DUYỆT`.
   - **AI Xếp Source vào Bảng Kịch bản:** Tự động quét kho video và điền tên file + timecode (`00:05 – 00:12`) vào từng dòng cảnh.
   - **Chọn Source Thủ công:** Cho phép click đổi source, gắn phân cảnh chính xác, thêm ghi chú cho Editor và chốt duyệt từng cảnh.

2. **Bước 02 · Nạp & Lọc Source AI (`SourceLibraryView.tsx`):**
   - Hỗ trợ nạp video bằng 3 cách:
     - Chọn từng tệp hoặc nhiều tệp MP4, MOV, AVI, MKV, WEBM.
     - **Chọn cả Thư mục (Zero-upload fast linker):** Quét toàn bộ thư mục trên máy tính qua trình duyệt mà **không cần upload file nặng**, giữ nguyên trạng thái thư mục gốc.
     - **Quét đường dẫn Windows Local:** Hỗ trợ quét trực tiếp đường dẫn ổ đĩa (VD: `D:\MediaArchive`) khi chạy bản Windows Local Web.
   - **3 Chế độ lọc thông minh khi có kịch bản gắn kèm:**
     - *Tất cả kho:* Hiển thị toàn bộ video nguồn.
     - *Dùng cho Kịch bản:* Lọc nhanh các clip đang được kịch bản này sử dụng.
     - *Source dư · Gợi ý chia Thư mục:* Tự động nhóm các clip dư ngoài kịch bản thành cấu trúc 4 tầng chuẩn (`01 · Kho Dự phòng Tái sử dụng`, `02 · Kho Thương hiệu & Lookbook`, `03 · Hàng chờ xử lý`, `04 · Cần loại / Lưu tạm`), kèm nút *"Áp dụng vào Cây Thư mục"* (không làm mất/xóa file gốc).

3. **Bước 03 · Kiểm duyệt & Xuất gói Dựng (0 Token & 0 MB ổ cứng):**
   - **Xuất file XML (FCP7 v4):** Mở trực tiếp trong **Premiere Pro** hoặc **DaVinci Resolve** để tự động xếp timeline Cảnh 1 → 2 → 3 kèm điểm cắt In/Out và Marker ghi chú chi tiết.
   - **Xuất file `.bat` (CapCut / Windows):** Sử dụng cơ chế NTFS Hardlink (`mklink /H`) để tạo thư mục riêng với các clip đánh số `01_Canh1_...` mà **tốn 0 MB dung lượng ổ cứng thêm** (khi cùng ổ đĩa) và giữ nguyên 100% tệp gốc.
   - **Tải trọn bộ .ZIP (~15 KB):** Bao gồm file hướng dẫn, XML, BAT và Bảng cắt cảnh `.CSV`.

---

## 2. CÁC TÍNH NĂNG ĐÃ TỐI ƯU CHO SỬ DỤNG DÀI HẠN (HÀNG NGÀN SOURCE & NHIỀU KỊCH BẢN)

- **Cộng dồn dữ liệu thông minh:** Khi nạp thêm đợt source mới (VD: quay thêm 500 clip), hệ thống tự đối chiếu tên file, đường dẫn và dung lượng để giữ nguyên trạng thái phân tích của các clip cũ, chỉ xử lý các clip mới phát sinh.
- **Tách biệt dữ liệu & Giao diện:** Lưu trữ JSON state an toàn, hỗ trợ gộp/sửa/xóa danh mục (`CategoriesView.tsx`) và quản lý trạng thái đồng bộ giữa các phân cảnh.
- **Bảo mật & Không phụ thuộc API Key bắt buộc:** Tự động chuyển về hệ thống quy tắc thông minh (Smart Rules) nếu AI bận hoặc chưa cấu hình API Key, đảm bảo phần mềm luôn hoạt động 100% thời gian.

---
*Ghi chú: Bạn có thể lưu lại nội dung này để dễ dàng setup và bàn giao khi chuyển đổi sang tài khoản mới.*
