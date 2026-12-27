import { errorResponse, readJson } from "@/lib/http";
import { requireUserFromRequest } from "@/services/auth.service";
import { addToCart, updateCartItemQuantity } from "@/services/commerce.service";

export async function POST(request: Request) {
  try {
    const { user } = await requireUserFromRequest(request);
    const body = await readJson<{
      dish_id?: string;
      quantity?: number;
      special_note?: string;
      replace_cart?: boolean;
    }>(request);

    const cart = await addToCart(user, {
      dish_id: body.dish_id ?? "",
      quantity: body.quantity,
      special_note: body.special_note,
      replace_cart: body.replace_cart,
    });
    return Response.json(cart, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { user } = await requireUserFromRequest(request);
    const body = await readJson<{ dish_id?: string; quantity?: number }>(request);
    const cart = await updateCartItemQuantity(user, {
      dish_id: body.dish_id ?? "",
      quantity: body.quantity ?? 0,
    });
    return Response.json(cart);
  } catch (error) {
    return errorResponse(error);
  }
}
