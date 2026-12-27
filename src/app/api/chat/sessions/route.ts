import { errorResponse } from "@/lib/http";
import { getSessionMessages, listSessions } from "@/services/agent.service";
import { requireUserFromRequest } from "@/services/auth.service";

export async function GET(request: Request) {
  try {
    const { user } = await requireUserFromRequest(request);
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId");

    if (sessionId) {
      const messages = await getSessionMessages(user.id, sessionId);
      return Response.json({ sessionId, messages });
    }

    const sessions = await listSessions(user.id);
    return Response.json({ sessions });
  } catch (error) {
    return errorResponse(error);
  }
}
