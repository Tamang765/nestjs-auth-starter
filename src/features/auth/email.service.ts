import { Injectable } from "@nestjs/common";
import nodemailer, { type Transporter } from "nodemailer";

@Injectable()
export class EmailService {
  private readonly transport: Transporter;
  private readonly from: string;
  private readonly url: URL;
  private readonly resetUrl: URL;

  constructor() {
    const {
      SMTP_HOST,
      SMTP_PORT,
      SMTP_USER,
      SMTP_PASSWORD,
      SMTP_FROM,
      EMAIL_VERIFICATION_URL,
      PASSWORD_RESET_URL,
    } = process.env;

    const port = Number(SMTP_PORT);
    if (
      !SMTP_HOST ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      !SMTP_FROM ||
      !EMAIL_VERIFICATION_URL ||
      !PASSWORD_RESET_URL ||
      Boolean(SMTP_USER) !== Boolean(SMTP_PASSWORD)
    ) {
      throw new Error(
        "SMTP_HOST, SMTP_PORT, SMTP_FROM, EMAIL_VERIFICATION_URL, PASSWORD_RESET_URL and paired SMTP credentials are required",
      );
    }
    this.url = new URL(EMAIL_VERIFICATION_URL);
    if (!["http:", "https:"].includes(this.url.protocol))
      throw new Error("EMAIL_VERIFICATION_URL must be HTTP(S)");
    this.resetUrl = new URL(PASSWORD_RESET_URL);
    if (
      this.resetUrl.protocol !== "https:" &&
      !(
        this.resetUrl.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(this.resetUrl.hostname)
      )
    ) {
      throw new Error(
        "PASSWORD_RESET_URL must be HTTPS or local loopback HTTP",
      );
    }
    this.from = SMTP_FROM;
    this.transport = nodemailer.createTransport({
      host: SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465 && process.env.SMTP_REQUIRE_TLS !== "false",
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
      ...(SMTP_USER && { auth: { user: SMTP_USER, pass: SMTP_PASSWORD } }),
    });
  }

  async sendVerification(email: string, token: string) {
    const url = new URL(this.url);
    url.searchParams.set("token", token);
    await this.transport.sendMail({
      from: this.from,
      to: email,
      subject: "Verify your email address",
      text: `Verify your email address by opening this link within 24 hours:\n\n${url.toString()}\n\nIf you did not register, ignore this email.`,
    });
  }

  async sendPasswordReset(email: string, token: string) {
    const url = new URL(this.resetUrl);
    url.hash = new URLSearchParams({ token }).toString();
    await this.transport.sendMail({
      from: this.from,
      to: email,
      subject: "Reset your password",
      text: `Use this link to reset your password within 20 minutes:\n\n${url.toString()}\n\nIf you did not request a reset, ignore this email.`,
    });
  }
}
