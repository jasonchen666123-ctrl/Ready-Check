"use client";
import { RegionChooser } from "@/components/region";

/** 注册后的第一步：选择大区（也可以从任意页面被 RegionGate 拦截到这里） */
export default function OnboardingPage() {
  return <RegionChooser required />;
}
