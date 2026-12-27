import { errorResponse, readJson } from "@/lib/http";
import { requireUserFromRequest } from "@/services/auth.service";
import { cancelOrder } from "@/services/commerce.service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireUserFromRequest(request);
    const { id } = await context.params;
    let reason: string | undefined;
    try {
      const body = await readJson<{ reason?: string }>(request);
      reason = body.reason;
    } catch {
      // Optional body
    }
    const order = await cancelOrder(user, id, reason);
    return Response.json(order);
  } catch (error) {
    return errorResponse(error);
  }
}
