import { migrate } from "../scripts/migrate";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/readycheck_test";
  process.env.TEST_DATABASE_URL = url;
  await migrate(url, { reset: true, quiet: true });
}
