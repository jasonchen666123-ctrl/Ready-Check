/** 页面数据还在路上时的占位：标题和几张卡片的轮廓，和真实页面布局一致，避免跳动 */
export default function Loading() {
  return (
    <div className="skeleton" aria-busy="true">
      <div className="sk sk-title" />
      <div className="sk sk-line" />
      <div className="sk sk-card" />
      <div className="sk sk-card" />
      <div className="sk sk-card" />
    </div>
  );
}
