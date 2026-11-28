import { useMemo, useState } from 'react';
import {
  Check,
  Edit2,
  FolderTree,
  GitMerge,
  Plus,
  Tag,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AICategorySuggestion,
  CategoryNode,
  LibrarySummaryStats,
  VideoAsset,
} from '../types/media';

interface CategoriesViewProps {
  categories: CategoryNode[];
  videos: VideoAsset[];
  stats: LibrarySummaryStats;
  suggestions: AICategorySuggestion[];
  isDiscovering: boolean;
  onSaveCategories: (categories: CategoryNode[]) => Promise<void>;
  onMergeCategories: (sourceId: string, targetId: string) => Promise<void>;
  onManageTag: (action: 'rename' | 'delete', tag: string, nextTag?: string) => Promise<void>;
  onDiscoverCategories: () => Promise<void>;
  onRespondSuggestion: (id: string, status: 'accepted' | 'dismissed') => Promise<void>;
  onFilterLibraryByCategory: (categoryName: string) => void;
}

export function CategoriesView({
  categories,
  videos,
  stats,
  suggestions,
  isDiscovering,
  onSaveCategories,
  onMergeCategories,
  onManageTag,
  onDiscoverCategories,
  onRespondSuggestion,
  onFilterLibraryByCategory,
}: CategoriesViewProps) {
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newParentId, setNewParentId] = useState<string>('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const [mergeSourceId, setMergeSourceId] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [tagRenameTarget, setTagRenameTarget] = useState<string | null>(null);
  const [tagNextValue, setTagNextValue] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const rootCategories = useMemo(
    () => categories.filter((c) => !c.parentId),
    [categories],
  );

  const countMap = useMemo(() => {
    const map = new Map<string, { videos: number; segments: number }>();
    for (const c of stats.categoryCounts) {
      map.set(c.categoryName, { videos: c.videoCount, segments: c.segmentCount });
    }
    return map;
  }, [stats.categoryCounts]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const v of videos) {
      v.videoAnalysis?.tags.forEach((t) => counts.set(t, (counts.get(t) ?? 0) + 1));
      v.segments.forEach((s) =>
        s.tags.forEach((t) => counts.set(t, (counts.get(t) ?? 0) + 1)),
      );
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [videos]);

  const pendingSuggestions = suggestions.filter((s) => s.status === 'pending');

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const node: CategoryNode = {
      id: `cat_${Date.now()}`,
      name: newName.trim(),
      description: newDesc.trim() || 'Danh mục tùy chỉnh.',
      parentId: newParentId || null,
      createdAt: new Date().toISOString(),
    };
    await onSaveCategories([...categories, node]);
    setNewName('');
    setNewDesc('');
    setNewParentId('');
    setFeedback(`Đã tạo danh mục "${node.name}".`);
  };

  const handleSaveEdit = async (id: string) => {
    if (!editName.trim()) return;
    const next = categories.map((c) =>
      c.id === id
        ? { ...c, name: editName.trim(), description: editDesc.trim() || c.description }
        : c,
    );
    await onSaveCategories(next);
    setEditingId(null);
    setFeedback('Đã cập nhật danh mục.');
  };

  const handleDeleteCategory = async (id: string) => {
    const next = categories.filter((c) => c.id !== id && c.parentId !== id);
    await onSaveCategories(next);
    setFeedback('Đã xóa danh mục khỏi hệ thống.');
  };

  const handleMerge = async () => {
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) return;
    await onMergeCategories(mergeSourceId, mergeTargetId);
    setMergeSourceId('');
    setMergeTargetId('');
    setFeedback('Đã gộp danh mục và cập nhật toàn bộ video & phân cảnh liên quan.');
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="lux-glass-subtle rounded-xl border-emerald-400/25 px-4 py-2.5 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Trái: Cây danh mục */}
        <section className="lux-glass rounded-2xl p-6 lg:p-8 lg:col-span-7 space-y-5">
          <div className="flex items-center justify-between border-b border-amber-200/[0.08] pb-4">
            <div className="flex items-center gap-2.5">
              <FolderTree className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
              <h2 className="font-display text-xl lg:text-2xl font-medium text-amber-50">
                Cây Danh mục &amp; Danh mục con
              </h2>
            </div>
            <span className="text-xs text-slate-400 tabular-nums">
              {categories.length} mục
            </span>
          </div>

          <div className="divide-y divide-amber-200/[0.06]">
            {rootCategories.map((root) => {
              const children = categories.filter((c) => c.parentId === root.id);
              const rootCounts = countMap.get(root.name) ?? { videos: 0, segments: 0 };

              return (
                <div key={root.id} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                  {editingId === root.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="lux-input rounded-lg px-2.5 py-1.5 text-xs text-white"
                      />
                      <input
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="lux-input flex-1 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(root.id)}
                        className="rounded-lg border border-emerald-400/30 bg-emerald-400/15 px-3 py-1.5 text-xs font-medium text-emerald-200"
                      >
                        Lưu
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="lux-btn-ghost rounded-lg px-3 py-1.5 text-xs text-slate-300"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <button
                          type="button"
                          onClick={() => onFilterLibraryByCategory(root.name)}
                          className="text-sm font-medium text-amber-50 hover:text-amber-200 transition-colors"
                        >
                          {root.name}
                        </button>
                        <p className="mt-0.5 text-xs text-slate-400">{root.description}</p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-xs text-slate-400 tabular-nums">
                          {rootCounts.videos} video · {rootCounts.segments} cảnh
                        </span>
                        <button
                          type="button"
                          aria-label={`Sửa ${root.name}`}
                          onClick={() => {
                            setEditingId(root.id);
                            setEditName(root.name);
                            setEditDesc(root.description);
                          }}
                          className="text-slate-400 hover:text-amber-200 transition-colors"
                        >
                          <Edit2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Xóa ${root.name}`}
                          onClick={() => handleDeleteCategory(root.id)}
                          className="text-slate-400 hover:text-rose-400 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>
                  )}

                  {children.length > 0 && (
                    <div className="ml-4 border-l border-amber-200/[0.1] pl-4 divide-y divide-amber-200/[0.05]">
                      {children.map((sub) => {
                        const subCounts = countMap.get(sub.name) ?? { videos: 0, segments: 0 };
                        return (
                          <div
                            key={sub.id}
                            className="flex items-center justify-between gap-3 py-2.5 text-xs"
                          >
                            {editingId === sub.id ? (
                              <div className="flex flex-1 flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={editName}
                                  onChange={(e) => setEditName(e.target.value)}
                                  className="lux-input rounded-lg px-2.5 py-1 text-white"
                                />
                                <input
                                  type="text"
                                  value={editDesc}
                                  onChange={(e) => setEditDesc(e.target.value)}
                                  className="lux-input flex-1 rounded-lg px-2.5 py-1 text-slate-200"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveEdit(sub.id)}
                                  className="text-emerald-300 hover:text-emerald-200"
                                >
                                  Lưu
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                  className="text-slate-400 hover:text-white"
                                >
                                  Hủy
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => onFilterLibraryByCategory(sub.name)}
                                    className="font-medium text-slate-200 hover:text-amber-200 transition-colors"
                                  >
                                    {sub.name}
                                  </button>
                                  <span className="ml-2 text-slate-500">{sub.description}</span>
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                  <span className="text-[11px] text-slate-400 tabular-nums">
                                    {subCounts.videos}v · {subCounts.segments}c
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Sửa ${sub.name}`}
                                    onClick={() => {
                                      setEditingId(sub.id);
                                      setEditName(sub.name);
                                      setEditDesc(sub.description);
                                    }}
                                    className="text-slate-500 hover:text-amber-200 transition-colors"
                                  >
                                    <Edit2 className="h-3 w-3" strokeWidth={1.5} />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Xóa ${sub.name}`}
                                    onClick={() => handleDeleteCategory(sub.id)}
                                    className="text-slate-500 hover:text-rose-400 transition-colors"
                                  >
                                    <Trash2 className="h-3 w-3" strokeWidth={1.5} />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Phải: Tạo, Gộp & Đề xuất AI */}
        <div className="lg:col-span-5 space-y-6">
          <form
            onSubmit={handleCreateCategory}
            className="lux-glass rounded-2xl p-6 lg:p-7 space-y-4 text-xs"
          >
            <h2 className="font-display text-xl font-medium text-amber-50">
              Tạo Danh mục hoặc Danh mục con
            </h2>
            <div>
              <label className="mb-1.5 block text-slate-400">Tên danh mục</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Vd: Hỏi đáp kích cỡ hoặc Cận cảnh đường may"
                className="lux-input w-full rounded-lg px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-slate-400">Danh mục cha (tùy chọn)</label>
              <select
                value={newParentId}
                onChange={(e) => setNewParentId(e.target.value)}
                className="lux-input w-full rounded-lg px-3 py-2 text-slate-100"
              >
                <option value="">Danh mục cấp cao nhất</option>
                {rootCategories.map((root) => (
                  <option key={root.id} value={root.id}>
                    Danh mục con của {root.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-slate-400">Mô tả</label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Mô tả tiêu chí nhận diện cho Gemini và biên tập viên..."
                className="lux-input w-full rounded-lg px-3 py-2 text-slate-100"
              />
            </div>
            <button
              type="submit"
              className="lux-btn-gold inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Thêm danh mục</span>
            </button>
          </form>

          {/* Gộp danh mục trùng */}
          <section className="lux-glass rounded-2xl p-6 lg:p-7 space-y-4 text-xs">
            <div className="flex items-center gap-2">
              <GitMerge className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
              <h2 className="font-display text-xl font-medium text-amber-50">Gộp Danh mục Trùng lặp</h2>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <select
                value={mergeSourceId}
                onChange={(e) => setMergeSourceId(e.target.value)}
                aria-label="Danh mục nguồn cần gộp"
                className="lux-input rounded-lg px-2.5 py-2 text-slate-100"
              >
                <option value="">Nguồn (sẽ gộp bỏ)...</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={mergeTargetId}
                onChange={(e) => setMergeTargetId(e.target.value)}
                aria-label="Danh mục đích giữ lại"
                className="lux-input rounded-lg px-2.5 py-2 text-slate-100"
              >
                <option value="">Đích (giữ lại)...</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId}
              onClick={handleMerge}
              className="lux-btn-ghost rounded-lg px-3.5 py-2 font-medium disabled:opacity-40"
            >
              Gộp vào danh mục đích
            </button>
          </section>

          {/* Đề xuất từ AI */}
          <section className="lux-glass rounded-2xl p-6 lg:p-7 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-amber-200/[0.08] pb-3.5">
              <div>
                <h2 className="font-display text-xl font-medium text-amber-50">Đề xuất Danh mục AI</h2>
                <p className="text-xs text-slate-400">Duyệt riêng trước khi áp dụng</p>
              </div>
              <button
                type="button"
                disabled={isDiscovering}
                onClick={onDiscoverCategories}
                className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg border-amber-300/35 px-3 py-1.5 text-xs font-medium text-amber-200 disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>{isDiscovering ? 'Đang quét...' : 'Gợi ý bằng AI'}</span>
              </button>
            </div>

            {pendingSuggestions.length === 0 ? (
              <p className="py-4 text-xs text-slate-400">
                Chưa có đề xuất đang chờ duyệt.
              </p>
            ) : (
              <div className="divide-y divide-amber-200/[0.06]">
                {pendingSuggestions.map((sug) => (
                  <div key={sug.id} className="py-3.5 first:pt-1 last:pb-1 text-xs">
                    <div className="font-medium text-amber-50">
                      {sug.name}{' '}
                      {sug.parentCategoryName && (
                        <span className="font-normal text-slate-400">
                          (thuộc {sug.parentCategoryName})
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-slate-400">{sug.description}</p>
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onRespondSuggestion(sug.id, 'accepted')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-400/[0.12] px-2.5 py-1 text-emerald-200 hover:bg-emerald-400/20 transition-colors"
                      >
                        <Check className="h-3 w-3" strokeWidth={1.75} />
                        <span>Chấp nhận</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRespondSuggestion(sug.id, 'dismissed')}
                        className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-slate-300"
                      >
                        <X className="h-3 w-3" strokeWidth={1.5} />
                        <span>Bỏ qua</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Quản lý Thẻ (Tags) */}
      <section className="lux-glass rounded-2xl p-6 lg:p-8 space-y-4">
        <div className="flex items-center justify-between border-b border-amber-200/[0.08] pb-3.5">
          <div className="flex items-center gap-2.5">
            <Tag className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="font-display text-xl lg:text-2xl font-medium text-amber-50 tabular-nums">
              Danh bạ Thẻ ({allTags.length})
            </h2>
          </div>
          <span className="text-xs text-slate-400">Đổi tên hoặc xóa đồng loạt</span>
        </div>

        <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 text-xs">
          {allTags.slice(0, 32).map(([tag, count]) => (
            <div
              key={tag}
              className="flex items-center justify-between gap-2 border-b border-amber-200/[0.05] py-2.5"
            >
              {tagRenameTarget === tag ? (
                <div className="flex flex-1 items-center gap-1.5">
                  <input
                    type="text"
                    value={tagNextValue}
                    onChange={(e) => setTagNextValue(e.target.value)}
                    className="lux-input w-full rounded-lg px-2 py-0.5 text-white"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await onManageTag('rename', tag, tagNextValue);
                      setTagRenameTarget(null);
                    }}
                    className="text-emerald-300 hover:text-emerald-200"
                  >
                    Lưu
                  </button>
                </div>
              ) : (
                <>
                  <span className="truncate font-medium text-slate-200">{tag}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {count}
                    </span>
                    <button
                      type="button"
                      aria-label={`Đổi tên thẻ ${tag}`}
                      onClick={() => {
                        setTagRenameTarget(tag);
                        setTagNextValue(tag);
                      }}
                      className="text-slate-500 hover:text-amber-200 transition-colors"
                    >
                      <Edit2 className="h-3 w-3" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Xóa thẻ ${tag}`}
                      onClick={() => onManageTag('delete', tag)}
                      className="text-slate-500 hover:text-rose-400 transition-colors"
                    >
                      <Trash2 className="h-3 w-3" strokeWidth={1.5} />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
