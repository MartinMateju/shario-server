import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createTransport: vi.fn(),
  sendMail: vi.fn(),
}));

vi.mock("nodemailer", () => ({
  default: { createTransport: mocks.createTransport },
}));

import {
  closeEmailTransporter,
  getEmailTransporter,
  getPlatformSenderEmail,
  sendEmail,
} from "@/infrastructure/email/nodemailer.client.js";

const EMAIL_KEYS = [
  "AUTH_EMAIL",
  "EMAIL_USER",
  "EMAIL_PASSWORD",
  "EMAIL_HOST",
  "EMAIL_PORT",
  "EMAIL_SECURE",
  "EMAIL_FROM_NAME",
  "POSTMARK_SYSTEM_SERVER_TOKEN",
  "POSTMARK_SYSTEM_FROM_EMAIL",
  "POSTMARK_MESSAGE_STREAM",
] as const;
const saved = Object.fromEntries(
  EMAIL_KEYS.map((key) => [key, process.env[key]]),
);

const usePostmarkOnly = () => {
  process.env.POSTMARK_SYSTEM_SERVER_TOKEN = "server-token";
  process.env.POSTMARK_SYSTEM_FROM_EMAIL = "hello@notify.shario.io";
};

describe("platform email transport", () => {
  beforeEach(() => {
    closeEmailTransporter();
    vi.clearAllMocks();
    for (const key of EMAIL_KEYS) delete process.env[key];
    mocks.createTransport.mockReturnValue({
      close: vi.fn(),
      sendMail: mocks.sendMail,
    });
  });

  afterEach(() => {
    closeEmailTransporter();
    for (const key of EMAIL_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it("sends through Postmark SMTP with the system server token when no mailbox is configured", () => {
    usePostmarkOnly();

    getEmailTransporter();

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.postmarkapp.com",
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user: "server-token", pass: "server-token" },
        headers: { "X-PM-Message-Stream": "outbound" },
      }),
    );
  });

  it("uses the configured Postmark message stream", () => {
    usePostmarkOnly();
    process.env.POSTMARK_MESSAGE_STREAM = "platform";

    getEmailTransporter();

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: { "X-PM-Message-Stream": "platform" },
      }),
    );
  });

  it("defaults the sender to the verified Postmark system address", async () => {
    usePostmarkOnly();

    await sendEmail({ to: "guest@example.test", subject: "Hi", text: "Hello" });

    expect(mocks.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ from: "shario.io <hello@notify.shario.io>" }),
    );
    expect(getPlatformSenderEmail()).toBe("hello@notify.shario.io");
  });

  it("keeps a configured SMTP mailbox when one is set", async () => {
    usePostmarkOnly();
    process.env.EMAIL_USER = "team@shario.io";
    process.env.EMAIL_PASSWORD = "mailbox-password";

    await sendEmail({ to: "guest@example.test", subject: "Hi", text: "Hello" });

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: { user: "team@shario.io", pass: "mailbox-password" },
      }),
    );
    expect(mocks.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ from: "shario.io <team@shario.io>" }),
    );
  });

  it("prefers AUTH_EMAIL for account and support mail", () => {
    usePostmarkOnly();
    process.env.AUTH_EMAIL = "accounts@notify.shario.io";

    expect(getPlatformSenderEmail()).toBe("accounts@notify.shario.io");
  });

  it("refuses a half-configured mailbox instead of silently switching providers", () => {
    usePostmarkOnly();
    process.env.EMAIL_USER = "team@shario.io";

    expect(() => getEmailTransporter()).toThrow(/EMAIL_PASSWORD/);
  });

  it("explains what to configure when neither provider is set", () => {
    expect(() => getEmailTransporter()).toThrow(
      /POSTMARK_SYSTEM_SERVER_TOKEN and POSTMARK_SYSTEM_FROM_EMAIL/,
    );
  });
});
