'use client'

import Link from 'next/link'
import { Shield, ArrowLeft } from 'lucide-react'

const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'contacto@tudominio.com'

export default function PrivacyPage() {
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
            <Shield size={24} />
          </div>
          <h1 className="text-2xl font-extrabold text-gray-900">Política de Privacidad</h1>
          <p className="text-xs text-gray-400 font-medium">Última actualización: 24 de junio de 2026</p>
        </div>

        <div className="space-y-6 text-xs text-gray-650 leading-relaxed font-medium">
          <p>
            En <strong>ChatbotProIA</strong>, nos tomamos muy en serio la privacidad y seguridad de tu información. Esta Política de Privacidad describe cómo recopilamos, utilizamos y compartimos la información personal cuando utilizas nuestra aplicación y los servicios asociados (incluida la integración con APIs de Meta de Facebook y WhatsApp).
          </p>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-gray-900">1. Información que recopilamos</h2>
            <p>
              Recopilamos la información necesaria para el correcto funcionamiento de tus asistentes virtuales y automatizaciones:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li><strong>Datos de Cuenta:</strong> Tu nombre, dirección de correo electrónico e identificador de cuenta de administrador.</li>
              <li><strong>Credenciales de API (Meta/Google):</strong> App ID, App Secret, y tokens de acceso necesarios para conectar las páginas y automatizar respuestas (estos se guardan cifrados/encriptados en tu cuenta).</li>
              <li><strong>Historial de Conversaciones:</strong> El contenido de los mensajes de entrada y salida procesados por tus bots de automatización para habilitar la vista de Bandeja de Entrada.</li>
            </ul>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-gray-900">2. Uso de la Información</h2>
            <p>
              Utilizamos la información recopilada exclusivamente para los siguientes propósitos:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Proporcionar, operar y mantener el servicio de chat y automatizaciones.</li>
              <li>Conectar tu aplicación de Meta con tus páginas y números de WhatsApp autorizados.</li>
              <li>Procesar los mensajes recibidos por webhook y emitir las respuestas correctas de los chatbots según los flujos configurados.</li>
              <li>Sincronizar y mostrar la bandeja de entrada del administrador en tiempo real.</li>
            </ul>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-gray-900">3. Compartición de Datos y Terceros</h2>
            <p>
              No vendemos, alquilamos ni compartimos tus datos personales ni los de tus contactos a terceros. Sin embargo, para procesar la mensajería automatizada, enviamos y recibimos datos a través de las APIs oficiales de **Meta Platforms, Inc.** (Facebook/WhatsApp) y **Google APIs**, quienes operan bajo sus propios términos y políticas de privacidad.
            </p>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-gray-900">4. Retención y Eliminación de Datos</h2>
            <p>
              Retenemos tus datos únicamente mientras tu cuenta permanezca activa. Si deseas eliminar tu cuenta o revocar el acceso a tus credenciales de integración de Meta, puedes hacerlo en cualquier momento a través de la sección de configuración de Super Administrador, o visitando nuestra página de <Link href="/data-deletion" className="text-indigo-650 font-bold hover:underline">Instrucciones para la Eliminación de Datos</Link>.
            </p>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-gray-900">5. Contacto</h2>
            <p>
              Si tienes preguntas sobre nuestra política de privacidad, puedes contactarnos por correo electrónico a: <a href={`mailto:${CONTACT_EMAIL}`} className="text-indigo-650 font-bold hover:underline">{CONTACT_EMAIL}</a>.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
