import { errorResponse } from "@/lib/http";
import { requireUserFromRequest } from "@/services/auth.service";
import { clearCart, viewCart } from "@/services/commerce.service";

export async function GET(request: Request) {
  try {
    const { user } = await requireUserFromRequest(request);
    const cart = await viewCart(user);
    return Response.json(cart);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await requireUserFromRequest(request);
    const cart = await clearCart(user);
    return Response.json(cart);
  } catch (error) {
    return errorResponse(error);
  }
}
