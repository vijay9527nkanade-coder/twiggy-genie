import { errorResponse, readJson } from "@/lib/http";
import { createEvalUserAndToken } from "@/services/auth.service";

/**
 * Evaluation contract endpoint:
 * POST /api/eval/token with {"diet","allergens","city","budget"}
 * creates a fresh isolated user and returns {"token"} usable as MCP bearer token.
 */
export async function POST(request: Request) {
  try {
    const body = await readJson<{
      diet?: string;
      allergens?: string[];
      city?: string;
      budget?: number | null;
      address?: string;
      name?: string;
    }>(request);

    const { user, token, expiresAt } = await createEvalUserAndToken({
      diet: body.diet,
      allergens: body.allergens,
      city: body.city,
      budget: body.budget,
      address: body.address,
      name: body.name,
    });

    return Response.json(
      {
        token,
        expiresAt,
        user: {
          id: user.id,
          city: user.city,
          address: user.address,
          diet: user.diet,
          allergens: user.allergens,
          defaultBudget: user.defaultBudget,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return errorResponse(error);
  }
}
