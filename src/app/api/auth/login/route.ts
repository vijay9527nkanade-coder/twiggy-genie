import { AUTH_TOKEN_TTL_DAYS } from "@/lib/constants";
import { buildSessionCookie, errorResponse, readJson } from "@/lib/http";
import { logIn } from "@/services/auth.service";

export async function POST(request: Request) {
  try {
    const body = await readJson<{ email?: string; password?: string }>(request);
    const { user, token, expiresAt } = await logIn({
      email: body.email ?? "",
      password: body.password ?? "",
    });

    const response = Response.json({ user, token, expiresAt });
    response.headers.append(
      "Set-Cookie",
      buildSessionCookie(token, AUTH_TOKEN_TTL_DAYS * 24 * 60 * 60)
    );
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
