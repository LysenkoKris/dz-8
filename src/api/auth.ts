import type {
  LoginPayload,
  RegisterPayload,
  TokenPair,
  User,
  VerifyPayload,
} from "../types/user";
import { api } from "./client";

export async function register(payload: RegisterPayload): Promise<{
  user: User;
  message: string;
}> {
  const { data } = await api.post<{ user: User; message: string }>("/auth/register", payload);
  return data;
}

export async function verify(payload: VerifyPayload): Promise<{ user: User }> {
  const { data } = await api.post<{ user: User }>("/auth/verify", payload);
  return data;
}

export async function login(
  payload: LoginPayload,
): Promise<TokenPair & { user: User }> {
  const { data } = await api.post<TokenPair & { user: User }>("/auth/login", payload);
  return data;
}

export async function refresh(
  refreshToken: string,
): Promise<TokenPair & { user: User }> {
  const { data } = await api.post<TokenPair & { user: User }>("/auth/refresh", {
    refreshToken,
  });
  return data;
}

export async function logout(refreshToken: string | null): Promise<void> {
  await api.post("/auth/logout", refreshToken ? { refreshToken } : {});
}
