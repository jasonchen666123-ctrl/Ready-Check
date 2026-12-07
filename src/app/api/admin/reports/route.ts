import { authedRoute } from "@/server/http";
import { listReports } from "@/server/events";

export const GET = authedRoute(({ pool, session }) =>
  listReports(pool, { id: session.id, emailVerified: session.emailVerified, isAdmin: session.isAdmin }),
);
