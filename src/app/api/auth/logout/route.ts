import { SESSION_COOKIE_NAME } from "@/lib/constants";
import { clearSessionCookie, errorResponse, extractBearerToken, extractCookie } from "@/lib/http";
import { revokeToken } from "@/services/auth.service";

export async function POST(request: Request) {
  try {
    const token =
      extractBearerToken(request) ?? extractCookie(request, SESSION_COOKIE_NAME);
    if (token) {
      await revokeToken(token);
    }
    const response = Response.json({ ok: true });
    response.headers.append("Set-Cookie", clearSessionCookie());
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
