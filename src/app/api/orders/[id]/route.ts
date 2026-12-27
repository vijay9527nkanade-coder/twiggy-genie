import { errorResponse } from "@/lib/http";
import { requireUserFromRequest } from "@/services/auth.service";
import { trackOrder } from "@/services/commerce.service";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireUserFromRequest(request);
    const { id } = await context.params;
    const order = await trackOrder(user, id);
    return Response.json(order);
  } catch (error) {
    return errorResponse(error);
  }
}
