import { TeamSettings } from '@/components/settings/team-settings';

export default function TeamPage() {
  return (
    <section className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-zinc-900">Team and Users</h2>
        <p className="text-sm text-zinc-500">
          Manage your business name, team members, roles, and access.
        </p>
      </div>
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-zinc-100 md:p-6">
        <TeamSettings />
      </div>
    </section>
  );
}
