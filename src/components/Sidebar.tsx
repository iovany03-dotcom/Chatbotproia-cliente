'use client'

import { usePathname, useRouter } from 'next/navigation'
import {
  BarChart3,
  Inbox,
  Users,
  GitBranch,
  Sparkles,
  Radio,
  Wrench,
  Settings,
  LogOut,
  ShieldCheck,
  Kanban,
  Bot,
  Images,
  LifeBuoy,
  CreditCard,
  Lock,
  Phone,
  Megaphone
} from 'lucide-react'
import Link from 'next/link'
import { useChatbotStore } from '@/lib/store'
import { isSuperAdminEmail } from '@/lib/authConfig'
import { endDemoSession, withDemoPrefix } from '@/lib/demoMode'
import { usePlanAccess } from '@/lib/usePlanAccess'
import type { PlanFeature } from '@/lib/plans'

const NAV_FEATURE: Record<string, PlanFeature> = { '/pipelines': 'crm', '/super-asistente': 'superAssistant' }

const NAV = [
  { href: '/dashboard', label: 'Analíticas', icon: BarChart3 },
  { href: '/inbox', label: 'Bandeja de Entrada', icon: Inbox, badge: true },
  { href: '/llamadas', label: 'Llamadas', icon: Phone },
  { href: '/super-asistente', label: 'Súper Asistente', icon: LifeBuoy },
  { href: '/pipelines', label: 'CRM', icon: Kanban },
  { href: '/bots', label: 'Flujos', icon: GitBranch },
  { href: '/contacts', label: 'Contactos', icon: Users },
  { href: '/ai-center', label: 'Centro de IA', icon: Sparkles },
  { href: '/bot-builder', label: 'Constructor de Bot', icon: Bot },
  { href: '/broadcasts', label: 'Retransmisiones', icon: Radio },
  { href: '/tools', label: 'Herramientas', icon: Wrench },
  { href: '/medios', label: 'Medios', icon: Images },
  { href: '/publicaciones', label: 'Publicaciones', icon: Megaphone },
  { href: '/planes', label: 'Planes', icon: CreditCard },
  { href: '/settings', label: 'Ajustes', icon: Settings },
  { href: '/super-admin', label: 'Super Administrador', icon: ShieldCheck },
]

export default function Sidebar({ unread = 0, desktopCollapsible = false }: { unread?: number; desktopCollapsible?: boolean }) {
  const pathname = usePathname()
  const router = useRouter()
  const isSidebarOpen = useChatbotStore(state => state.isSidebarOpen)
  const setSidebarOpen = useChatbotStore(state => state.setSidebarOpen)
  const currentUserEmail = useChatbotStore(state => state.currentUserEmail)
  const planAccess = usePlanAccess()
  const demoMode = pathname === '/demo' || pathname.startsWith('/demo/')
  const normalizedPathname = demoMode ? (pathname.slice('/demo'.length) || '/dashboard') : pathname
  const visibleNav = isSuperAdminEmail(currentUserEmail)
    ? NAV
    : NAV.filter(item => item.href !== '/super-admin')

  async function handleSignOut() {
    setSidebarOpen(false)
    if (demoMode) {
      endDemoSession()
      window.location.assign('/auth')
      return
    }
    try {
      const { supabase } = await import('@/lib/supabase')
      await supabase.auth.signOut({ scope: 'local' })
    } catch (e) {
      console.error('Error signing out:', e)
    }
    router.push('/auth')
  }

  return (
    <>

      {isSidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-black/40 z-30 md:hidden mt-14"
        />
      )}

      <aside className={`w-[220px] fixed top-14 left-0 bottom-0 bg-white border-r border-gray-100 flex flex-col z-40 select-none font-sans transition-transform duration-300 ${
        isSidebarOpen ? 'translate-x-0' : (desktopCollapsible ? '-translate-x-full' : '-translate-x-full md:translate-x-0')
      }`}>

        <nav className="flex-1 py-4 px-2.5 space-y-1 overflow-y-auto">
          {visibleNav.map((item, idx) => {
            const active = normalizedPathname === item.href ||
                           (item.href !== '/dashboard' && normalizedPathname.startsWith(item.href + '/'))

            const Icon = item.icon
            return (
              <Link
                key={`${item.href}-${idx}`}
                href={demoMode ? withDemoPrefix(item.href) : item.href}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-3 px-3 py-2 rounded-xl transition-all duration-150 relative group ${
                  active
                    ? 'text-[#E2B20F] font-bold bg-yellow-50/10'
                    : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                }`}
              >
                <Icon
                  size={16}
                  className={`flex-shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                    active ? 'text-[#FFD400]' : 'text-gray-400 group-hover:text-gray-500'
                  }`}
                />
                <span className="text-xs">{item.label}</span>
                {NAV_FEATURE[item.href] && planAccess.loaded && !planAccess.can(NAV_FEATURE[item.href]) && (
                  <Lock size={11} className="ml-auto text-gray-300" aria-label="No incluido en tu plan" />
                )}
                {item.badge && unread > 0 && (
                  <span className="bg-red-500 text-white text-[9px] font-bold rounded-full px-1.5 py-0.5 shadow-sm ml-auto">
                    {unread}
                  </span>
                )}
              </Link>
            )
          })}
        </nav>

        <div className="p-3 border-t border-gray-100">
          <button
            onClick={handleSignOut}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-gray-500 hover:bg-red-50 hover:text-red-500 text-xs font-semibold transition-all duration-150"
          >
            <LogOut size={14} className="flex-shrink-0" />
            <span>{demoMode ? 'Salir del demo' : 'Cerrar sesión'}</span>
          </button>
        </div>
      </aside>
    </>
  )
}
