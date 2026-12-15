export const PHONE_CONTEXT_VARIABLE = 'contexto_telefonico'
export const PHONE_CONTEXT_META_VARIABLE = '__contextoTelefonicoMeta'
export const PHONE_CONTEXT_MAX_CHARS = 4000

export function buildPhoneContextPromptBlock(text: string): string {
  const clean = String(text || '').trim()
  if (!clean) return ''
  return `CONTEXTO DE UNA LLAMADA TELEFÓNICA CON ESTE CLIENTE (lo dejó el asesor que habló con él por teléfono; es información CONFIRMADA y tiene prioridad sobre cualquier duda tuya):
${clean}

Basa tus respuestas en esto: NO le vuelvas a pedir los datos que ya dio por teléfono (fecha, lugar, número de personas, servicios, horarios…), retómalo desde ahí y solo confirma con naturalidad lo que de verdad falte. Los precios o acuerdos que aparezcan aquí son los acordados con el cliente: úsalos tal cual, sin cambiarlos. Si el cliente pregunta algo de la llamada que NO está en este contexto, no lo inventes — avisa al equipo con consultar_superasistente.`
}
