import { sql } from "../db";
import type { UserRow } from "../types";
import { error, getBearerToken } from "./http";
import { verifyAccessToken } from "./tokens";

export async function requireUser(
  request: Request,
): Promise<{ user: UserRow; token: string } | Response> {
  const token = getBearerToken(request);
  if (!token) return error("Требуется авторизация", 401);

  const payload = verifyAccessToken(token);
  if (!payload) return error("Access token недействителен или истёк", 401);

  const rows = await sql<UserRow[]>`
    SELECT *
    FROM users
    WHERE id = ${payload.sub}
    LIMIT 1
  `;

  const user = rows[0];
  if (!user) return error("Пользователь не найден", 401);
  return { user, token };
}
