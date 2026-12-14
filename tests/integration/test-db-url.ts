/**
 * The integration-test database URL: TEST_DATABASE_URL, or DATABASE_URL with the database renamed to members_test.
 * Refuses anything whose database name doesn't end with "_test" — the tests empty every table.
 */
export function testDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  const main = process.env.DATABASE_URL;
  if (!explicit && !main) throw new Error("DATABASE_URL is not set (.env)");
  const url = new URL(explicit || main!);
  if (!explicit) url.pathname = "/members_test";
  const dbName = decodeURIComponent(url.pathname.slice(1));
  if (!/_test$/.test(dbName)) throw new Error(`Refusing to use database "${dbName}" for tests: its name must end with _test`);
  return url.toString();
}

export function databaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.slice(1));
}
