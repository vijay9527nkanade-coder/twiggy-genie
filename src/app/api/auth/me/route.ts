import { errorResponse, readJson } from "@/lib/http";
import { requireUserFromRequest, updateUserProfile } from "@/services/auth.service";
import { getUserPreferences } from "@/services/preferences.service";

export async function GET(request: Request) {
  try {
    const { user } = await requireUserFromRequest(request);
    const preferences = await getUserPreferences(user.id);
    return Response.json({ user, preferences });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const { user } = await requireUserFromRequest(request);
    const body = await readJson<{
      name?: string;
      address?: string;
      city?: string;
      diet?: string;
      allergens?: string[];
      defaultBudget?: number | null;
      default_budget?: number | null;
    }>(request);

    const updated = await updateUserProfile(user.id, {
      name: body.name,
      address: body.address,
      city: body.city,
      diet: body.diet,
      allergens: body.allergens,
      defaultBudget:
        body.defaultBudget !== undefined ? body.defaultBudget : body.default_budget,
    });
    return Response.json({ user: updated });
  } catch (error) {
    return errorResponse(error);
  }
}

export { PUT as PATCH };
