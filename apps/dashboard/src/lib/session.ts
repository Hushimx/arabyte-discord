import "server-only";
import { createHash } from "node:crypto";
import { EncryptJWT, jwtDecrypt } from "jose";
import { cookies } from "next/headers";
import { env } from "./env";

/**
 * The login session lives in one encrypted cookie (JWE, A256GCM).
 * It holds the Discord access token, so it is encrypted, not only signed.
 */
export interface Session {
  userId: string;
  username: string;
  avatar: string | null;
  accessToken: string;
  /** ms since epoch when the Discord token expires */
  expiresAt: number;
}

const COOKIE = "arabyte_session";
const MAX_AGE_SECONDS = 7 * 24 * 3600;

function key(): Uint8Array {
  return createHash("sha256").update(env.sessionSecret).digest();
}

export async function createSession(session: Session): Promise<void> {
  const token = await new EncryptJWT({ ...session })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE_SECONDS}s`)
    .encrypt(key());
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    secure: env.dashboardUrl.startsWith("https://"),
    sameSite: "lax",
    path: "/",
    maxAge: Math.min(MAX_AGE_SECONDS, Math.floor((session.expiresAt - Date.now()) / 1000)),
  });
}

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtDecrypt(token, key());
    const s = payload as unknown as Session;
    if (!s.userId || !s.accessToken || s.expiresAt < Date.now()) return null;
    return s;
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE);
}
