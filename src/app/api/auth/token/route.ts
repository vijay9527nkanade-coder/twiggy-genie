import { errorResponse, readJson } from "@/lib/http";
import { createApiTokenForUser, requireUserFromRequest } from "@/services/auth.service";

export async function POST(request: Request) {
  try {
    const { user } = await requireUserFromRequest(request);
    let label = "mcp-token";
    try {
      const body = await readJson<{ label?: string }>(request);
      if (body.label?.trim()) label = body.label.trim().slice(0, 64);
    } catch {
      // Optional body
    }
    const issued = await createApiTokenForUser(user.id, label);
    return Response.json(issued, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
