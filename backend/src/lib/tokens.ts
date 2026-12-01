import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "../db";

const ACCESS_TTL_SEC = Number(process.env.ACCESS_TOKEN_TTL_SEC ?? 900); // 15 min
const REFRESH_TTL_SEC = Number(process.env.REFRESH_TOKEN_TTL_SEC ?? 60 * 60 * 24 * 7); // 7 days
const JWT_SECRET = process.env.JWT_SECRET ?? "dz8-dev-jwt-secret-change-me";

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: number;
}

export interface AccessPayload {
  sub: string;
  typ: "access";
  iat: number;
  exp: number;
}

function b64url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input) : input;
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function fromB64url(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  return Buffer.from(padded + pad, "base64");
}

function signJwt(payload: AccessPayload): string {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const signature = createHmac("sha256", JWT_SECRET).update(data).digest();
  return `${data}.${b64url(signature)}`;
}

export function verifyAccessToken(token: string): AccessPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts;
  if (!header || !body || !signature) return null;

  const data = `${header}.${body}`;
  const expected = createHmac("sha256", JWT_SECRET).update(data).digest();
  let actual: Buffer;
  try {
    actual = fromB64url(signature);
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }

  try {
    const payload = JSON.parse(fromB64url(body).toString("utf8")) as AccessPayload;
    if (payload.typ !== "access" || typeof payload.sub !== "string") return null;
    if (typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function hashToken(token: string): string {
  return createHmac("sha256", JWT_SECRET).update(token).digest("hex");
}

export function createAccessToken(userId: string): { token: string; expiresIn: number } {
  const now = Math.floor(Date.now() / 1000);
  const token = signJwt({
    sub: userId,
    typ: "access",
    iat: now,
    exp: now + ACCESS_TTL_SEC,
  });
  return { token, expiresIn: ACCESS_TTL_SEC };
}

export async function issueTokenPair(userId: string): Promise<TokenPair> {
  const access = createAccessToken(userId);
  const refreshToken = randomBytes(48).toString("base64url");
  const tokenHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_SEC * 1000);

  await sql`
    INSERT INTO refresh_tokens (token_hash, user_id, expires_at)
    VALUES (${tokenHash}, ${userId}, ${expiresAt})
  `;

  return {
    accessToken: access.token,
    refreshToken,
    tokenType: "Bearer",
    expiresIn: access.expiresIn,
  };
}

export async function rotateRefreshToken(
  refreshToken: string,
): Promise<{ userId: string; pair: TokenPair } | null> {
  const tokenHash = hashToken(refreshToken);
  const rows = await sql<{ id: string; user_id: string }[]>`
    SELECT id, user_id
    FROM refresh_tokens
    WHERE token_hash = ${tokenHash}
      AND revoked_at IS NULL
      AND expires_at > now()
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) return null;

  await sql`
    UPDATE refresh_tokens
    SET revoked_at = now()
    WHERE id = ${row.id}
  `;

  const pair = await issueTokenPair(row.user_id);
  return { userId: row.user_id, pair };
}

export async function revokeRefreshToken(refreshToken: string): Promise<void> {
  const tokenHash = hashToken(refreshToken);
  await sql`
    UPDATE refresh_tokens
    SET revoked_at = now()
    WHERE token_hash = ${tokenHash}
      AND revoked_at IS NULL
  `;
}

export async function revokeAllRefreshTokensForUser(userId: string): Promise<void> {
  await sql`
    UPDATE refresh_tokens
    SET revoked_at = now()
    WHERE user_id = ${userId}
      AND revoked_at IS NULL
  `;
}
