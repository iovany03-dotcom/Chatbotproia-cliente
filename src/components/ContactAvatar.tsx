'use client'

import { useState } from 'react'

type ContactLike = {
  first_name?: string
  last_name?: string
  variables?: Record<string, any> | null
} | null | undefined

export function contactDisplayName(contact: ContactLike): string {
  const full = [contact?.first_name, contact?.last_name].filter(Boolean).join(' ').trim()
  return full || 'Usuario'
}

export function contactInitials(contact: ContactLike): string {
  const source = (contact?.first_name || '').trim()
  if (!source) return 'US'
  return source.substring(0, 2).toUpperCase()
}

export function ContactAvatar({
  contact,
  className = '',
  fallbackClassName = ''
}: {
  contact: ContactLike
  className?: string
  fallbackClassName?: string
}) {
  const [failed, setFailed] = useState(false)
  const pic = contact?.variables?.profile_pic

  if (pic && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={pic}
        alt={contactDisplayName(contact)}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`h-full w-full rounded-full object-cover ${className}`}
      />
    )
  }

  return (
    <div className={`flex h-full w-full items-center justify-center rounded-full ${className} ${fallbackClassName}`}>
      {contactInitials(contact)}
    </div>
  )
}
