import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["pg", "web-push"],
  // Docker 部署用独立产物（.next/standalone），镜像里不需要完整 node_modules
  output: "standalone",
  env: { NEXT_PUBLIC_APP_VERSION: pkg.version },
};

export default nextConfig;
