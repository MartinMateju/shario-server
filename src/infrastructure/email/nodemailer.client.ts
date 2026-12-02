import nodemailer, {
  type SendMailOptions,
  type SentMessageInfo,
  type Transporter,
} from "nodemailer";

let transporter: Transporter<SentMessageInfo> | null = null;

const getDefaultFromName = (): string =>
  process.env.EMAIL_FROM_NAME?.trim() || "shario.io";

const POSTMARK_SMTP_HOST = "smtp.postmarkapp.com";
// Postmark accepts STARTTLS on 587 and does not offer implicit TLS on 465.
const POSTMARK_SMTP_PORT = 587;

type SmtpSettings = {
  host: string;
  port: number;
  secure: boolean;
  requireTLS?: boolean;
  user: string;
  pass: string;
  sender: string;
  headers?: Record<string, string>;
};

const readEnv = (name: string): string | undefined =>
  process.env[name]?.trim() || undefined;

const getAllowSelfSigned = (): boolean => {
  return process.env.EMAIL_ALLOW_SELF_SIGNED === "true";
};

/**
 * A dedicated SMTP mailbox (EMAIL_USER/EMAIL_PASSWORD) wins when configured.
 * Otherwise platform mail goes through the same Postmark server as managed
 * email, using its server token as both SMTP username and password.
 */
const resolveSmtpSettings = (): SmtpSettings => {
  const user = readEnv("EMAIL_USER");
  const pass = readEnv("EMAIL_PASSWORD");

  if (user || pass) {
    if (!user || !pass) {
      throw new Error(
        "Email: set both EMAIL_USER and EMAIL_PASSWORD, or remove both to send through Postmark.",
      );
    }

    return {
      host: readEnv("EMAIL_HOST") || "smtp.gmail.com",
      port: Number(readEnv("EMAIL_PORT") || 465),
      secure: process.env.EMAIL_SECURE !== "false",
      user,
      pass,
      sender: user,
    };
  }

  const token = readEnv("POSTMARK_SYSTEM_SERVER_TOKEN");
  const sender = readEnv("POSTMARK_SYSTEM_FROM_EMAIL");

  if (!token || !sender) {
    throw new Error(
      "Email: configure POSTMARK_SYSTEM_SERVER_TOKEN and POSTMARK_SYSTEM_FROM_EMAIL, " +
        "or EMAIL_USER and EMAIL_PASSWORD for a separate SMTP mailbox.",
    );
  }

  return {
    host: POSTMARK_SMTP_HOST,
    port: POSTMARK_SMTP_PORT,
    secure: false,
    requireTLS: true,
    user: token,
    pass: token,
    sender,
    headers: {
      "X-PM-Message-Stream": readEnv("POSTMARK_MESSAGE_STREAM") || "outbound",
    },
  };
};

export const getEmailUser = (): string => {
  return resolveSmtpSettings().sender;
};

/** Sender for account, verification and support mail. */
export const getPlatformSenderEmail = (): string =>
  readEnv("AUTH_EMAIL") ||
  readEnv("POSTMARK_SYSTEM_FROM_EMAIL") ||
  readEnv("EMAIL_USER") ||
  "no-reply@shario.io";

/** Domain of the default sender, for Message-ID headers. Never throws. */
export const getDefaultSenderDomain = (): string =>
  (readEnv("EMAIL_USER") || readEnv("POSTMARK_SYSTEM_FROM_EMAIL"))?.split(
    "@",
  )[1] || "shario.io";

export const getEmailTransporter = (): Transporter<SentMessageInfo> => {
  if (transporter) {
    return transporter;
  }

  const settings = resolveSmtpSettings();

  transporter = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    ...(settings.requireTLS ? { requireTLS: true } : {}),
    connectionTimeout: Number(
      process.env.EMAIL_CONNECTION_TIMEOUT_MS || 20_000,
    ),
    greetingTimeout: Number(process.env.EMAIL_GREETING_TIMEOUT_MS || 20_000),
    socketTimeout: Number(process.env.EMAIL_SOCKET_TIMEOUT_MS || 60_000),
    auth: {
      user: settings.user,
      pass: settings.pass,
    },
    ...(settings.headers ? { headers: settings.headers } : {}),
    ...(getAllowSelfSigned()
      ? {
          tls: {
            rejectUnauthorized: false,
          },
        }
      : {}),
  });

  return transporter;
};

export const closeEmailTransporter = (): void => {
  if (!transporter) {
    return;
  }

  transporter.close();
  transporter = null;
};

export type SendEmailParams = SendMailOptions & {
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
};

export const sendEmail = async (
  mailOptions: SendEmailParams,
): Promise<SentMessageInfo> => {
  const from =
    mailOptions.from || `${getDefaultFromName()} <${getEmailUser()}>`;

  if (!mailOptions.to) {
    throw new Error("sendEmail: missing 'to'");
  }

  if (!mailOptions.subject) {
    throw new Error("sendEmail: missing 'subject'");
  }

  if (!mailOptions.html && !mailOptions.text) {
    throw new Error("sendEmail: missing 'html' or 'text'");
  }

  return getEmailTransporter().sendMail({
    ...mailOptions,
    from,
  });
};
