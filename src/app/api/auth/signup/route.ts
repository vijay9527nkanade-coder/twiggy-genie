import { AUTH_TOKEN_TTL_DAYS } from "@/lib/constants";
import { buildSessionCookie, errorResponse, readJson } from "@/lib/http";
import { signUp } from "@/services/auth.service";

export async function POST(request: Request) {
  try {
    const body = await readJson<{
      email?: string;
      password?: string;
      name?: string;
      city?: string;
      address?: string;
      diet?: string;
      allergens?: string[];
      defaultBudget?: number | null;
    }>(request);

    const { user, token, expiresAt } = await signUp({
      email: body.email ?? "",
      password: body.password ?? "",
      name: body.name,
      city: body.city,
      address: body.address,
      diet: body.diet,
      allergens: body.allergens,
      defaultBudget: body.defaultBudget,
    });

    const response = Response.json({ user, token, expiresAt }, { status: 201 });
    response.headers.append(
      "Set-Cookie",
      buildSessionCookie(token, AUTH_TOKEN_TTL_DAYS * 24 * 60 * 60)
    );
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
