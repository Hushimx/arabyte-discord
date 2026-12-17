import { NextResponse, type NextRequest } from "next/server";
import { exchangeCode, getCurrentUser } from "@/lib/discord";
import { env } from "@/lib/env";
import { createSession } from "@/lib/session";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const expected = req.cookies.get("arabyte_oauth_state")?.value;
  const fail = (reason: string) => NextResponse.redirect(`${env.dashboardUrl}/?error=${reason}`);

  if (req.nextUrl.searchParams.get("error")) return fail("cancelled");
  if (!code || !state || !expected || state !== expected) return fail("state");

  try {
    const token = await exchangeCode(code);
    const user = await getCurrentUser(token.access_token);
    await createSession({
      userId: user.id,
      username: user.global_name ?? user.username,
      avatar: user.avatar,
      accessToken: token.access_token,
      expiresAt: Date.now() + token.expires_in * 1000,
    });
  } catch {
    return fail("login");
  }

  const res = NextResponse.redirect(`${env.dashboardUrl}/dashboard`);
  res.cookies.delete({ name: "arabyte_oauth_state", path: "/api/auth" });
  return res;
}
