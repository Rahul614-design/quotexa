/** Re-mounts on each navigation, so every page fades up gently as it opens. */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-page">{children}</div>;
}
