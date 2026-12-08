/** 每次切换页面都会重新挂载：给新页面一个很短的淡入 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
