import { NextResponse } from "next/server";
import { errorPayload } from "./errors";

export function apiError(error: unknown) {
  const payload = errorPayload(error);
  if (payload.status >= 500) console.error(error);
  return NextResponse.json(payload.body, { status: payload.status });
}
