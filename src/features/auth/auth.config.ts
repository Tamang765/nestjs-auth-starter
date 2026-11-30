function lifetime(name: string, fallback: number) {
  const value = process.env[name] ?? String(fallback);
  const seconds = Number(value);
  if (
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(seconds) ||
    seconds < 1 ||
    seconds > 2_147_483_647
  ) {
    throw new Error(
      `${name} must be a positive integer in seconds (at most 2147483647)`,
    );
  }
  return seconds;
}

export class AuthConfig {
  readonly accessTokenLifetime = lifetime("ACCESS_TOKEN_TTL_SECONDS", 15 * 60);
  readonly refreshSessionLifetime = lifetime(
    "REFRESH_TOKEN_TTL_SECONDS",
    30 * 24 * 60 * 60,
  );
}
