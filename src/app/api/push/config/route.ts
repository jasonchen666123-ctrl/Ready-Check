import { publicRoute } from "@/server/http";
import { pushConfig } from "@/server/push";

export const GET = publicRoute(async () => pushConfig());
