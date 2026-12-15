'use client'

import Link from 'next/link'
import { FileText, ArrowLeft } from 'lucide-react'

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800 p-8 flex items-center justify-center">
      <div className="max-w-3xl w-full bg-white border border-gray-150 p-8 sm:p-12 rounded-3xl shadow-xl space-y-8 relative">

        <div className="absolute top-0 right-1/4 w-[300px] h-[150px] bg-indigo-50/20 rounded-full blur-[80px] pointer-events-none" />

        <Link
          href="/"
          className="inline-flex items-center gap-2 text-xs font-semibold text-gray-400 hover:text-indigo-650 transition-colors select-none"
        >
          <ArrowLeft size={14} />
          Volver al Inicio
        </Link>

        <div className="border-b border-gray-150 pb-6 space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shadow-inner">
            <FileText size={24} />
          </div>
          <h1 className="text-2xl font-extrabold text-gray-900">Condiciones del Servicio</h1>
          <p className="text-xs text-gray-400 font-medium">Última actualización: 24 de junio de 2026</p>
        </div>

        <div className="space-y-6 text-xs text-gray-650 leading-relaxed font-medium">
          <p>
            Bienvenido a <strong>ChatbotProIA</strong>. Al acceder o utilizar nuestro sitio web, constructor de flujos visuales, simuladores y servicios de automatización, aceptas estar sujeto a los siguientes términos y condiciones de servicio.
          </p>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-gray-900">1. Aceptación de los Términos</h2>
            <p>
              Al registrar una cuenta o utilizar cualquier parte de nuestro servicio, aceptas estas condiciones en su totalidad. Si no estás de acuerdo con alguna parte, no debes utilizar la plataforma.
            </p>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-gray-900">2. Uso de la Plataforma y Cuentas</h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>Eres responsable de mantener la seguridad y confidencialidad de tus credenciales de acceso y de las claves de API (Meta App ID, Secret, Tokens) que configures.</li>
              <li>No debes usar la plataforma para enviar mensajes masivos no solicitados (SPAM), contenido acosador, ilegal o que infrinja las políticas de uso comercial de WhatsApp y las políticas de plataforma de Facebook Messenger.</li>
              <li>Cualquier violación a las directrices de Meta puede resultar en la suspensión automática de tus aplicaciones oficiales en el portal de desarrolladores de Facebook.</li>
            </ul>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-gray-900">3. Integraciones de Terceros (Meta, WhatsApp, Google)</h2>
            <p>
              Nuestro servicio permite conectar tus bots con APIs de Meta y Google. Reconoces y aceptas que:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Estás sujeto a las Condiciones de la Plataestructura de Meta, las Políticas de desarrolladores de Facebook y los términos de Google Cloud.</li>
              <li>No somos responsables por cortes de servicio, cambios en los precios de mensajería (ej: tarifas por conversación de WhatsApp Cloud API) o suspensiones de cuenta decididas por Meta o Google.</li>
            </ul>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-gray-900">4. Limitación de Responsabilidad</h2>
            <p>
              El software se proporciona "tal cual", sin garantías de ningún tipo. En ningún caso seremos responsables por pérdidas de datos, suspensiones de líneas telefónicas por parte de WhatsApp por malas prácticas del usuario, o pérdidas financieras derivadas del uso o la imposibilidad de usar el constructor de bots.
            </p>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-gray-900">5. Modificación de los Términos</h2>
            <p>
              Nos reservamos el derecho de actualizar o modificar estas condiciones en cualquier momento. El uso continuado del servicio tras la publicación de cambios constituye la aceptación tácita de los nuevos términos.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
