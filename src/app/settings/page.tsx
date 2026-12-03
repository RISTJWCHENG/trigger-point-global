import { redirect } from "next/navigation";
import { SettingsForm } from "@/components/settings-form";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/signin?next=/settings");
  const prefs = await prisma.user.findUnique({
    where: { id: user.id },
    select: { name: true, bio: true, avatarColor: true, notifyTrades: true, notifyMoves: true, notifyResolutions: true, notifySocial: true, apiKey: true },
  });
  if (!prefs) redirect("/signin");
  return (
    <div className="mx-auto max-w-[720px] px-4 py-6 lg:px-8">
      <h1 className="text-2xl font-medium tracking-tight">Settings</h1>
      <p className="mt-1 text-sm text-secondary">Profile, language, theme, and which notifications arrive.</p>
      <SettingsForm prefs={prefs} apiKey={prefs.apiKey} />
    </div>
  );
}
