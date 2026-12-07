import { publicRoute } from "@/server/http";
import { loadDictionary } from "@/server/dictionary";

export const GET = publicRoute(({ pool }) => loadDictionary(pool));
