import { TradeError } from "./errors";
import { userForApiKey } from "./market-service";
import { clientKey, rateLimit } from "./rate-limit";

/** Anonymous reads stay open. A Bearer key must be real, and it gets a higher cap. */
export async function guardPublicRead(request: Request, bucket: string) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    rateLimit(clientKey(request, bucket), 60);
    return null;
  }
  const user = await userForApiKey(token);
  if (!user) throw new TradeError("Unknown API key", 401);
  rateLimit(`v0-key:${user.id}:${bucket}`, 300);
  return user.id;
}
