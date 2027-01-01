import { sendTeamEmailsSoon } from '@/lib/team-emails'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildStoragePath, safeFileName, validateUpload } from '@/lib/files'
import type { ServiceField } from '@/lib/service-forms'
import type { Answer } from '@/lib/intake-summary'

// What happens when an agency submits a service form: a project appears for the team to work, with the
// answers kept under its Project details, where the team and that agency can read them.
//
// These run on the server with the service key, because an agency login is not allowed to create
// projects itself. Every caller has ALREADY proved from the agency's own session that the client
// belongs to them, and passes the agency id it found there.

type Ok = { ok: true; id: string }
type Fail = { ok: false }

// One answer from the form, in the shape stored and summarised. Mirrors what each field type posts.
export function parseFieldValue(formData: FormData, field: ServiceField): string | string[] | boolean | number | undefined {
  // "labels" is pick-several: every ticked option shares one field name.
  if (field.type === 'labels') {
    const values = formData.getAll(`field_${field.id}`).map(String)
    return values.length > 0 ? values : undefined
  }
  const raw = formData.get(`field_${field.id}`)
  if (field.type === 'checkbox') return raw === 'on'
  if (raw === null || raw === '') return undefined
  if (field.type === 'number') return Number(raw)
  if (field.type === 'date') return new Date(String(raw)).getTime()
  return String(raw)
}

// Every answer on the form. An upload is recorded by its file name; the file itself is attached to the
// project separately (see formFiles).
export function collectAnswers(formData: FormData, fields: ServiceField[]) {
  return fields
    .map((f) => {
      if (f.type !== 'attachment') return { id: f.id, value: parseFieldValue(formData, f) }
      const file = formData.get(`field_${f.id}`)
      return { id: f.id, value: file instanceof File && file.size > 0 ? file.name : undefined }
    })
    .filter((a) => a.value !== undefined)
}

export function formFiles(formData: FormData, fields: ServiceField[]): File[] {
  return fields
    .filter((f) => f.type === 'attachment')
    .map((f) => formData.get(`field_${f.id}`))
    .filter((f): f is File => f instanceof File && f.size > 0)
}

export type IntakeProjectInput = {
  agencyId: string
  accountId: string
  userId: string
  title: string
  serviceKey: string
  clientStatusKey: 'scoping' | 'ongoing'
  creditCost: number | null
  answers: Answer[]
  // Anything only the team should read, saved as the project's first internal note.
  note?: string
}

// Creates the project and saves the answers. On any failure nothing is left behind.
export async function createIntakeProject(input: IntakeProjectInput): Promise<Ok | Fail> {
  const admin = createAdminClient()
  const { data: status } = await admin
    .from('status_definitions')
    .select('id')
    .eq('kind', 'client')
    .eq('key', input.clientStatusKey)
    .maybeSingle()
  if (!status) return { ok: false }

  const { data: project, error } = await admin
    .from('projects')
    .insert({
      agency_id: input.agencyId,
      account_id: input.accountId,
      title: input.title,
      service_key: input.serviceKey,
      client_status_id: status.id,
      credit_cost: input.creditCost,
      created_by: input.userId,
    })
    .select('id')
    .single()
  if (error || !project) return { ok: false }

  const saved: { error: unknown }[] = []
  if (input.answers.length > 0) {
    saved.push(await admin.from('project_intake').insert({ project_id: project.id, answers: input.answers }))
  }
  if (input.note) {
    saved.push(
      await admin.from('project_notes').insert({ project_id: project.id, author_user_id: null, author_name: 'Intake form', body: input.note })
    )
  }
  if (saved.some((r) => r.error)) {
    // The team would have nothing to work from. Remove the project and let the caller report it.
    await admin.from('projects').delete().eq('id', project.id)
    return { ok: false }
  }
  sendTeamEmailsSoon()
  return { ok: true, id: project.id as string }
}

export async function deleteIntakeProject(projectId: string): Promise<void> {
  await createAdminClient().from('projects').delete().eq('id', projectId)
}

// Records the request so credits can be traced to the project later, and links the two.
export async function linkServiceRequest(input: {
  agencyId: string
  accountId: string
  projectId: string
  serviceKey: string
  baseCreditCost: number
}): Promise<void> {
  const admin = createAdminClient()
  const { data: request } = await admin
    .from('service_requests')
    .insert({
      agency_id: input.agencyId,
      account_id: input.accountId,
      service_key: input.serviceKey,
      base_credit_cost: input.baseCreditCost,
    })
    .select('id')
    .single()
  if (request) await admin.from('projects').update({ service_request_id: request.id }).eq('id', input.projectId)
}

// A file the agency sends with a form is shared with them and the team, and listed under Files on the
// project. Returns an error message for the caller to log, or null.
export async function attachIntakeFile(input: {
  agencyId: string
  projectId: string
  file: File
  uploaderName: string
  uploadedBy: string
}): Promise<string | null> {
  const check = validateUpload({ name: input.file.name, size: input.file.size, type: input.file.type })
  if (!check.ok) return check.error
  const admin = createAdminClient()
  const fileId = crypto.randomUUID()
  const path = buildStoragePath(input.agencyId, input.projectId, fileId, check.fileName)
  const { error: uploadError } = await admin.storage
    .from('project-files')
    .upload(path, await input.file.arrayBuffer(), { contentType: check.contentType })
  if (uploadError) return 'The attached file could not be stored.'
  const { error } = await admin.from('project_files').insert({
    id: fileId,
    project_id: input.projectId,
    visibility: 'client',
    file_name: safeFileName(check.fileName),
    size_bytes: input.file.size,
    content_type: check.contentType,
    storage_path: path,
    uploaded_by: input.uploadedBy,
    uploader_name: input.uploaderName,
    status: 'ready',
  })
  if (error) {
    await admin.storage.from('project-files').remove([path])
    return 'The attached file could not be saved.'
  }
  return null
}
