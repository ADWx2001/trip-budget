import { getCurrentUser } from "@/lib/auth/session";
import { findOwnedTrip } from "@/lib/services/core";
import { buildTripReport } from "@/lib/reports/build";
import { toCsv } from "@/lib/reports/model";
import { toPdf, toXlsx } from "@/lib/reports/render";

export const runtime = "nodejs";

const TYPES = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
} as const;

export async function GET(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  // Same ownership rule as every page: someone else's trip looks exactly like a missing one.
  const trip = await findOwnedTrip(tripId, user.id);
  if (!trip) return new Response("Not found", { status: 404 });

  const format = new URL(request.url).searchParams.get("format") ?? "pdf";
  if (!(format in TYPES)) return new Response("Unsupported format", { status: 400 });

  const report = await buildTripReport(tripId);
  const body: BodyInit =
    format === "csv" ? toCsv(report) : ((format === "xlsx" ? await toXlsx(report) : await toPdf(report)) as unknown as BodyInit);
  const safeName = trip.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60) || "trip";
  return new Response(body, {
    headers: {
      "Content-Type": TYPES[format as keyof typeof TYPES],
      "Content-Disposition": `attachment; filename="${safeName}-report.${format}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
