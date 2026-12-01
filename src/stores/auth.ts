import { atom, computed } from "nanostores";
import * as authApi from "../api/auth";
import { getErrorMessage, setAuthToken, setRefreshHandler } from "../api/client";
import * as userApi from "../api/user";
import type {
  ChangePasswordPayload,
  LoginPayload,
  RegisterPayload,
  TokenPair,
  UpdateProfilePayload,
  User,
  VerifyPayload,
} from "../types/user";

const ACCESS_KEY = "dz8:accessToken";
const REFRESH_KEY = "dz8:refreshToken";
const PENDING_USER_KEY = "dz8:pendingUserId";

export const $user = atom<User | null>(null);
export const $accessToken = atom<string | null>(localStorage.getItem(ACCESS_KEY));
export const $refreshToken = atom<string | null>(localStorage.getItem(REFRESH_KEY));
export const $pendingUserId = atom<string | null>(localStorage.getItem(PENDING_USER_KEY));
export const $authLoading = atom(false);
export const $authError = atom<string | null>(null);
export const $authMessage = atom<string | null>(null);

export const $isAuthenticated = computed($accessToken, (token) => Boolean(token));

function persistTokens(pair: TokenPair | null): void {
  if (pair) {
    $accessToken.set(pair.accessToken);
    $refreshToken.set(pair.refreshToken);
    setAuthToken(pair.accessToken);
    localStorage.setItem(ACCESS_KEY, pair.accessToken);
    localStorage.setItem(REFRESH_KEY, pair.refreshToken);
    return;
  }

  $accessToken.set(null);
  $refreshToken.set(null);
  setAuthToken(null);
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

function persistPendingUserId(userId: string | null): void {
  $pendingUserId.set(userId);
  if (userId) localStorage.setItem(PENDING_USER_KEY, userId);
  else localStorage.removeItem(PENDING_USER_KEY);
}

export function clearAuthFeedback(): void {
  $authError.set(null);
  $authMessage.set(null);
}

async function refreshSession(): Promise<string | null> {
  const currentRefresh = $refreshToken.get();
  if (!currentRefresh) {
    persistTokens(null);
    $user.set(null);
    return null;
  }

  try {
    const result = await authApi.refresh(currentRefresh);
    persistTokens(result);
    $user.set(result.user);
    return result.accessToken;
  } catch {
    persistTokens(null);
    $user.set(null);
    return null;
  }
}

setRefreshHandler(refreshSession);

export async function bootstrapAuth(): Promise<void> {
  const access = $accessToken.get();
  const refresh = $refreshToken.get();
  setAuthToken(access);

  if (!access && !refresh) return;

  $authLoading.set(true);
  try {
    if (access) {
      try {
        const user = await userApi.fetchMe();
        $user.set(user);
        return;
      } catch {
        // Access мог истечь — пробуем refresh.
      }
    }

    const nextAccess = await refreshSession();
    if (!nextAccess) return;
    const user = await userApi.fetchMe();
    $user.set(user);
  } catch {
    persistTokens(null);
    $user.set(null);
  } finally {
    $authLoading.set(false);
  }
}

export async function registerUser(payload: RegisterPayload): Promise<boolean> {
  clearAuthFeedback();
  $authLoading.set(true);
  try {
    const result = await authApi.register(payload);
    persistPendingUserId(result.user.id);
    $authMessage.set(result.message);
    return true;
  } catch (error) {
    $authError.set(getErrorMessage(error));
    return false;
  } finally {
    $authLoading.set(false);
  }
}

export async function verifyUser(code: string): Promise<boolean> {
  clearAuthFeedback();
  const userId = $pendingUserId.get();
  if (!userId) {
    $authError.set("Нет пользователя для подтверждения. Зарегистрируйтесь снова.");
    return false;
  }

  $authLoading.set(true);
  try {
    const payload: VerifyPayload = { userId, code };
    const result = await authApi.verify(payload);
    persistPendingUserId(null);
    $authMessage.set(`Аккаунт ${result.user.email} подтверждён. Теперь можно войти.`);
    return true;
  } catch (error) {
    $authError.set(getErrorMessage(error));
    return false;
  } finally {
    $authLoading.set(false);
  }
}

export async function loginUser(payload: LoginPayload): Promise<boolean> {
  clearAuthFeedback();
  $authLoading.set(true);
  try {
    const result = await authApi.login(payload);
    persistTokens(result);
    $user.set(result.user);
    return true;
  } catch (error) {
    $authError.set(getErrorMessage(error));
    return false;
  } finally {
    $authLoading.set(false);
  }
}

export async function logoutUser(): Promise<void> {
  clearAuthFeedback();
  const refresh = $refreshToken.get();
  try {
    await authApi.logout(refresh);
  } catch {
    // локальный logout всё равно выполняем
  }
  persistTokens(null);
  $user.set(null);
}

export async function saveProfile(payload: UpdateProfilePayload): Promise<boolean> {
  clearAuthFeedback();
  $authLoading.set(true);
  try {
    const user = await userApi.updateProfile(payload);
    $user.set(user);
    $authMessage.set("Профиль обновлён");
    return true;
  } catch (error) {
    $authError.set(getErrorMessage(error));
    return false;
  } finally {
    $authLoading.set(false);
  }
}

export async function savePassword(payload: ChangePasswordPayload): Promise<boolean> {
  clearAuthFeedback();
  $authLoading.set(true);
  try {
    await userApi.changePassword(payload);
    $authMessage.set("Пароль изменён");
    return true;
  } catch (error) {
    $authError.set(getErrorMessage(error));
    return false;
  } finally {
    $authLoading.set(false);
  }
}
