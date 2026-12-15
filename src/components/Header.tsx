'use client'

import { ChevronDown, Moon, Sun, User, Plus, Bot, Search, Menu } from 'lucide-react'
import { useState, useEffect, useRef } from 'react'
import { useChatbotStore, USE_CASE_OPTIONS } from '@/lib/store'
import { getSimIdentity } from '@/lib/simIdentity'
import { useRouter, usePathname } from 'next/navigation'
import Simulator from '@/components/Simulator'
import AccountCenter from '@/components/AccountCenter'
import { DEMO_EMAIL, endDemoSession, isDemoMode, withDemoPrefix } from '@/lib/demoMode'
import { findAdminForUser, hasInboxPermission } from '@/lib/adminPermissions'

export default function Header() {
  const [isAccountOpen, setIsAccountOpen] = useState(false)

  const [planBadges, setPlanBadges] = useState<Record<string, string>>({})
  useEffect(() => {
    if (isDemoMode()) return
    fetch('/api/billing/badges').then(r => r.ok ? r.json() : null).then(d => { if (d?.badges) setPlanBadges(d.badges) }).catch(() => {})
  }, [])
  const [isProfileOpen, setIsProfileOpen] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')

  const [isCreateBotModalOpen, setIsCreateBotModalOpen] = useState(false)
  const [newBotNameInput, setNewBotNameInput] = useState('')
  const [newBotUseCase, setNewBotUseCase] = useState<string>(USE_CASE_OPTIONS[0])
  const isSidebarOpen = useChatbotStore(state => state.isSidebarOpen)
  const setSidebarOpen = useChatbotStore(state => state.setSidebarOpen)
  const {
    bots,
    activeBotId,
    setActiveBot,
    createBot,
    initMockData,
    ensureSimIdentity,
    showSimulator,
    setShowSimulator,
    messages,
    triggerBotResponse,
    currentUserEmail,
    setCurrentUserEmail,
    currentUserId,
    setCurrentUserId,
    getAccessibleBots
  } = useChatbotStore()

  const botsLoadedFromDb = useChatbotStore(state => state.botsLoadedFromDb)

  const isSignedIn = Boolean(currentUserEmail || currentUserId)
  const router = useRouter()
  const pathname = usePathname()
  const demoMode = pathname === '/demo' || pathname.startsWith('/demo/')

  const isInbox = pathname === '/inbox' || pathname === '/demo/inbox'
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const urlAccSyncDone = useRef(false)
  const accessibleBots = getAccessibleBots()

  useEffect(() => {
    if (isDemoMode()) {
      setCurrentUserEmail(DEMO_EMAIL)
      setCurrentUserId(null)
      return
    }
    let unsubscribe: (() => void) | undefined
    import('@/lib/supabase').then(({ supabase }) => {
      supabase.auth.getUser().then(({ data }) => {
        setCurrentUserEmail(data.user?.email || null)
        setCurrentUserId(data.user?.id || null)
      })
      const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
        setCurrentUserEmail(session?.user?.email || null)
        setCurrentUserId(session?.user?.id || null)
      })
      unsubscribe = () => sub.subscription.unsubscribe()
    })
    return () => unsubscribe?.()
  }, [setCurrentUserEmail, setCurrentUserId])

  useEffect(() => {
    if (!isSignedIn || !botsLoadedFromDb) return
    if (accessibleBots.length === 0) return
    if (!accessibleBots.some(b => b.id === activeBotId)) {
      setActiveBot(accessibleBots[0].id)
    }
  }, [isSignedIn, botsLoadedFromDb, activeBotId, accessibleBots, setActiveBot])

  useEffect(() => {
    initMockData()

    let savedTheme: 'light' | 'dark' | null = null
    try {
      savedTheme = localStorage.getItem('theme') as 'light' | 'dark' | null
    } catch {}
    if (savedTheme) {
      setTheme(savedTheme)
      if (savedTheme === 'dark') {
        document.documentElement.classList.add('dark')
      } else {
        document.documentElement.classList.remove('dark')
      }
    } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
      setTheme('dark')
      document.documentElement.classList.add('dark')
    }
  }, [])

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light'
    setTheme(nextTheme)
    try {
      localStorage.setItem('theme', nextTheme)
    } catch {}
    if (nextTheme === 'dark') {
      document.documentElement.classList.add('dark')
    } else {
      document.documentElement.classList.remove('dark')
    }
  }

  const activeBot = accessibleBots.find(b => b.id === activeBotId) || accessibleBots[0]
  const activeBotName = activeBot ? activeBot.name : 'Sin acceso'

  const currentAdmin = findAdminForUser(activeBot?.settings, { id: currentUserId, email: currentUserEmail })
  const canAccessSimulator = hasInboxPermission(currentAdmin, 'canAccessSimulator', currentUserEmail)

  useEffect(() => {
    if (urlAccSyncDone.current) return
    if (!bots.length) return
    if (!isSignedIn || !botsLoadedFromDb) return
    const accFromUrl = new URLSearchParams(window.location.search).get('acc')
    if (accFromUrl && accessibleBots.some(b => b.id === accFromUrl) && accFromUrl !== activeBotId) {
      setActiveBot(accFromUrl)
      return
    }
    urlAccSyncDone.current = true
  }, [bots, activeBotId, setActiveBot, isSignedIn, botsLoadedFromDb, accessibleBots])

  useEffect(() => {
    if (!urlAccSyncDone.current || !activeBotId) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('acc') === activeBotId) return
    params.set('acc', activeBotId)
    window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}${window.location.hash}`)
  }, [activeBotId, pathname])

  useEffect(() => {
    if (activeBotId) ensureSimIdentity(activeBotId)
  }, [activeBotId, ensureSimIdentity])

  useEffect(() => {
    if (showSimulator && !canAccessSimulator) setShowSimulator(false)
  }, [showSimulator, canAccessSimulator, setShowSimulator])

  const handleSelectBot = (id: string) => {
    setIsAccountOpen(false)
    const normalizedPath = window.location.pathname.replace(/^\/demo/, '') || '/'
    const onFlowEditor = normalizedPath.startsWith('/bots/') && normalizedPath !== '/bots'
    if (onFlowEditor) {

      router.push(withDemoPrefix(`/bots?acc=${id}`))
    } else {
      setActiveBot(id)
    }
  }

  const handleCreateAccount = () => {
    setIsAccountOpen(false)
    setNewBotNameInput('')
    setNewBotUseCase(USE_CASE_OPTIONS[0])
    setIsCreateBotModalOpen(true)
  }

  const handleConfirmCreateBot = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newBotNameInput.trim()) return
    const newId = createBot(newBotNameInput.trim(), newBotUseCase)
    setActiveBot(newId)
    setIsCreateBotModalOpen(false)

    router.push(withDemoPrefix('/bots'))
  }

  const filteredBots = accessibleBots.filter(b =>
    b.name.toLowerCase().includes(searchTerm.toLowerCase())
  )

  return (
    <header className="fixed top-0 left-0 right-0 h-14 bg-white border-b border-gray-100 flex items-center justify-between px-4 md:px-6 z-50 select-none font-sans">

      <div className="flex items-center gap-3">
        <button
          onClick={() => setSidebarOpen(!isSidebarOpen)}
          className={`p-1.5 hover:bg-gray-50 rounded-xl text-gray-500 hover:text-gray-900 transition-colors shrink-0 ${isInbox ? '' : 'md:hidden'}`}
          type="button"
          title="Menú de navegación"
        >
          <Menu size={18} />
        </button>

        <div className="relative">
          <button
            onClick={() => {
              setIsAccountOpen(!isAccountOpen)
              setIsProfileOpen(false)
            }}
            className="flex items-center gap-2 hover:opacity-85 transition-opacity"
        >

          <div className="relative w-6 h-6 rounded-lg bg-[#FFD400] flex items-center justify-center shadow-sm shrink-0">
            <Bot size={13} className="text-[#0c0c14]" strokeWidth={2.5} />
            <span className="absolute -bottom-1 -right-1 bg-yellow-400 text-black text-[5px] font-extrabold px-0.5 rounded-sm border border-white leading-none scale-90">
              {planBadges[activeBot?.id || ''] || 'Pro'}
            </span>
          </div>
          <span className="max-w-[105px] truncate text-sm font-semibold text-gray-800 sm:max-w-[180px]">{activeBotName}</span>
          <ChevronDown size={14} className="text-gray-400 mt-0.5" />
        </button>

        {isAccountOpen && (
          <div className="absolute left-0 mt-2.5 w-64 bg-white border border-gray-150 rounded-2xl shadow-2xl py-2 text-xs text-gray-700 z-50 animate-in fade-in slide-in-from-top-1 duration-150 flex flex-col max-h-[420px]">
            <div className="px-3.5 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
              Cambiar Cuenta
            </div>

            <div className="px-2 py-2 border-b border-gray-100 relative">
              <Search size={12} className="absolute left-4.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar"
                className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl pl-7 pr-3 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80"
              />
            </div>

            <div className="p-1 border-b border-gray-100">
              <button
                type="button"
                onClick={handleCreateAccount}
                className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs text-gray-650 hover:bg-gray-50 hover:text-gray-900 font-bold transition-all rounded-lg"
              >
                <Plus size={14} className="text-gray-400" />
                Crear Nuevo Bot
              </button>
            </div>

            <div className="flex-1 overflow-y-auto max-h-[260px] py-1.5 space-y-0.5">
              {filteredBots.map((bot) => {
                const isActive = bot.id === activeBot?.id
                return (
                  <button
                    key={bot.id}
                    onClick={() => handleSelectBot(bot.id)}
                    className={`w-full text-left px-3 py-2 transition-colors flex items-center gap-3 ${
                      isActive
                        ? 'bg-yellow-50/30 text-gray-900 font-bold border-l-2 border-[#FFD400]'
                        : 'hover:bg-gray-50 text-gray-600'
                    }`}
                  >

                    <div className="relative w-7 h-7 rounded-lg bg-gray-100 border border-gray-200 flex items-center justify-center shrink-0">
                      <Bot size={14} className="text-gray-500" />
                      <span className="absolute -bottom-1 -right-1 bg-yellow-400 text-black text-[5px] font-extrabold px-0.5 rounded-sm border border-white leading-none scale-90">
                        {planBadges[bot.id] || 'Pro'}
                      </span>
                    </div>
                    <span className="truncate flex-1 font-medium">{bot.name}</span>
                    {bot.settings?.useCase && (
                      <span className="shrink-0 text-[9px] font-bold text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded-md">
                        {bot.settings.useCase}
                      </span>
                    )}
                  </button>
                )
              })}
              {filteredBots.length === 0 && (
                <div className="text-center py-6 text-gray-400 italic">No se encontraron cuentas</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>

      <div className="flex items-center gap-2 sm:gap-4">

        <div id="copiloto-header-slot" className="flex items-center empty:hidden" />

        <div id="voice-header-slot" className="flex items-center empty:hidden" />

        {canAccessSimulator && (
          <button
            onClick={() => {
              const nextShow = !showSimulator
              setShowSimulator(nextShow)
              if (nextShow) {
                const { conversationId: activeConversationId } = getSimIdentity(activeBotId, currentUserId)
                const simMsgList = messages.filter(m => m.conversation_id === activeConversationId)
                if (simMsgList.length === 0) {
                  triggerBotResponse(activeConversationId, '')
                }
              }
            }}
            className={`flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold transition-all duration-155 border sm:w-auto sm:gap-1.5 sm:px-3 ${
              showSimulator
                ? 'bg-[#FFC915] text-black border-[#FFC915] shadow-sm font-bold'
                : 'bg-gray-50 border-gray-150 text-gray-700 hover:text-gray-900 hover:bg-gray-100 hover:border-gray-300'
            }`}
            title="Abrir simulador de chat"
          >
            <Bot size={13} />
            <span className="hidden sm:inline">Simulador Chat</span>
          </button>
        )}

        <button
          onClick={toggleTheme}
          className="p-1.5 text-gray-650 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-all"
          title={theme === 'light' ? 'Modo Oscuro' : 'Modo Claro'}
        >
          {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
        </button>

        {demoMode ? (
          <button
            type="button"
            onClick={() => {
              endDemoSession()
              window.location.assign('/auth?mode=register')
            }}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#151515] text-[11px] font-extrabold text-white transition-colors hover:bg-[#2a2a26] sm:w-auto sm:px-3"
            title="Crear una cuenta permanente"
          >
            <Plus size={15} className="sm:hidden" />
            <span className="hidden sm:inline">Crear cuenta</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setIsProfileOpen(true)
              setIsAccountOpen(false)
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-gray-200 bg-gray-100 text-gray-600 transition-colors hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
            title="Abrir mi cuenta"
            aria-label="Abrir mi cuenta"
            aria-expanded={isProfileOpen}
          >
            <User size={15} />
          </button>
        )}
      </div>

      <Simulator />
      {!demoMode && (
        <AccountCenter
          open={isProfileOpen}
          bots={accessibleBots}
          activeBotId={activeBotId}
          currentUserEmail={currentUserEmail}
          currentUserId={currentUserId}
          onClose={() => setIsProfileOpen(false)}
          onSelectBot={(botId) => {
            handleSelectBot(botId)
            setIsProfileOpen(false)
          }}
          onCreateBot={() => {
            setIsProfileOpen(false)
            handleCreateAccount()
          }}
        />
      )}

      {isCreateBotModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white border border-gray-200 rounded-3xl w-full max-w-md p-8 shadow-2xl relative">
            <h3 className="text-lg font-bold text-gray-800 mb-2">Crear Nuevo Bot</h3>
            <p className="text-gray-400 text-xs mb-6 leading-relaxed">
              Dale un nombre a tu nueva cuenta/bot y cuéntanos para qué lo vas a usar.
            </p>
            <form onSubmit={handleConfirmCreateBot} className="space-y-4">
              <div>
                <label className="text-[10px] font-bold text-gray-500 mb-1.5 block uppercase tracking-wider">Nombre del Bot</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newBotNameInput}
                  onChange={(e) => setNewBotNameInput(e.target.value)}
                  placeholder="Ej: Mi Negocio"
                  className="w-full bg-gray-100/50 border border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-gray-500 mb-1.5 block uppercase tracking-wider">¿Qué uso le vas a dar?</label>
                <select
                  value={newBotUseCase}
                  onChange={(e) => setNewBotUseCase(e.target.value)}
                  className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-800 focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                >
                  {USE_CASE_OPTIONS.map(option => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </div>
              <div className="flex gap-3 justify-end pt-2 select-none">
                <button
                  type="button"
                  onClick={() => setIsCreateBotModalOpen(false)}
                  className="bg-gray-50 border border-gray-150 hover:bg-gray-150 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white px-5 py-2.5 rounded-xl text-xs font-semibold shadow-lg shadow-indigo-500/20 transition-all"
                >
                  Crear Bot
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  )
}
