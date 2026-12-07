import { publicRoute } from "@/server/http";
import { listTags } from "@/server/reputation";

export const GET = publicRoute(({ pool }) => listTags(pool));
