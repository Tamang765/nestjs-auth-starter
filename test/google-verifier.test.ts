import assert from "node:assert/strict";
import test from "node:test";
import { GoogleIdTokenVerifier } from "../src/features/auth/google-id-token.verifier.js";

test("Google verifier restricts audiences, validates identity claims and hides provider errors", async () => {
  const original = process.env.GOOGLE_CLIENT_IDS;
  try {
    process.env.GOOGLE_CLIENT_IDS = " web-client , native-client ";
    const verifier = new GoogleIdTokenVerifier();
    let audiences: string[] = [];
    let payload: Record<string, unknown> = {
      iss: "https://accounts.google.com", aud: "web-client",
      exp: Math.floor(Date.now() / 1000) + 3600, sub: "stable-google-id",
      email: " Person@Example.org ", email_verified: true,
    };
    Object.defineProperty(verifier, "client", { value: {
      verifyIdToken: async ({ audience }: { audience: string[] }) => {
        audiences = audience;
        return { getPayload: () => payload };
      },
    } });
    assert.deepEqual(await verifier.verify("signed-token"), {
      subject: "stable-google-id", email: "person@example.org",
    });
    assert.deepEqual(audiences, ["web-client", "native-client"]);
    for (const change of [
      { iss: "https://evil.example" }, { aud: "evil-client" }, { exp: 1 },
      { email_verified: false },
      { email: undefined }, { sub: "" }, { email: "invalid" },
    ]) {
      payload = { ...payload, iss: "https://accounts.google.com", aud: "web-client",
        exp: Math.floor(Date.now() / 1000) + 3600, sub: "stable-google-id",
        email: "person@example.org", email_verified: true, ...change };
      await assert.rejects(verifier.verify("signed-token"), (error: { code: string }) => error.code === "INVALID_GOOGLE_TOKEN");
    }
    Object.defineProperty(verifier, "client", { value: {
      verifyIdToken: async () => { throw new Error("sensitive provider failure"); },
    } });
    await assert.rejects(verifier.verify("bad-token"), (error: { code: string; message: string }) =>
      error.code === "INVALID_GOOGLE_TOKEN" && !error.message.includes("sensitive"));

    delete process.env.GOOGLE_CLIENT_IDS;
    const disabled = new GoogleIdTokenVerifier();
    await assert.rejects(disabled.verify("anything"), (error: { code: string }) => error.code === "GOOGLE_SIGN_IN_UNAVAILABLE");
  } finally {
    if (original === undefined) delete process.env.GOOGLE_CLIENT_IDS;
    else process.env.GOOGLE_CLIENT_IDS = original;
  }
});
