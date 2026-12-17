import { execSync } from "node:child_process";
import fs from "node:fs";
import { TEST_DB_FILE, TEST_DB_URL } from "../vitest.config";

// Legt das Schema in der Test-Datenbank an (ohne Migrationsdateien, wie im Projekt üblich).
export default function setup() {
  execSync("npx prisma db push --skip-generate --accept-data-loss", {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
  });
  return () => {
    for (const suffix of ["", "-journal"]) fs.rmSync(TEST_DB_FILE + suffix, { force: true });
  };
}
