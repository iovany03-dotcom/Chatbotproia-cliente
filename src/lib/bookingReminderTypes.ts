export type BookingReminderParamField = 'contact_name' | 'event_type_name' | 'date' | 'time' | 'booking_link'

export type BookingReminder = {
  id: string

  kind?: 'flow' | 'template'
  flowId?: string
  template?: { name: string; language: string; paramFields?: BookingReminderParamField[] }
  amount: number
  unit: 'minutos antes' | 'horas antes' | 'días antes'
}

export const BOOKING_REMINDER_PARAM_FIELD_LABELS: Record<BookingReminderParamField, string> = {
  contact_name: 'Nombre del cliente',
  event_type_name: 'Servicio / tipo de evento',
  date: 'Fecha de la cita',
  time: 'Hora de la cita',
  booking_link: 'Enlace para cancelar/reagendar'
}

export function reminderOffsetMs(amount: number, unit: string): number {
  const n = Number(amount) || 0
  if (unit === 'minutos antes') return n * 60_000
  if (unit === 'días antes') return n * 24 * 60 * 60_000
  return n * 60 * 60_000
}
