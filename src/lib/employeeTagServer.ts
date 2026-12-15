import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { EMPLOYEE_TAG } from '@/lib/employeeTag'

export async function tagAsEmployee(contactId: string | null | undefined, currentTags?: string[] | null): Promise<void> {
  if (!contactId) return
  try {
    if (Array.isArray(currentTags) && currentTags.includes(EMPLOYEE_TAG)) return
    const { data } = await supabaseAdmin.from('contacts').select('tags').eq('id', contactId).maybeSingle()
    const tags: string[] = Array.isArray(data?.tags) ? data!.tags : []
    if (tags.includes(EMPLOYEE_TAG)) return
    await supabaseAdmin.from('contacts').update({ tags: [...tags, EMPLOYEE_TAG] }).eq('id', contactId)
  } catch (err) {
    console.error('EMPLOYEE_TAG: no se pudo etiquetar', contactId, err)
  }
}
