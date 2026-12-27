import { errorResponse } from "@/lib/http";
import { requireUserFromRequest } from "@/services/auth.service";
import { previewOrder } from "@/services/commerce.service";

export async function POST(request: Request) {
  try {
    const { user } = await requireUserFromRequest(request);
    const preview = await previewOrder(user);
    return Response.json(preview);
  } catch (error) {
    return errorResponse(error);
  }
}
