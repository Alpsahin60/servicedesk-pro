import { defineConfig } from "vitest/config";
import path from "node:path";
import os from "node:os";

// Eigene SQLite-Datei pro Testlauf, damit die Entwicklungs-Datenbank nie berührt wird.
export const TEST_DB_FILE = path.join(os.tmpdir(), `servicedesk-pro-test-${process.pid}.db`);
export const TEST_DB_URL = `file:${TEST_DB_FILE.replace(/\\/g, "/")}`;

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname) },
  },
  test: {
    environment: "node",
    // Alle Testdateien teilen sich eine SQLite-Datei: nacheinander ausführen, sonst stören sie sich gegenseitig.
    fileParallelism: false,
    include: ["tests/**/*.test.ts"],
    globalSetup: ["./tests/global-setup.ts"],
    setupFiles: ["./tests/setup.ts"],
    env: { DATABASE_URL: TEST_DB_URL },
  },
});
