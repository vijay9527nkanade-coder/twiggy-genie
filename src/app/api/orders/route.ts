import { errorResponse, readJson } from "@/lib/http";
import { requireUserFromRequest } from "@/services/auth.service";
import { listOrders, placeOrder } from "@/services/commerce.service";

export async function GET(request: Request) {
  try {
    const { user } = await requireUserFromRequest(request);
    const orders = await listOrders(user);
    return Response.json({ count: orders.length, orders });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireUserFromRequest(request);
    const body = await readJson<{
      confirmation_id?: string;
      confirm_high_value?: boolean;
      idempotency_key?: string;
    }>(request);

    const order = await placeOrder(user, {
      confirmation_id: body.confirmation_id ?? "",
      confirm_high_value: body.confirm_high_value,
      idempotency_key: body.idempotency_key,
    });
    return Response.json(order, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
