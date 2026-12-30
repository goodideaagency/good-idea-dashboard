import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listWorkTemplates } from '@/lib/team-data'
import { describeRepeat } from '@/lib/work-schedule'
import { serviceLabel } from '@/lib/team-projects'
import { deleteTemplate, saveTemplate } from '../work-actions'

const fieldCls =
  'mt-1 w-full border border-[#e7e2d3] bg-white px-2 py-1.5 text-sm text-gray-900 outline-none focus:border-gray-900'
const smallBtn = 'border border-[#e7e2d3] bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-[#f6f1e4]'

function TemplateForm({ t }: { t?: Awaited<ReturnType<typeof listWorkTemplates>>[number] }) {
  return (
    <form action={saveTemplate} className="mt-3 grid max-w-xl gap-3 border border-[#e7e2d3] bg-white p-4">
      <label className="text-xs font-medium text-gray-500">
        Service (the key the projects use, for example wl-ppc)
        <input name="service_key" required defaultValue={t?.service_key ?? ''} readOnly={!!t} maxLength={80} className={fieldCls} />
      </label>
      <label className="text-xs font-medium text-gray-500">
        What it is for
        <select name="kind" defaultValue={t?.kind ?? 'work'} disabled={!!t} className={fieldCls}>
          <option value="work">The working checklist on each project</option>
          <option value="audit">The account-manager audit task for each client</option>
        </select>
        {t && <input type="hidden" name="kind" value={t.kind} />}
      </label>
      {!t || t.kind === 'audit' ? (
        <label className="text-xs font-medium text-gray-500">
          Audit task title (audit templates only)
          <input name="title" defaultValue={t?.title ?? ''} maxLength={200} className={fieldCls} />
        </label>
      ) : (
        <input type="hidden" name="title" value="" />
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs font-medium text-gray-500">
          Repeats
          <select name="cadence_kind" defaultValue={t?.cadence_kind ?? 'weekly'} className={fieldCls}>
            <option value="weekly">Every week</option>
            <option value="monthly">Every month</option>
            <option value="every_n_days">Every N days</option>
            <option value="once">One time (no repeat)</option>
          </select>
        </label>
        <label className="text-xs font-medium text-gray-500">
          If every N days, how many
          <input name="interval_days" type="number" min={1} max={365} defaultValue={t?.interval_days ?? ''} className={fieldCls} />
        </label>
      </div>
      <label className="text-xs font-medium text-gray-500">
        Checklist (one item per line)
        <textarea name="items" rows={6} defaultValue={t?.items.join('\n') ?? ''} className={fieldCls} />
      </label>
      <label className="flex items-center gap-2 text-xs text-gray-700">
        <input type="checkbox" name="active" defaultChecked={t?.active ?? true} />
        Use this template
      </label>
      <div>
        <button type="submit" className={smallBtn}>
          Save template
        </button>
      </div>
    </form>
  )
}

export default async function TeamTemplatesPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (!ctx.can('manage_forms_and_recurrence')) redirect('/team')
  const { error, saved } = await searchParams
  const templates = await listWorkTemplates()

  return (
    <div>
      <h1 className="text-2xl">Templates</h1>
      <p className="mt-1 max-w-2xl text-sm text-gray-500">
        One checklist per service. A new project of that service starts with it. For a repeating service, each time a round is finished
        the checklist is reset from the template; the date the schedule starts from is set on each project.
      </p>
      {error && <p className="mt-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {saved && !error && <p className="mt-4 bg-green-50 px-3 py-2 text-sm text-green-800">{saved}</p>}

      <div className="mt-6 space-y-4">
        {templates.length === 0 && <p className="text-sm text-gray-500">No templates yet.</p>}
        {templates.map((t) => (
          <details key={`${t.service_key}/${t.kind}`} className="border border-[#ece7d8] bg-[#fbf9f1] p-4">
            <summary className="cursor-pointer text-sm font-medium">
              {serviceLabel(t.service_key)} · {t.kind === 'audit' ? 'audit task' : 'project checklist'}
              <span className="ml-2 font-normal text-gray-500">
                {t.cadence_kind === 'once'
                  ? 'One time'
                  : describeRepeat({ kind: t.cadence_kind, interval: t.interval_days, anchor: '2000-01-03' }).replace(/ on .*/, '')}
                , {t.items.length}{' '}
                {t.items.length === 1 ? 'item' : 'items'}
                {t.active ? '' : ' · not in use'}
              </span>
            </summary>
            <TemplateForm t={t} />
            <form action={deleteTemplate} className="mt-2">
              <input type="hidden" name="service_key" value={t.service_key} />
              <input type="hidden" name="kind" value={t.kind} />
              <button type="submit" className="text-xs text-gray-600 underline underline-offset-2 hover:text-gray-900">
                Remove this template
              </button>
            </form>
          </details>
        ))}
      </div>

      <h2 className="mt-10 text-base">Add a template</h2>
      <TemplateForm />
    </div>
  )
}
