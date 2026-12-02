import "./e2e/test-db.js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startE2eApp, type RunningE2eApp } from "./e2e/app.js";
import { createFakeAi } from "./e2e/fake-ai.js";
import { createE2eFixture, deleteE2eFixtures, type E2eFixture } from "./e2e/fixture.js";

const savedEnv = new Map<string, string | undefined>();
let fixture: E2eFixture;

function remember(key: string): void {
  savedEnv.set(key, process.env[key]);
}

beforeAll(async () => {
  for (const key of ["NODE_ENV", "TEST_AUTH_BYPASS", "MOCK_TEST_ENABLED"]) {
    remember(key);
  }
  process.env.NODE_ENV = "test";
  process.env.TEST_AUTH_BYPASS = "true";
  process.env.MOCK_TEST_ENABLED = "true";
  await deleteE2eFixtures();
  fixture = await createE2eFixture();
});

afterAll(async () => {
  await deleteE2eFixtures();
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

async function get(
  app: RunningE2eApp,
  path: string,
  origin?: string,
): Promise<number> {
  const response = await fetch(
    `${app.url}${path}`,
    origin === undefined ? undefined : { headers: { origin } },
  );
  await response.text();
  return response.status;
}

async function postEmpty(app: RunningE2eApp, path: string): Promise<number> {
  const response = await fetch(`${app.url}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  await response.text();
  return response.status;
}

it.each(["true", "false"])(
  "keeps existing flows, keeps Dashboard open, and gates Mock Test with MOCK_TEST_ENABLED=%s",
  async (flag) => {
    process.env.MOCK_TEST_ENABLED = flag;
    const app = await startE2eApp(createFakeAi());
    try {
      expect(await get(app, "/auth/me")).toBe(200);
      expect(await get(app, "/subjects")).toBe(200);
      expect(await get(app, `/subjects/${fixture.subjectId}/documents`)).toBe(200);
      expect(await get(app, `/documents/${fixture.documentId}/status`)).toBe(200);
      expect(await postEmpty(app, "/chat/answer")).toBe(400);

      expect(await get(app, "/dashboard")).toBe(200);
      expect(await get(app, "/mock-test/health")).toBe(flag === "true" ? 200 : 404);
    } finally {
      await app.close();
    }
  },
  180_000,
);

it(
  "keeps Dashboard open under NODE_ENV=production and gates Mock Test on the flag",
  async () => {
    process.env.MOCK_TEST_ENABLED = "true";
    const app = await startE2eApp(createFakeAi());
    const savedNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "production";
      const origin = "http://localhost:3001";
      expect(await get(app, "/dashboard")).toBe(200);
      expect(await get(app, "/mock-test/health", origin)).toBe(200);
      process.env.MOCK_TEST_ENABLED = "false";
      expect(await get(app, "/mock-test/health", origin)).toBe(404);
    } finally {
      process.env.NODE_ENV = savedNodeEnv;
      await app.close();
    }
  },
  180_000,
);
