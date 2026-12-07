import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [cloudflareTest(async () => ({
    wrangler: { configPath: "./wrangler.jsonc" },
    miniflare: {
      bindings: {
        ADMIN_USERNAME: "test-host",
        ADMIN_PASSWORD: "test-host-password",
        AUTH_PEPPER: "test-only-auth-pepper",
        TEST_MIGRATIONS: await readD1Migrations(resolve(process.cwd(), "migrations")),
      },
    },
  }))],
  test: { setupFiles: ["./tests/setup.ts"], include: ["tests/**/*.test.ts"] },
});
