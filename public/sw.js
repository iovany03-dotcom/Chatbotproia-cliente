self.addEventListener('push', (event) => {
  let payload = { title: 'ChatbotProIA', body: 'Tienes una notificación nueva.' }
  try {
    if (event.data) payload = { ...payload, ...event.data.json() }
  } catch (e) {
    if (event.data) payload.body = event.data.text()
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      data: { url: payload.url || '/inbox' }
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url || '/inbox'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {

      for (const client of clientList) {
        if (!('focus' in client)) continue
        try {
          await client.focus()
          if ('navigate' in client) {
            await client.navigate(url)
          } else {
            client.postMessage({ type: 'open-url', url })
          }
          return
        } catch (e) { /* se intenta con la siguiente ventana o se abre una nueva */ }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url)
    })
  )
})
