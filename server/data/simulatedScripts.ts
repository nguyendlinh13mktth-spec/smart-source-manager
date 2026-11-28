export interface SimulatedSheetDefinition {
  fileId: string;
  url: string;
  label: string;
  csvContent: string;
}

const SHARED_HEADER =
  'Địa điểm,Cảnh,Nhân vật,Lời thoại,Cảnh quay,HOOK TEXT VIDEO,Thời gian,Ref';

export const SIMULATED_SHEET_DEFINITIONS: SimulatedSheetDefinition[] = [
  {
    fileId: 'demo-buoi-quay-01-lookbook-thu-dong',
    url: 'https://docs.google.com/spreadsheets/d/demo-buoi-quay-01-lookbook-thu-dong/edit?gid=0',
    label: 'Buổi quay 01 — Lookbook Trench Coat (3 Kịch bản)',
    csvContent: [
      'CLIP 01A – LOOKBOOK TRENCH COAT DẠO PHỐ THU ĐÔNG (MÃ 01A),ĐÃ DUYỆT,,,,,,',
      SHARED_HEADER,
      'Phòng thử đồ studio,1,Người mẫu An,"Chị em thích dáng áo khoác vừa tôn eo vừa che khuyết điểm thì đừng bỏ qua em Trench Olive này nha.",Quay toàn thân người mẫu mặc thử và xoay dáng 180 độ khoe form áo trench coat.,Text chính — TRENCH OLIVE FORM CHUẨN | Text phụ — Thu Đông 2026,0-4s,TRENCH-OLV-01',
      'Bậc thang ngoài trời,2,Người mẫu An,"Lên phố cuối tuần chỉ cần khoác nhẹ là đủ sang, bước đi tà áo bay rất tự nhiên.",Góc thấp góc rộng toàn cảnh ngoài trời người mẫu bước đi trên bậc thang kiến trúc.,Text chính — LÊN PHỐ SIÊU SANG | Text phụ — Góc rộng ngoại cảnh,4-8s,CAMP-OUT-02',
      'Studio cận chất liệu,3,Voice-off,"Chất dạ wool twill dày dặn đứng form, từng đường may ve áo sắc nét không bị nhăn nhàu.",Cận cảnh macro bề mặt vải dệt chéo wool twill và đường chỉ khâu ve áo.,Text chính — CHẤT VẢI DẠ CAO CẤP | Text phụ — Đường may tinh tế,8-12s,WOOL-MACRO-03',
      'Sảnh kiến trúc ngoài trời,4,Nhóm mẫu,"Đặt ngay hôm nay để nhận ưu đãi đầu mùa giảm 15% cho toàn bộ BST áo khoác.",Góc rộng nhiều người mẫu sải bước đồng bộ ngoài trời cho đoạn kết CTA.,Text chính — GIẢM NGAY 15% HÔM NAY,12-16s,CAMP-CTA-05',
      'CLIP 01B – REVIEW ĐỘ RỦ TÀ ÁO KHOÁC DẠ NGOÀI TRỜI (MÃ 01B),ĐÃ DUYỆT,,,,,,',
      'Bậc thang ngoài trời,1,Người mẫu Vy,"Đi gió mạnh tà áo vẫn rủ mượt chứ không bị cứng đơ hay bay lộn xộn.",Cảnh rộng người mẫu bước xuống bậc thang kiến trúc ngoài trời với áo khoác trench coat.,Text chính — TÀ ÁO RỦ MƯỢT TỰ NHIÊN | Text phụ — Quay ngoại cảnh,0-4s,CAMP-OUT-02',
      'Phòng thử đồ studio,2,Người mẫu Vy,"Phối cùng chân váy xếp ly kem hoặc quần âu đều hợp đi làm lẫn đi chơi.",Góc trung người mẫu xoay người kiểm tra độ rủ của áo khoác và chân váy.,Text chính — DỄ PHỐI 100 KIỂU | Text phụ — Đi làm & đi chơi,4-8s,TRYON-TURN-04',
      'Studio cận chất liệu,3,Voice-off,"Lớp lót lụa bên trong êm mịn giúp cử động tay cực kỳ thoải mái.",Cận cảnh đường may lót áo và bề mặt vải dệt chéo dưới ánh sáng studio.,Text chính — LÓT LỤA MỊN ÊM VAI,8-12s,WOOL-MACRO-03',
      'CLIP 01C – CTA SĂN DEAL ĐẦU MÙA BST ÁO KHOÁC (MÃ 01C),ĐÃ DUYỆT,,,,,,',
      SHARED_HEADER,
      'Sảnh kiến trúc ngoài trời,1,Nhóm mẫu,"3 gam màu Trench Coat hot nhất mùa lạnh năm nay đều đã lên kệ đủ size.",Góc rộng nhiều người mẫu sải bước đồng bộ ngoài trời khoe đủ 3 tông màu áo khoác.,Text chính — BỘ 3 GAM MÀU HOT NHẤT,0-4s,CAMP-CTA-05',
      'Phòng thử đồ studio,2,Người mẫu An,"Dáng áo suông vừa vặn cho cả nàng cao 1m55 đến 1m68.",Người mẫu đứng trước gương studio quay xoay nhẹ khoe chiều dài tà áo chuẩn dáng.,Text chính — CHUẨN FORM MỌI CHIỀU CAO,4-8s,TRYON-TURN-04',
      'Phòng thử đồ studio,3,Người mẫu An,"Nhắn tin hoặc bấm giỏ hàng ngay để giữ mã ưu đãi 15% trong hôm nay.",Người mẫu chốt dáng cuối video kèm cử chỉ mời đặt hàng.,Text chính — SĂN DEAL 15% NGAY,8-11s,TRENCH-OLV-01',
    ].join('\n'),
  },
  {
    fileId: 'demo-buoi-quay-02-livestream-blazer',
    url: 'https://docs.google.com/spreadsheets/d/demo-buoi-quay-02-livestream-blazer/edit?gid=0',
    label: 'Buổi quay 02 — Livestream Blazer Linen (4 Kịch bản)',
    csvContent: [
      'CLIP 02A – LIVESTREAM MỞ MÀN BLAZER LINEN XANH (MÃ 02A),ĐÃ DUYỆT,,,,,,',
      SHARED_HEADER,
      'Phòng livestream studio,1,MC Linh,"Hello chị em đang xem live, tối nay em lên mã Blazer Linen xanh indigo siêu mát cho dân công sở nha.",Góc trung MC đứng trước sào đồ livestream giới thiệu trực diện vào camera.,Text chính — MỞ LIVE BLAZER LINEN | Text phụ — Công sở thanh lịch,0-4s,LIVE-BLZ-01',
      'Sào đồ livestream,2,MC Linh,"Nhìn kỹ giúp em phần ve áo và độ đứng vai, mặc lên nhìn gọn dáng hẳn luôn ạ.",MC cầm trực tiếp áo blazer linen xoay nhẹ mặt trước và chỉnh cổ tay áo.,Text chính — ĐỨNG VAI GỌN DÁNG | Text phụ — Vải Linen thoáng mát,4-8s,LIVE-FIT-02',
      'Phòng livestream studio,3,MC Linh,"Comment ngay mã BLZ-01 kèm chiều cao cân nặng để em giữ suất freeship trong 5 phút nữa!",MC chốt đơn cuối video kèm chỉ tay gọi hành động trên màn hình live.,Text chính — CHỐT MÃ BLZ-01 FREESHIP,8-12s,LIVE-OUTRO-05',
      'CLIP 02B – HƯỚNG DẪN CHỌN SIZE BLAZER 50-65KG (MÃ 02B),ĐÃ DUYỆT,,,,,,',
      'Bàn chốt đơn live,1,MC Linh,"Chị Hoa hỏi 55kg mặc size gì? Dạ tầm 53-58kg mình chốt ngay size M giúp em nha.",MC nhìn điện thoại đọc bình luận khách hàng và tư vấn chọn size trực tiếp.,Text chính — TƯ VẤN CHỌN SIZE LIVE | Text phụ — 53-58kg chọn M,0-4s,LIVE-FAQ-03',
      'Phòng thử đồ studio,2,Người mẫu Vy,"Đây là dáng size M khi mặc cài cúc và thả cúc, phần eo vẫn có độ thoáng nhẹ.",Cảnh trung người mẫu mặc blazer thử cài khuy và xoay góc nghiêng.,Text chính — FORM VỪA VẶN KHÔNG KÍCH NÁCH,4-8s,TRYON-FIT-03',
      'Phòng livestream studio,3,MC Linh,"Chị em nhắn cân nặng bên dưới để em chốt đúng size đỡ mất công đổi trả ạ.",MC đứng trước giá treo blazer trả lời bình luận trực tiếp.,Text chính — NHẮN CÂN NẶNG CHỐT SIZE,8-11s,LIVE-BLZ-01',
      'CLIP 02C – SOI THỚ VẢI LINEN THOÁNG MÁT (MÃ 02C),ĐÃ DUYỆT,,,,,,',
      'Cận chất liệu linen,1,Voice-off,"Sợi linen dệt tự nhiên thoáng khí, không xù lông khi giặt máy.",Quay cận cảnh bề mặt thớ vải linen và đường may túi áo blazer.,Text chính — SỢI LINEN TỰ NHIÊN | Text phụ — Thoáng khí cả ngày,0-4s,FAB-LINEN-04',
      'Bàn ánh sáng macro,2,Voice-off,"Mật độ sợi dệt chặt giúp mặt vải ít nhăn hơn linen thô thông thường.",Cận macro sợi vải dưới đèn studio nghiêng góc 45 độ.,Text chính — DỆT CHẶT ÍT NHĂN NHÀU,4-8s,MACRO-01',
      'Sào đồ livestream,3,MC Linh,"Vò nhẹ thả tay ra là phẳng lại ngay, mặc đi làm cả ngày vẫn lịch sự.",MC vò nhẹ tay áo blazer trước camera livestream rồi thả tay kiểm chứng.,Text chính — TEST ĐỘ NHĂN TRỰC TIẾP,8-12s,LIVE-FIT-02',
      'CLIP 02D – CHỐT ĐƠN FREESHIP TRONG 5 PHÚT LIVE (MÃ 02D),ĐÃ DUYỆT,,,,,,',
      SHARED_HEADER,
      'Phòng livestream studio,1,MC Linh,"Chỉ còn đúng 15 suất freeship cho mã Blazer Linen xanh và be trong phiên live tối nay.",MC giơ bảng mã sản phẩm trước khung hình livestream studio.,Text chính — CÒN 15 SUẤT FREESHIP LIVE,0-4s,LIVE-OUTRO-05',
      'Bàn chốt đơn live,2,MC Linh,"Chị nào đặt 2 chiếc em giảm thêm 50k trên giỏ hàng ngay lúc này.",MC thao tác trên màn hình đọc tên khách vừa chốt đơn thành công.,Text chính — MUA 2 GIẢM THÊM 50K,4-8s,LIVE-FAQ-03',
      'Phòng livestream studio,3,MC Linh,"Bấm giỏ hàng góc trái màn hình chọn màu và size để lên đơn luôn nha!",MC chỉ tay góc trái chốt phiên live với sào đồ blazer phía sau.,Text chính — BẤM GIỎ HÀNG GÓC TRÁI,8-11s,LIVE-BLZ-01',
    ].join('\n'),
  },
  {
    fileId: 'demo-buoi-quay-03-review-chat-lieu',
    url: 'https://docs.google.com/spreadsheets/d/demo-buoi-quay-03-review-chat-lieu/edit?gid=0',
    label: 'Buổi quay 03 — Review Cận Chất Liệu (3 Kịch bản)',
    csvContent: [
      'CLIP 03A – SOI CẬN CHẤT LIỆU WOOL TWILL DỆT CHÉO (MÃ 03A),ĐÃ DUYỆT,,,,,,',
      SHARED_HEADER,
      'Bàn ánh sáng macro,1,Voice-off,"Tại sao cùng một form áo khoác nhưng mặc lên độ đứng dáng lại khác hẳn nhau?",Quay cận cảnh macro thớ vải dệt chéo wool twill dưới ánh sáng studio nghiêng 45 độ.,Text chính — BÍ MẬT FORM ÁO ĐẸP | Text phụ — Soi cận chất vải,0-3s,MACRO-01',
      'Bàn ánh sáng macro,2,Voice-off,"Từng mũi chỉ khâu lộn giấu đường may và cúc sừng tự nhiên được xử lý tỉ mỉ.",Pan máy chậm cận cảnh đường khâu ve áo, khuy nút và lớp lót bên trong.,Text chính — ĐƯỜNG MAY TỈ MỈ | Text phụ — Hoàn thiện thủ công,3-7s,MACRO-SEAM-02',
      'Phòng thử đồ studio,3,Người mẫu Vy,"Khi mặc lên người, chất vải giữ phom chuẩn kể cả lúc di chuyển hay ngồi làm việc.",Cảnh trung người mẫu mặc áo khoác xoay nửa vòng kiểm tra độ rủ thân áo.,Text chính — GIỮ FORM SUỐT NGÀY | Text phụ — Không nhăn nhàu,7-11s,TRYON-FIT-03',
      'CLIP 03B – TEST ĐỘ NHĂN & PHOM DÁNG KHI DI CHUYỂN (MÃ 03B),ĐÃ DUYỆT,,,,,,',
      'Phòng livestream studio,1,MC Linh,"Chị em nào kỹ tính về chất vải thì cầm trên tay mẫu này chắc chắn ưng ngay.",MC giơ sát sản phẩm gần ống kính cho người xem thấy rõ kết cấu vải.,Text chính — BAO KIỂM TRA CHẤT VẢI,0-4s,LIVE-CHECK-04',
      'Sảnh ngoài trời,2,Người mẫu Vy,"Số lượng vải nhập đợt này chỉ có 120 chiếc, inbox ngay để chọn đúng size.",Góc rộng người mẫu bước đi ngoài trời với áo khoác dạ tông trầm.,Text chính — CHỈ CÒN 120 CHIẾC | Text phụ — Đặt giữ size ngay,4-8s,CAMP-END-05',
      'Bàn ánh sáng macro,3,Voice-off,"Bề mặt sợi dệt chắc chắn, không xù lông sau nhiều lần giặt hấp.",Quay cận macro bề mặt vải dạ chải mượt dưới đèn studio.,Text chính — KHÔNG XÙ LÔNG BỀ MẶT,8-12s,WOOL-MACRO-03',
      'CLIP 03C – CẬN ĐƯỜNG MAY THỦ CÔNG & CÚC SỪNG (MÃ 03C),ĐÃ DUYỆT,,,,,,',
      SHARED_HEADER,
      'Bàn ánh sáng macro,1,Voice-off,"Chi tiết nhỏ tạo nên khác biệt: cúc sừng khắc laser đồng màu thân áo.",Zoom chậm cận cảnh hàng cúc và khuy thùa sắc nét trên ve áo.,Text chính — CÚC SỪNG CAO CẤP,0-4s,MACRO-SEAM-02',
      'Bàn ánh sáng macro,2,Voice-off,"Đường chiết ly lưng giúp vòng eo trông gọn hơn 3-4cm khi nhìn nghiêng.",Pan máy dọc theo đường may chiết eo mặt sau của áo khoác.,Text chính — CHIẾT LY TÔN EO TỰ NHIÊN,4-8s,MACRO-01',
      'Phòng thử đồ studio,3,Người mẫu An,"Nhìn trực diện hay nhìn nghiêng đều đứng vai, không bị gãy form.",Cảnh toàn người mẫu đứng xoay nhẹ từ trước ra sau trong studio.,Text chính — ĐỨNG VAI CHUẨN HIỆU,8-12s,TRYON-TURN-04',
    ].join('\n'),
  },
  {
    fileId: 'demo-buoi-quay-04-sneaker-phu-kien',
    url: 'https://docs.google.com/spreadsheets/d/demo-buoi-quay-04-sneaker-phu-kien/edit?gid=0',
    label: 'Buổi quay 04 — Sneaker Da Trắng & Phụ Kiện 360 (4 Kịch bản)',
    csvContent: [
      'CLIP 04A – SNEAKER DA TRẮNG XOAY 360 STUDIO (MÃ 04A),ĐÃ DUYỆT,,,,,,',
      SHARED_HEADER,
      'Bàn xoay studio 360,1,Voice-off,"Đôi sneaker da trắng tối giản nhưng cân mọi outfit từ công sở đến dạo phố.",Bàn xoay turntable 360 độ quay cận đôi sneaker da trắng dưới ánh sáng viền rim light.,Text chính — SNEAKER DA TRẮNG 360 | Text phụ — Tối giản dễ phối,0-4s,SNK-360-01',
      'Bàn xoay studio 360,2,Voice-off,"Full size từ 35 đến 40, bấm vào giỏ hàng bên dưới để chọn size chuẩn của bạn.",Góc cận chếch bàn xoay đôi giày kèm hiệu ứng dừng khung kết bài.,Text chính — FULL SIZE 35-40 | Text phụ — Bấm giỏ hàng ngay,4-8s,SNK-CTA-05',
      'Phòng thử đồ studio,3,Người mẫu An,"Lên chân cùng đầm dài hoặc trench coat nhìn trẻ trung năng động tức thì.",Toàn thân người mẫu bước xoay dáng kết hợp áo khoác và giày sneaker trắng.,Text chính — PHỐI ĐỒ CỰC TRẺ TRUNG | Text phụ — Chuẩn gu Hàn Quốc,8-12s,TRYON-SNK-04',
      'CLIP 04B – TEST ĐẾ CAO SU ÊM NHẸ HACK DÁNG 3CM (MÃ 04B),ĐÃ DUYỆT,,,,,,',
      'Bàn xoay studio 360,1,Voice-off,"Đế cao su đúc êm nhẹ 3cm giúp hack dáng tự nhiên mà đi cả ngày không đau chân.",Cận cảnh mặt bên và phần đế đôi giày xoay chậm trên nền đá đen.,Text chính — ĐẾ ÊM HACK DÁNG 3CM | Text phụ — Đi cả ngày không mỏi,0-4s,SNK-SIDE-02',
      'Bàn macro sản phẩm,2,Voice-off,"Rãnh chống trượt sâu bám nền tốt khi đi trời mưa nhẹ.",Cận cảnh bề mặt đế dưới và viền khâu chỉ chắc chắn.,Text chính — CHỐNG TRƯỢT BÁM ĐƯỜNG TỐT,4-8s,SNK-MAT-03',
      'Bàn xoay studio 360,3,Voice-off,"Trọng lượng chỉ 260g mỗi chiếc, mang đi du lịch đi bộ cả ngày vẫn nhẹ tênh.",Quay bàn xoay 360 độ kết hợp góc nghiêng phần gót giày.,Text chính — SIÊU NHẸ CHỈ 260G/CHIẾC,8-11s,SNK-360-01',
      'CLIP 04C – DA MỀM CHỐNG NHĂN DỄ LAU VỆ SINH (MÃ 04C),ĐÃ DUYỆT,,,,,,',
      'Bàn macro sản phẩm,1,Voice-off,"Da mềm chống nhăn mũi giày, dễ lau sạch chỉ trong một lần khăn ẩm.",Cận cảnh bề mặt da giày và đường chỉ khâu viền mũi giày.,Text chính — DA MỀM CHỐNG NHĂN | Text phụ — Dễ vệ sinh,0-4s,SNK-MAT-03',
      'Bàn xoay studio 360,2,Voice-off,"Lót trong thoáng khí khử mùi giúp chân khô ráo suốt 8 tiếng.",Góc cận chếch bàn xoay lướt qua cổ giày và phần lót êm.,Text chính — LÓT THOÁNG KHÍ 8 TIẾNG,4-8s,SNK-SIDE-02',
      'Bàn xoay studio 360,3,Voice-off,"Đang có voucher giảm thêm cho đơn kèm phụ kiện tất cao cổ.",Dừng khung đôi sneaker trắng trên bàn xoay studio.,Text chính — TẶNG VOUCHER KÈM TẤT,8-11s,SNK-CTA-05',
      'CLIP 04D – LÊN CHÂN SNEAKER PHỐI ĐẦM & TRENCH COAT (MÃ 04D),ĐÃ DUYỆT,,,,,,',
      SHARED_HEADER,
      'Bậc thang ngoài trời,1,Người mẫu Vy,"Outfit tối giản với áo khoác dáng dài và sneaker trắng luôn là combo không bao giờ lỗi mốt.",Góc thấp quay bước chân người mẫu đi sneaker trắng trên bậc thang ngoài trời.,Text chính — COMBO KHÔNG LỖI MỐT,0-4s,CAMP-OUT-02',
      'Phòng thử đồ studio,2,Người mẫu An,"Thử nhanh 2 dáng quần suông và chân váy midi với cùng một đôi sneaker trắng.",Toàn thân người mẫu xoay dáng khoe phần phối giày sneaker cùng trang phục công sở.,Text chính — 1 ĐÔI CÂN MỌI OUTFIT,4-8s,TRYON-SNK-04',
      'Bàn xoay studio 360,3,Voice-off,"Chọn ngay size chuẩn từ 35-40 ở giỏ hàng bên dưới nhé.",Quay bàn xoay đôi sneaker da trắng kết video.,Text chính — CHỌN SIZE 35-40 NGAY,8-11s,SNK-CTA-05',
    ].join('\n'),
  },
  {
    fileId: 'demo-buoi-quay-05-phoi-do-5-cong-thuc',
    url: 'https://docs.google.com/spreadsheets/d/demo-buoi-quay-05-phoi-do-5-cong-thuc/edit?gid=0',
    label: 'Buổi quay 05 — 5 Công thức Phối đồ (3 Kịch bản)',
    csvContent: [
      'CLIP 05A – 5 CÔNG THỨC PHỐI ĐỒ THU ĐÔNG (MÃ 05A),ĐÃ DUYỆT,,,,,,',
      SHARED_HEADER,
      'Bậc thang kiến trúc ngoài trời,1,Người mẫu Vy,"Chưa biết mặc gì cho tuần mới? Lưu ngay 5 công thức phối đồ siêu tôn dáng này.",Góc rộng thấp người mẫu đi trên bậc thang kiến trúc ngoài trời tạo dáng mở đầu.,Text chính — 5 CÔNG THỨC PHỐI ĐỒ | Text phụ — Lưu ngay kẻo lỡ,0-4s,OUTFIT-OPEN-01',
      'Phòng thử đồ studio,2,Người mẫu Vy,"Công thức 1: Áo khoác trench rêu phối cùng quần suông cho ngày họp quan trọng.",Người mẫu mặc thử và xoay 180 độ khoe dáng áo trench coat olive.,Text chính — SET 01: CÔNG SỞ THANH LỊCH,4-8s,OUTFIT-01',
      'Phòng livestream studio,3,MC Linh,"Công thức 2: Blazer linen xanh phối chân váy kem nhẹ nhàng, mặc đi cà phê cực xinh.",MC giới thiệu set blazer xanh kết hợp chân váy xếp ly kem trước camera.,Text chính — SET 02: CÀ PHÊ CUỐI TUẦN,8-12s,OUTFIT-02',
      'Cận chất liệu & kết thúc,4,MC Linh,"Comment số set bạn thích nhất để tụi mình gửi link sản phẩm chi tiết nha!",Ghép cảnh MC chốt cuối video và cận chất liệu vải cao cấp.,Text chính — COMMENT SET BẠN THÍCH NHẤT,12-16s,OUTFIT-CTA-04',
      'CLIP 05B – SET CÔNG SỞ & CÀ PHÊ CUỐI TUẦN (MÃ 05B),ĐÃ DUYỆT,,,,,,',
      'Phòng thử đồ studio,1,Người mẫu An,"Thứ 2 đi họp chọn ngay Trench Olive khoác ngoài sơ mi trắng.",Người mẫu xoay dáng khoe outfit công sở thanh lịch trong phòng thử đồ.,Text chính — THỨ 2 THANH LỊCH CÙNG TRENCH,0-4s,OUTFIT-01',
      'Phòng livestream studio,2,MC Linh,"Cuối tuần đổi gió sang blazer linen xanh khoác hờ vừa trẻ vừa mát.",MC chỉnh cổ áo set blazer trên sào đồ livestream.,Text chính — CUỐI TUẦN NĂNG ĐỘNG,4-8s,OUTFIT-02',
      'Sảnh kiến trúc ngoài trời,3,Nhóm mẫu,"Xem trọn bộ sưu tập phối đồ ở link ghim đầu trang nha chị em!",Góc rộng nhóm mẫu sải bước ngoài trời kết clip.,Text chính — XEM TRỌN BST Ở LINK GHIM,8-12s,CAMP-CTA-05',
      'CLIP 05C – ĐIỂM NHẤN PHỤ KIỆN TÚI & SNEAKER (MÃ 05C),ĐÃ DUYỆT,,,,,,',
      'Bàn xoay phụ kiện,1,Voice-off,"Đừng quên chốt hạ bằng đôi sneaker trắng hoặc túi da để tổng thể gọn mắt hơn.",Cận cảnh đôi giày sneaker trắng xoay trên bàn studio tối màu.,Text chính — SET 03: ĐIỂM NHẤN PHỤ KIỆN,0-4s,OUTFIT-ACC-03',
      'Bàn macro sản phẩm,2,Voice-off,"Gam trắng kem dễ kết hợp với mọi màu áo khoác từ be, nâu đến xanh indigo.",Cận bề mặt da giày trắng và đường chỉ tỉ mỉ.,Text chính — TRẮNG KEM DỄ PHỐI MỌI TÔNG,4-8s,SNK-MAT-03',
      'Cận chất liệu & kết thúc,3,MC Linh,"Combo áo khoác + sneaker đang được giảm thêm 10% khi mua chung giỏ hàng!",MC chốt đơn và cận chất liệu sản phẩm cuối video.,Text chính — COMBO ÁO + GIÀY GIẢM 10%,8-12s,OUTFIT-CTA-04',
    ].join('\n'),
  },
];

export const SIMULATED_SHEET_URLS = SIMULATED_SHEET_DEFINITIONS.map((d) => d.url);

export const SIMULATED_SINGLE_LINK_FIVE_SCRIPTS_URL =
  'https://docs.google.com/spreadsheets/d/demo-1-link-5-kich-ban-gop/edit?gid=0';

// Lấy kịch bản đầu tiên (A) của mỗi buổi quay ghép vào 1 sheet duy nhất để minh họa case 1 link chứa 5 kịch bản
const COMBINED_FIVE_SCRIPTS_CSV = SIMULATED_SHEET_DEFINITIONS.map((d, idx) => {
  const lines = d.csvContent.split('\n');
  const firstBanner = lines[0];
  const firstSceneLines: string[] = [];
  for (let i = 2; i < lines.length; i++) {
    if (lines[i].startsWith('CLIP ')) break;
    firstSceneLines.push(lines[i]);
  }
  return idx === 0
    ? [firstBanner, lines[1], ...firstSceneLines].join('\n')
    : [firstBanner, ...firstSceneLines].join('\n');
}).join('\n');

const SIMULATED_MAP = new Map([
  ...SIMULATED_SHEET_DEFINITIONS.map((d) => [d.fileId, d.csvContent] as const),
  ['demo-1-link-5-kich-ban-gop', COMBINED_FIVE_SCRIPTS_CSV] as const,
]);

export function getSimulatedSheetCsvByFileId(fileId: string): string | null {
  return SIMULATED_MAP.get(fileId) ?? null;
}
