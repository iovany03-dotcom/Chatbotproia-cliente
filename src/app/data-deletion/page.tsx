'use client'

import Link from 'next/link'
import { Trash2, ArrowLeft } from 'lucide-react'

const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'contacto@tudominio.com'

export default function DataDeletionPage() {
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
            <Trash2 size={24} />
          </div>
          <h1 className="text-2xl font-extrabold text-gray-900">Eliminación de Datos</h1>
          <p className="text-xs text-gray-400 font-medium">Instrucciones para la Eliminación de Datos de Usuario (GDPR / Meta compliance)</p>
        </div>

        <div className="space-y-6 text-xs text-gray-650 leading-relaxed font-medium">
          <p>
            De acuerdo con las directrices de Meta para aplicaciones de terceros (Facebook Login / Messenger / WhatsApp), los usuarios tienen derecho a solicitar la eliminación de toda la información personal guardada por nuestra aplicación **ChatbotProIA**.
          </p>

          <p>
            Si has utilizado el inicio de sesión de Facebook (Facebook Login) o conectado tu página o cuenta con ChatbotProIA y deseas revocar el acceso y eliminar todos tus datos de nuestro sistema, por favor sigue los siguientes pasos:
          </p>

          <div className="space-y-3 bg-gray-50 border border-gray-150 p-5 rounded-2xl">
            <h2 className="text-xs font-bold text-gray-950 uppercase tracking-wide">
              Pasos para desvincular y borrar tus datos desde Facebook:
            </h2>
            <ol className="list-decimal pl-5 space-y-2">
              <li>Ingresa a tu cuenta de Facebook y ve a la sección de <strong>Configuración y Privacidad &gt; Configuración</strong>.</li>
              <li>En el menú lateral izquierdo, haz clic en <strong>Aplicaciones y sitios web</strong>.</li>
              <li>Busca la aplicación <strong>Chatbotproia 2027</strong> (o el nombre visible de tu bot).</li>
              <li>Haz clic en el botón <strong>Eliminar</strong> junto al nombre de la aplicación.</li>
              <li>Facebook te preguntará si deseas eliminar también todas las publicaciones y actividades asociadas. Confirma y haz clic en <strong>Eliminar</strong>.</li>
            </ol>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-gray-900">Solicitud Directa de Eliminación en Servidor</h2>
            <p>
              Si además deseas que eliminemos de forma permanente y manual todos tus registros del sistema (incluyendo credenciales guardadas, historial simulado de webhooks y flujos de bots creados):
            </p>
            <p>
              Envía un correo electrónico a nuestro equipo de soporte a <a href={`mailto:${CONTACT_EMAIL}`} className="text-indigo-650 font-bold hover:underline">{CONTACT_EMAIL}</a> con el asunto <strong>"Eliminación de Datos de Usuario - Meta App"</strong>, indicando:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>El correo electrónico con el que te registraste.</li>
              <li>El ID de tu bot/cuenta (visible en la sección de Super Administrador).</li>
              <li>El ID de tu cuenta de Facebook o página vinculada.</li>
            </ul>
            <p>
              Una vez recibido el correo, confirmaremos tu identidad y procederemos a borrar permanentemente toda tu información de la base de datos en un plazo máximo de <strong>48 horas hábiles</strong>. Te notificaremos al mismo correo una vez finalizado el proceso.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
