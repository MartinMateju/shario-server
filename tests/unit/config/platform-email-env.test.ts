import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/env.rules.js", () => ({
  getStripeConnectWebhookConfigurationError: () => null,
}));

vi.mock("@/config/r2-env.js", () => ({
  addR2EnvironmentIssues: () => undefined,
  r2EnvironmentShape: {},
}));

vi.mock("dotenv/config", () => ({}));

const originalEnvironment = { ...process.env };

const BASE_ENVIRONMENT: Record<string, string> = {
  NODE_ENV: "test",
  SERVER_URL: "http://api.shario.localhost:4000",
  CLIENT_URL: "http://shario.localhost:3000",
  MONGO_URI: "mongodb://127.0.0.1:27017/shario-test",
  REDIS_URL: "redis://127.0.0.1:6379",
  ACCESS_TOKEN_SECRET: "access-token-secret-with-thirty-two-bytes",
  REFRESH_TOKEN_SECRET: "refresh-token-secret-with-thirty-two-bytes",
  AUTH_EMAIL: "auth@example.com",
  EMAIL_USER: "mail@example.com",
  EMAIL_PASSWORD: "password",
  EMAIL_SECRET_KEY: "email-secret-key-long-enough",
  COMMUNICATION_SCHEDULER_INTERVAL_MS: "60000",
  STRIPE_KEY: "sk_test_example",
  WEBHOOK_SECRET: "whsec_example",
};

const loadEnvironment = async (
  overrides: Record<string, string | undefined> = {},
) => {
  for (const key of Object.keys(process.env)) {
    delete process.env[key];
  }

  Object.assign(process.env, BASE_ENVIRONMENT);

  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  vi.resetModules();
  return import("@/config/env.js");
};

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    delete process.env[key];
  }
  Object.assign(process.env, originalEnvironment);
  vi.resetModules();
});

describe("platform email and legacy webhook environment", () => {
  const postmarkOnly = {
    AUTH_EMAIL: undefined,
    EMAIL_USER: undefined,
    EMAIL_PASSWORD: undefined,
    POSTMARK_SYSTEM_SERVER_TOKEN: "server-token",
    POSTMARK_SYSTEM_FROM_EMAIL: "hello@notify.shario.io",
  };

  it("starts with Postmark as the only email provider", async () => {
    const { env } = await loadEnvironment(postmarkOnly);

    expect(env.EMAIL_USER).toBeUndefined();
    expect(env.AUTH_EMAIL).toBeUndefined();
    expect(env.POSTMARK_SYSTEM_FROM_EMAIL).toBe("hello@notify.shario.io");
  });

  it("requires some way to send platform email", async () => {
    await expect(
      loadEnvironment({
        ...postmarkOnly,
        POSTMARK_SYSTEM_SERVER_TOKEN: undefined,
      }),
    ).rejects.toThrow(/POSTMARK_SYSTEM_SERVER_TOKEN/);
  });

  it("rejects a mailbox without its password", async () => {
    await expect(
      loadEnvironment({ ...postmarkOnly, EMAIL_USER: "team@shario.io" }),
    ).rejects.toThrow(/EMAIL_PASSWORD/);
  });

  it("keeps a complete SMTP mailbox working without Postmark", async () => {
    const { env } = await loadEnvironment();

    expect(env.EMAIL_USER).toBe("mail@example.com");
  });

  it("needs the legacy checkout webhook secret only when that webhook is enabled", async () => {
    await expect(
      loadEnvironment({ WEBHOOK_SECRET: undefined }),
    ).resolves.toBeDefined();
    await expect(
      loadEnvironment({
        WEBHOOK_SECRET: undefined,
        LEGACY_PLATFORM_CHECKOUT_WEBHOOK_ENABLED: "true",
      }),
    ).rejects.toThrow(/WEBHOOK_SECRET/);
  });
});
