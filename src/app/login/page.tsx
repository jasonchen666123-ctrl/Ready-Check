import { Suspense } from "react";
import { authMode, DEMO_USERS } from "@/server/auth";
import { LoginForm } from "./login-form";
import { tr } from "@/lib/i18n";

export const metadata = tr({ title: "登录" });

export default function LoginPage() {
  const mode = authMode();
  return (
    <Suspense>
      <LoginForm mode={mode} demoUsers={mode === "demo" ? DEMO_USERS.map((u) => ({ ...u })) : []} />
    </Suspense>
  );
}
