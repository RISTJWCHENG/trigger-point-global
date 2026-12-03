import Link from "next/link";
import { redirect } from "next/navigation";
import { DismissReport } from "@/components/dismiss-report";
import { getCurrentUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { listOpenReports } from "@/lib/market-service";

export default async function ModerationPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/signin?next=/moderation");
  const reports = await listOpenReports(user.id);
  return (
    <div className="mx-auto max-w-[760px] px-4 py-6 lg:px-8">
      <h1 className="text-2xl font-medium tracking-tight">Moderation queue</h1>
      <p className="mt-1 text-sm text-secondary">A flag leaves the queue after two different people agree. The person who filed it does not count.</p>
      {reports.length === 0 ? (
        <p className="mt-6 text-sm text-secondary">No open flags.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
          {reports.map((report) => (
            <li key={report.id} className="px-4 py-3 text-sm" data-testid="report-row">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={`/market/${report.market.slug}`} className="font-medium text-ink hover:underline">
                    {report.market.question}
                  </Link>
                  <p className="mt-1 text-secondary">
                    {report.reason}
                    {report.note ? ` · ${report.note}` : ""} · {report.user.name} · {formatDateTime(report.createdAt.toISOString())}
                  </p>
                </div>
                <DismissReport id={report.id} reviews={report.reviewCount} agreed={report.agreed} own={report.own} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
