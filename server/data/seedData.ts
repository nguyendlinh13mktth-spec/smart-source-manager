import type { CategoryNode, EngineSettings } from '../../src/types/media.ts';

export function createInitialCategories(): CategoryNode[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'cat_fashion',
      name: 'Nội dung Thời trang',
      description: 'Trình diễn trang phục, phối đồ, lookbook và chi tiết sản phẩm may mặc.',
      parentId: null,
      createdAt: now,
    },
    {
      id: 'cat_fashion_tryon',
      name: 'Mặc thử / Try-on',
      description: 'Người mẫu mặc thử, bước đi hoặc xoay dáng thể hiện phom áo/đầm.',
      parentId: 'cat_fashion',
      createdAt: now,
    },
    {
      id: 'cat_fashion_showcase',
      name: 'Giới thiệu Sản phẩm',
      description: 'Cảnh quay studio sắc nét tôn dáng, phom và màu sắc chủ đạo của sản phẩm.',
      parentId: 'cat_fashion',
      createdAt: now,
    },
    {
      id: 'cat_fashion_fabric',
      name: 'Cận cảnh Chất liệu',
      description: 'Quay macro bề mặt vải, đường may, nút áo và chi tiết hoàn thiện.',
      parentId: 'cat_fashion',
      createdAt: now,
    },
    {
      id: 'cat_fashion_outfit',
      name: 'Trình diễn Phối đồ',
      description: 'Toàn thân, xoay 360 độ và gợi ý cách kết hợp trang phục.',
      parentId: 'cat_fashion',
      createdAt: now,
    },
    {
      id: 'cat_livestream',
      name: 'Livestream & Tư vấn',
      description: 'Các đoạn cắt từ buổi livestream bán hàng và tương tác trực tiếp với khách.',
      parentId: null,
      createdAt: now,
    },
    {
      id: 'cat_live_intro',
      name: 'Mở đầu & Điểm nổi bật',
      description: 'Người dẫn cầm sản phẩm trước ống kính và giới thiệu điểm ăn tiền.',
      parentId: 'cat_livestream',
      createdAt: now,
    },
    {
      id: 'cat_live_comments',
      name: 'Đọc bình luận & Hỏi đáp',
      description: 'MC dừng lại đọc câu hỏi và trả lời thắc mắc từ phiên live.',
      parentId: 'cat_livestream',
      createdAt: now,
    },
    {
      id: 'cat_live_tryon',
      name: 'Mẫu lên hình trực tiếp',
      description: 'Người mẫu bước vào khung hình mặc thử ngay trong buổi phát trực tiếp.',
      parentId: 'cat_livestream',
      createdAt: now,
    },
    {
      id: 'cat_live_talking',
      name: 'MC Tư vấn Size & Bảo quản',
      description: 'Giải thích trực diện về bảng size, chất liệu hoặc cách giặt ủi.',
      parentId: 'cat_livestream',
      createdAt: now,
    },
    {
      id: 'cat_footwear',
      name: 'Giày dép & Phụ kiện',
      description: 'Cảnh quay bàn xoay 360° hoặc cận cảnh giày, túi xách và phụ kiện đi kèm.',
      parentId: null,
      createdAt: now,
    },
    {
      id: 'cat_footwear_turntable',
      name: 'Bàn xoay Studio 360°',
      description: 'Quay sản phẩm xoay tròn trên bục dưới ánh sáng studio.',
      parentId: 'cat_footwear',
      createdAt: now,
    },
    {
      id: 'cat_campaign',
      name: 'Chiến dịch & Ngoại cảnh',
      description: 'Cảnh quay bối cảnh thực tế, lookbook ngoài trời và B-roll thương hiệu.',
      parentId: null,
      createdAt: now,
    },
    {
      id: 'cat_campaign_outdoor',
      name: 'Lookbook Ngoại cảnh',
      description: 'Ánh sáng tự nhiên, chuyển động ngoài trời và khung hình kiến trúc rộng.',
      parentId: 'cat_campaign',
      createdAt: now,
    },
    {
      id: 'cat_promotion',
      name: 'Promotion',
      description: 'Nội dung khuyến mãi, săn deal, voucher, flash sale và CTA thúc đẩy chốt đơn (chờ thu thập dữ liệu để AI đề xuất danh mục con chuyên sâu).',
      parentId: null,
      createdAt: now,
    },
  ];
}

export function createDefaultSettings(): EngineSettings {
  return {
    defaultSampleIntervalSec: 5,
    maxFramesPerVideo: 10,
    batchConcurrency: 12,
    fastBatchMode: true,
    customClassificationInstructions:
      'Tập trung nhận diện rõ từng loại trang phục, cận cảnh chất liệu vải, chuyển động người mẫu, lời thoại nhân vật và mục đích sử dụng khi dựng video.',
    preferStrictUnknownFallback: true,
    matchingMode: 'dialogue_flexible',
    dialogueMatchThreshold: 0.7,
    runtimeMode: 'ai-studio-browser-demo',
    localWatchDirectory: 'D:\\MediaArchive\\RawSourceFootage',
  };
}
