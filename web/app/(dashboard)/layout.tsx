import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { LayoutGrid, LogOut } from "lucide-react";
import { SettingsMenu } from "@/components/SettingsMenu";
import { Logo } from "@/components/brand/Logo";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: systemAccess, error: accessError } = await supabase.rpc('system_access_status');
  if (accessError || !systemAccess?.allowed) redirect('/access-pending');

  const handleSignOut = async () => {
    "use server";
    const supabase = await createClient();
    await supabase.auth.signOut();
    redirect("/login");
  };

  return (
    <div className="flex min-h-screen flex-col bg-surface-0">
      <header className="border-b border-border bg-surface-1/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <Link href="/dashboard" aria-label="Arsenal Express — dashboard">
            <Logo />
          </Link>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-surface-2 hover:text-foreground">
              <LayoutGrid size={16} aria-hidden /> Ferramentas
            </Link>
            <a href="/criadores" className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-surface-2 hover:text-foreground">Criadores</a>

            <span className="hidden font-mono text-xs text-muted-foreground sm:inline">{user.email}</span>
            <SettingsMenu isAdmin={!!systemAccess?.isAdmin} />
            <form action={handleSignOut}>
              <button
                type="submit"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
              >
                <LogOut className="h-4 w-4" aria-hidden /> Sair
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">{children}</main>
    </div>
  );
}
