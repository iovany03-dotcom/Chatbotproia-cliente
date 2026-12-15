'use client'

import { useEffect } from 'react'

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    console.error('PANEL_GLOBAL_ERROR:', error)
  }, [error])

  return (
    <html lang="es">
      <body style={{ margin: 0, background: '#f7f6f1', color: '#151515', fontFamily: 'Arial, sans-serif' }}>
        <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 20 }}>
          <section style={{ width: '100%', maxWidth: 420, boxSizing: 'border-box', borderRadius: 28, background: '#fff', padding: 32, textAlign: 'center', boxShadow: '0 24px 70px rgba(24,24,18,.10)' }}>
            <div style={{ width: 48, height: 48, margin: '0 auto', borderRadius: 16, display: 'grid', placeItems: 'center', background: '#fff5c2', color: '#9a7800', fontSize: 24 }}>!</div>
            <h1 style={{ margin: '20px 0 0', fontSize: 24 }}>No pudimos cargar el panel</h1>
            <p style={{ margin: '12px 0 0', color: '#6e6e67', fontSize: 14, lineHeight: 1.6 }}>Tu información está segura. Recarga la página para recuperar la sesión.</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{ width: '100%', height: 48, marginTop: 24, border: 0, borderRadius: 16, background: '#151515', color: '#fff', fontSize: 14, fontWeight: 800 }}
            >
              Volver a cargar
            </button>
          </section>
        </main>
      </body>
    </html>
  )
}
