'use client'

import { useEffect } from 'react'

export default function Home() {
  useEffect(() => {
    window.location.href = '/dashboard'
  }, [])

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50">
      <div className="text-center">
        <h1 className="text-xl font-semibold text-gray-700">Redireccionando al panel...</h1>
        <p className="text-sm text-gray-500 mt-2">
          Si no eres redireccionado automáticamente, haz clic{' '}
          <a href="/dashboard" className="text-indigo-600 hover:underline font-bold">
            aquí
          </a>.
        </p>
      </div>
    </div>
  )
}

