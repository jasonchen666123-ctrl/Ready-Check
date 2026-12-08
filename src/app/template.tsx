/** 每次切换页面都会重新挂载；淡入效果由顶部进度条在新页面数据到齐时触发（见 nav-progress） */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-view">{children}</div>;
}
