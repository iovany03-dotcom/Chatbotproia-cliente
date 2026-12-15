'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import {
  Search,
  Tag,
  Mail,
  Phone,
  Calendar,
  Info,
  X,
  Plus,
  Filter,
  ChevronDown,
  Check,
  Trash2,
  Menu,
  UserCheck,
  UserMinus,
  Download,
  MessageCircle,
  Loader2
} from 'lucide-react'
import { Contact, Conversation, Message } from '@/types'
import { isDemoMode } from '@/lib/demoMode'

type WhatsAppTemplate = {
  name: string
  status: string
  language: string
  components: any[]
}

export default function ContactsPage() {
  const router = useRouter()
  const { contacts, conversations, initMockData, activeBotId } = useChatbotStore()

  const [searchTerm, setSearchTerm] = useState('')
  const [selectedContacts, setSelectedContacts] = useState<string[]>([])

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [newFirstName, setNewFirstName] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [newOrigin, setNewOrigin] = useState('Mensaje de Entrada')

  const [selectedContact, setSelectedContact] = useState<Contact | null>(null)

  const [activeAdminFilter, setActiveAdminFilter] = useState('all')
  const [activeOriginFilter, setActiveOriginFilter] = useState('all')
  const [activeChannelFilter, setActiveChannelFilter] = useState('all')

  const [isFilterOpen, setIsFilterOpen] = useState(false)
  const [isActionsOpen, setIsActionsOpen] = useState(false)

  const [messageContact, setMessageContact] = useState<Contact | null>(null)
  const [waTemplates, setWaTemplates] = useState<WhatsAppTemplate[]>([])
  const [selectedTemplate, setSelectedTemplate] = useState<WhatsAppTemplate | null>(null)
  const [templateValues, setTemplateValues] = useState<Record<number, string>>({})
  const [loadingTemplates, setLoadingTemplates] = useState(false)
  const [sendingTemplate, setSendingTemplate] = useState(false)
  const [messageError, setMessageError] = useState('')

  useEffect(() => {
    initMockData()
  }, [])

  const myContacts = (contacts || []).filter(c => !c.bot_id || c.bot_id === activeBotId)

  const filteredContacts = myContacts.filter(c => {
    const fullName = `${c.first_name} ${c.last_name || ''}`.toLowerCase()
    const matchesSearch = fullName.includes(searchTerm.toLowerCase()) ||
                          (c.email || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (c.whatsapp_id || '').includes(searchTerm)

    const matchesAdmin = activeAdminFilter === 'all' ||
                         (activeAdminFilter === 'unassigned' && (!c.assigned_admin || c.assigned_admin === 'Sin asignar')) ||
                         (c.assigned_admin === activeAdminFilter)

    const matchesOrigin = activeOriginFilter === 'all' ||
                          c.origin === activeOriginFilter

    const matchesChannel = activeChannelFilter === 'all' ||
                           c.channel === activeChannelFilter

    return matchesSearch && matchesAdmin && matchesOrigin && matchesChannel
  })

  const findConversationForContact = (contactId: string) => (conversations || [])
    .filter(conversation =>
      conversation.contact_id === contactId &&
      (!conversation.bot_id || conversation.bot_id === activeBotId) &&
      conversation.channel_id !== 'ch-simulator'
    )
    .sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime())[0]

  const getTemplateBody = (template: WhatsAppTemplate | null): string => {
    if (!template) return ''
    return String(template.components?.find((component: any) => component.type === 'BODY')?.text || template.name)
  }

  const getTemplateVariableIndexes = (template: WhatsAppTemplate | null): number[] => {
    const matches: string[] = getTemplateBody(template).match(/\{\{(\d+)\}\}/g) || []
    const indexes = matches.map(match => Number(match.replace(/\D/g, '')))
    return Array.from(new Set<number>(indexes))
      .filter((index: number) => Number.isFinite(index) && index > 0)
      .sort((a: number, b: number) => a - b)
  }

  const closeMessageModal = () => {
    if (sendingTemplate) return
    setMessageContact(null)
    setSelectedTemplate(null)
    setTemplateValues({})
    setMessageError('')
  }

  const handleStartMessage = async (contact: Contact) => {
    setMessageError('')
    const existingConversation = findConversationForContact(contact.id)
    if (existingConversation) {
      router.push(`/inbox?conversation=${encodeURIComponent(existingConversation.id)}`)
      return
    }

    if (!activeBotId) return
    const digits = String(contact.whatsapp_id || '').replace(/\D/g, '')
    if (digits.length < 8 || digits.length > 15) {
      setMessageContact(contact)
      setMessageError('Este contacto no tiene un número de WhatsApp válido.')
      return
    }

    setMessageContact(contact)
    setSelectedTemplate(null)
    setTemplateValues({})
    setLoadingTemplates(true)
    try {
      const response = await fetch(`/api/whatsapp/templates?botId=${encodeURIComponent(activeBotId)}`)
      const data = await response.json()
      if (!response.ok) throw new Error(data?.error || 'No se pudieron cargar las plantillas de WhatsApp.')
      setWaTemplates((data.templates || []).filter((template: WhatsAppTemplate) => template.status === 'APPROVED'))
    } catch (error: any) {
      setWaTemplates([])
      setMessageError(error?.message || 'No se pudieron cargar las plantillas de WhatsApp.')
    } finally {
      setLoadingTemplates(false)
    }
  }

  const handleSendFirstTemplate = async () => {
    if (!messageContact || !selectedTemplate || !activeBotId || sendingTemplate) return

    const variableIndexes = getTemplateVariableIndexes(selectedTemplate)
    if (variableIndexes.some(index => !String(templateValues[index] || '').trim())) {
      setMessageError('Completa todas las variables de la plantilla antes de enviarla.')
      return
    }

    setSendingTemplate(true)
    setMessageError('')
    try {
      const conversationResponse = await fetch('/api/inbox/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBotId,
          name: `${messageContact.first_name} ${messageContact.last_name || ''}`.trim(),
          phone: messageContact.whatsapp_id,
          email: messageContact.email || ''
        })
      })
      const conversationData = await conversationResponse.json()
      if (!conversationResponse.ok || !conversationData?.conversation) {
        throw new Error(conversationData?.error || 'No se pudo abrir la conversación de WhatsApp.')
      }

      const body = getTemplateBody(selectedTemplate)
      const renderedText = variableIndexes.reduce(
        (text, index) => text.replace(new RegExp(`\\{\\{${index}\\}\\}`, 'g'), String(templateValues[index] || '').trim()),
        body
      )
      const parameters = variableIndexes.map(index => String(templateValues[index] || '').trim())

      const sendResponse = await fetch('/api/inbox/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Inbox-Delivery-Version': '2'
        },
        body: JSON.stringify({
          conversationId: conversationData.conversation.id,
          content: renderedText,
          persistMessage: true,
          template: {
            name: selectedTemplate.name,
            language: selectedTemplate.language,
            parameters
          }
        })
      })
      const sendData = await sendResponse.json()
      if (!sendResponse.ok) throw new Error(sendData?.error || 'No se pudo enviar la plantilla por WhatsApp.')

      const savedContact: Contact = {
        ...messageContact,
        id: conversationData.contact?.id || messageContact.id,
        bot_id: activeBotId,
        channel: 'whatsapp'
      }
      const savedConversation: Conversation = {
        id: conversationData.conversation.id,
        contact_id: savedContact.id,
        channel_id: 'ch-wa',
        bot_id: activeBotId,
        status: conversationData.conversation.status || 'open',
        last_message_preview: renderedText,
        last_message_at: new Date().toISOString()
      }

      useChatbotStore.setState(state => ({
        contacts: (state.contacts || []).map(contact =>
          contact.id === messageContact.id ? savedContact : contact
        ),
        conversations: [
          ...(state.conversations || []).filter(conversation => conversation.id !== savedConversation.id),
          savedConversation
        ],
        messages: sendData.persistedMessage
          ? [
              ...(state.messages || []).filter(message => message.id !== sendData.persistedMessage.id),
              sendData.persistedMessage as Message
            ]
          : state.messages
      }))

      setMessageContact(null)
      setSelectedTemplate(null)
      setTemplateValues({})
      router.push(`/inbox?conversation=${encodeURIComponent(savedConversation.id)}`)
    } catch (error: any) {
      setMessageError(error?.message || 'No se pudo enviar la plantilla de WhatsApp.')
    } finally {
      setSendingTemplate(false)
    }
  }

  const handleToggleSelectAll = () => {
    if (selectedContacts.length === filteredContacts.length) {
      setSelectedContacts([])
    } else {
      setSelectedContacts(filteredContacts.map(c => c.id))
    }
  }

  const handleToggleSelectOne = (id: string) => {
    if (selectedContacts.includes(id)) {
      setSelectedContacts(selectedContacts.filter(x => x !== id))
    } else {
      setSelectedContacts([...selectedContacts, id])
    }
  }

  const handleCreateContact = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newFirstName.trim() || !newPhone.trim()) return

    let generatedWhatsappId = newPhone.replace(/\D/g, '')
    if (generatedWhatsappId.startsWith('521') && generatedWhatsappId.length === 13) {
      generatedWhatsappId = `52${generatedWhatsappId.slice(3)}`
    }
    if (generatedWhatsappId.length === 10) generatedWhatsappId = `52${generatedWhatsappId}`
    if (generatedWhatsappId.length < 8 || generatedWhatsappId.length > 15) return
    const formattedContactDate = (() => {
      const now = new Date();
      const day = String(now.getDate()).padStart(2, '0');
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const year = now.getFullYear();
      const hours = String(now.getHours()).padStart(2, '0');
      const minutes = String(now.getMinutes()).padStart(2, '0');
      return `${day}/${month}/${year} ${hours}:${minutes}`;
    })()

    const tempId = 'temp-' + Math.random().toString(36).substring(2, 7)
    const newContact: Contact = {
      id: tempId,
      first_name: newFirstName.trim(),
      last_name: '',
      email: newEmail.trim(),
      whatsapp_id: generatedWhatsappId,
      tags: ['Todo'],
      variables: {
        'contact_date': formattedContactDate
      },
      origin: newOrigin,
      assigned_admin: 'Sin asignar',
      last_seen: 'hace 1 minuto',
      created_at: 'Recién añadido',
      channel: 'whatsapp',
      bot_id: activeBotId
    }

    useChatbotStore.setState((state) => ({
      contacts: [...(state.contacts || []), newContact]
    }))

    const nameToSave = newFirstName.trim()
    const emailToSave = newEmail.trim()
    const originToSave = newOrigin

    setNewFirstName('')
    setNewEmail('')
    setNewPhone('')
    setIsCreateModalOpen(false)

    if (isDemoMode()) return

    try {
      const { supabase } = await import('@/lib/supabase')
      const { data, error } = await supabase
        .from('contacts')
        .insert({
          first_name: nameToSave,
          last_name: '',
          email: emailToSave,
          whatsapp_id: generatedWhatsappId,
          tags: ['Todo'],
          variables: {
            'contact_date': formattedContactDate,
            'contact_origin': originToSave
          },
          bot_id: activeBotId
        })
        .select()

      if (error) {
        console.error('Error creating contact in Supabase:', error)

        useChatbotStore.setState((state) => ({
          contacts: (state.contacts || []).filter(c => c.id !== tempId)
        }))
      } else if (data && data.length > 0) {
        const savedContact = data[0]

        useChatbotStore.setState((state) => ({
          contacts: (state.contacts || []).map(c =>
            c.id === tempId ? {
              ...c,
              id: savedContact.id,
              created_at: new Date(savedContact.created_at).toLocaleDateString()
            } : c
          )
        }))
      }
    } catch (err) {
      console.error('Exception in handleCreateContact:', err)

      useChatbotStore.setState((state) => ({
        contacts: (state.contacts || []).filter(c => c.id !== tempId)
      }))
    }
  }

  const handleUpdateAdmin = (contactId: string, adminName: string) => {
    useChatbotStore.setState((state) => ({
      contacts: (state.contacts || []).map(c =>
        c.id === contactId ? { ...c, assigned_admin: adminName } : c
      )
    }))
  }

  const handleDeleteContact = async (contactId: string) => {

    const storeState = useChatbotStore.getState()
    const convsToDelete = (storeState.conversations || []).filter(c => c.contact_id === contactId)
    const convIdsToDelete = convsToDelete.map(c => c.id)

    useChatbotStore.setState((state) => ({
      contacts: (state.contacts || []).filter(c => c.id !== contactId),
      conversations: (state.conversations || []).filter(c => c.contact_id !== contactId),
      messages: (state.messages || []).filter(m => !convIdsToDelete.includes(m.conversation_id))
    }))
    setSelectedContact(null)

    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(contactId)
    if (isUUID) {
      try {
        const { supabase } = await import('@/lib/supabase')
        const { error } = await supabase
          .from('contacts')
          .delete()
          .eq('id', contactId)
        if (error) {
          console.error('Error deleting contact from Supabase:', error)
        }
      } catch (e) {
        console.error('Exception in handleDeleteContact:', e)
      }
    }
  }

  const handleMassDelete = async () => {
    if (selectedContacts.length === 0) return
    if (confirm(`¿Estás seguro de que deseas eliminar ${selectedContacts.length} contactos seleccionados?`)) {
      const contactsToDelete = [...selectedContacts]

      const storeState = useChatbotStore.getState()
      const convsToDelete = (storeState.conversations || []).filter(c => contactsToDelete.includes(c.contact_id))
      const convIdsToDelete = convsToDelete.map(c => c.id)

      useChatbotStore.setState((state) => ({
        contacts: (state.contacts || []).filter(c => !contactsToDelete.includes(c.id)),
        conversations: (state.conversations || []).filter(c => !contactsToDelete.includes(c.contact_id)),
        messages: (state.messages || []).filter(m => !convIdsToDelete.includes(m.conversation_id))
      }))
      setSelectedContacts([])
      setIsActionsOpen(false)

      const uuidContacts = contactsToDelete.filter(id =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
      )

      if (uuidContacts.length > 0) {
        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase
            .from('contacts')
            .delete()
            .in('id', uuidContacts)
          if (error) {
            console.error('Error deleting contacts from Supabase:', error)
          }
        } catch (e) {
          console.error('Exception in handleMassDelete:', e)
        }
      }
    }
  }

  const handleMassAssign = (adminName: string) => {
    if (selectedContacts.length === 0) return
    useChatbotStore.setState((state) => ({
      contacts: (state.contacts || []).map(c =>
        selectedContacts.includes(c.id) ? { ...c, assigned_admin: adminName } : c
      )
    }))
    setIsActionsOpen(false)
  }

  const handleExportCSV = () => {
    const headers = ['ID', 'Nombre', 'Email', 'Telefono', 'Origen', 'Asignada a', 'Ultima Vez Visto', 'Fecha']
    const rows = filteredContacts.map(c => [
      c.id,
      `${c.first_name} ${c.last_name || ''}`.trim(),
      c.email || '',
      c.whatsapp_id || '',
      c.origin || '',
      c.assigned_admin || '',
      c.last_seen || '',
      c.created_at || ''
    ])

    const csvContent = "data:text/csv;charset=utf-8,"
      + [headers.join(','), ...rows.map(e => e.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))].join('\n')

    const encodedUri = encodeURI(csvContent)
    const link = document.createElement("a")
    link.setAttribute("href", encodedUri)
    link.setAttribute("download", `contactos_exportados_${new Date().toISOString().slice(0,10)}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setIsActionsOpen(false)
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">

      <Header />

      <Sidebar />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10 select-none">

        <div className="bg-white rounded-[24px] border border-gray-100 shadow-xl p-8 text-gray-800 space-y-6 relative z-10">

          <div className="flex justify-between items-center">
            <h1 className="text-2xl font-extrabold text-gray-900 tracking-tight">Contactos</h1>
            <button
              onClick={() => setIsCreateModalOpen(true)}
              className="bg-[#FFD400] hover:bg-[#E2B20F] text-white px-5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-1.5"
            >
              Añadir Nuevo
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-4 items-stretch sm:items-center justify-between">

            <div className="relative w-full max-w-sm">
              <input
                type="text"
                placeholder="Buscar"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl pl-4 pr-10 py-2.5 text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:border-gray-300"
              />
              <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
            </div>

            <div className="flex gap-3 items-center relative select-none">

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setIsFilterOpen(!isFilterOpen)
                    setIsActionsOpen(false)
                  }}
                  className={`flex items-center justify-center gap-1.5 bg-white border ${isFilterOpen ? 'border-[#FFD400] text-gray-900 bg-yellow-50/20' : 'border-gray-200 text-gray-700'} hover:bg-gray-50 rounded-xl px-4 py-2.5 text-xs font-semibold transition-all shadow-sm`}
                >
                  <Filter size={13} className={isFilterOpen ? 'text-[#FFD400]' : 'text-gray-400'} />
                  Filtro
                </button>

                {isFilterOpen && (
                  <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl border border-gray-100 shadow-2xl p-4 z-50 space-y-4 animate-in fade-in slide-in-from-top-2 duration-150">
                    <div className="flex justify-between items-center pb-2 border-b border-gray-100">
                      <span className="font-extrabold text-xs text-gray-900">Filtros Avanzados</span>
                      <button onClick={() => setIsFilterOpen(false)} className="text-gray-400 hover:text-gray-600">
                        <X size={14} />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Asignado A</label>
                      <select
                        value={activeAdminFilter}
                        onChange={(e) => setActiveAdminFilter(e.target.value)}
                        className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-700 focus:outline-none"
                      >
                        <option value="all">Todos los agentes</option>
                        <option value="unassigned">Sin asignar</option>
                        <option value="Admin Principal">Admin Principal</option>
                        <option value="Soporte Ventas">Soporte Ventas</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Origen</label>
                      <select
                        value={activeOriginFilter}
                        onChange={(e) => setActiveOriginFilter(e.target.value)}
                        className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-700 focus:outline-none"
                      >
                        <option value="all">Todos los orígenes</option>
                        <option value="Mensaje de Entrada">Mensaje de Entrada</option>
                        <option value="Lead Ad Form">Formulario Lead Ad</option>
                        <option value="Instagram Comentario">Comentario de Instagram</option>
                        <option value="Webchat Widget">Widget de Webchat</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Canal</label>
                      <select
                        value={activeChannelFilter}
                        onChange={(e) => setActiveChannelFilter(e.target.value)}
                        className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-700 focus:outline-none"
                      >
                        <option value="all">Todos los canales</option>
                        <option value="whatsapp">WhatsApp</option>
                        <option value="instagram">Instagram</option>
                        <option value="facebook">Facebook Messenger</option>
                        <option value="webchat">Webchat</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setIsActionsOpen(!isActionsOpen)
                    setIsFilterOpen(false)
                  }}
                  className={`flex items-center justify-center gap-1.5 bg-white border ${isActionsOpen ? 'border-[#FFD400] text-gray-900 bg-yellow-50/20' : 'border-gray-200 text-gray-700'} hover:bg-gray-50 rounded-xl px-4 py-2.5 text-xs font-semibold transition-all shadow-sm`}
                >
                  <Menu size={13} className={isActionsOpen ? 'text-[#FFD400]' : 'text-gray-400'} />
                  Acciones
                </button>

                {isActionsOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl border border-gray-100 shadow-2xl py-2 z-50 animate-in fade-in slide-in-from-top-2 duration-150 text-xs">
                    <div className="px-4 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-wider border-b border-gray-50 mb-1">
                      Acciones Masivas ({selectedContacts.length})
                    </div>

                    <button
                      onClick={handleMassDelete}
                      disabled={selectedContacts.length === 0}
                      className="w-full text-left px-4 py-2 hover:bg-red-50 text-red-600 font-semibold transition-colors flex items-center gap-2 disabled:opacity-50 disabled:hover:bg-transparent"
                    >
                      <Trash2 size={13} />
                      Eliminar seleccionados
                    </button>

                    <button
                      onClick={() => handleMassAssign('Admin Principal')}
                      disabled={selectedContacts.length === 0}
                      className="w-full text-left px-4 py-2 hover:bg-gray-50 text-gray-700 font-medium transition-colors flex items-center gap-2 disabled:opacity-50 disabled:hover:bg-transparent"
                    >
                      <UserCheck size={13} className="text-gray-400" />
                      Asignar a Admin Principal
                    </button>

                    <button
                      onClick={() => handleMassAssign('Soporte Ventas')}
                      disabled={selectedContacts.length === 0}
                      className="w-full text-left px-4 py-2 hover:bg-gray-50 text-gray-700 font-medium transition-colors flex items-center gap-2 disabled:opacity-50 disabled:hover:bg-transparent"
                    >
                      <UserCheck size={13} className="text-gray-400" />
                      Asignar a Soporte Ventas
                    </button>

                    <button
                      onClick={() => handleMassAssign('Sin asignar')}
                      disabled={selectedContacts.length === 0}
                      className="w-full text-left px-4 py-2 hover:bg-gray-50 text-gray-700 font-medium transition-colors flex items-center gap-2 border-b border-gray-50 pb-2 disabled:opacity-50 disabled:hover:bg-transparent"
                    >
                      <UserMinus size={13} className="text-gray-400" />
                      Quitar asignación
                    </button>

                    <button
                      onClick={handleExportCSV}
                      disabled={filteredContacts.length === 0}
                      className="w-full text-left px-4 py-2 hover:bg-gray-50 text-indigo-600 font-semibold transition-colors flex items-center gap-2 pt-2 disabled:opacity-50 disabled:hover:bg-transparent"
                    >
                      <Download size={13} />
                      Exportar a CSV ({filteredContacts.length})
                    </button>
                  </div>
                )}
              </div>

            </div>
          </div>

          <div className="text-[11px] text-gray-400 font-medium px-1 select-none">
            {selectedContacts.length} seleccionados de {myContacts.length}
          </div>

          <div className="border border-gray-100 rounded-2xl overflow-hidden bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-gray-100 text-gray-900 font-bold text-xs select-none">
                    <th className="py-4 px-4 w-12 text-center bg-white">
                      <input
                        type="checkbox"
                        checked={filteredContacts.length > 0 && selectedContacts.length === filteredContacts.length}
                        onChange={handleToggleSelectAll}
                        className="rounded border-gray-300 text-[#FFD400] focus:ring-0 focus:ring-offset-0 cursor-pointer w-4 h-4"
                      />
                    </th>
                    <th className="py-4 px-2 w-14 bg-white"></th>
                    <th className="py-4 px-6 bg-white font-bold text-gray-900">Nombre</th>
                    <th className="py-4 px-6 bg-white font-bold text-gray-900 text-center">Origen</th>
                    <th className="py-4 px-6 bg-white font-bold text-gray-900">Asignada a</th>
                    <th className="py-4 px-6 bg-white font-bold text-gray-900 text-center">
                      <div className="leading-tight">
                        Última Vez<br />Visto
                      </div>
                    </th>
                    <th className="py-4 px-6 bg-white font-bold text-gray-900 text-center">Fecha</th>
                    <th className="py-4 px-6 bg-white font-bold text-gray-900 text-center">Mensaje</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredContacts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-gray-400 italic">
                        No se encontraron contactos en esta sección.
                      </td>
                    </tr>
                  ) : (
                    filteredContacts.map((c) => {
                      const isSelected = selectedContacts.includes(c.id)
                      return (
                        <tr key={c.id} className={`hover:bg-gray-50/50 transition-colors ${isSelected ? 'bg-yellow-50/30' : ''}`}>

                          <td className="py-4 px-4 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelectOne(c.id)}
                              className="rounded border-gray-300 text-[#FFD400] focus:ring-0 focus:ring-offset-0 cursor-pointer w-4 h-4"
                            />
                          </td>

                          <td className="py-4 px-2 text-center shrink-0">
                            <div className="relative w-9 h-9 mx-auto select-none">

                              <div className="w-9 h-9 rounded-full bg-gray-200 border border-gray-100 flex items-center justify-center text-gray-400 overflow-hidden">
                                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                                  <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                                </svg>
                              </div>

                              <div className="absolute -bottom-1 -right-1 w-4.5 h-4.5 rounded-full bg-[#25D366] border border-white flex items-center justify-center shadow">
                                <svg className="w-2.5 h-2.5 text-white" fill="currentColor" viewBox="0 0 24 24">
                                  <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.06 5.348 5.397.01 12.008.01c3.202.001 6.212 1.246 8.477 3.514 2.266 2.268 3.507 5.28 3.505 8.484-.004 6.657-5.34 11.997-11.953 11.997-2.005-.001-3.973-.502-5.724-1.457L0 24zm6.59-4.846c1.6.95 3.188 1.449 4.625 1.451 5.403.002 9.794-4.382 9.797-9.782.002-2.617-1.012-5.08-2.859-6.93C16.32 2.043 13.86 1.026 11.243 1.026c-5.402 0-9.792 4.385-9.796 9.787-.002 1.725.485 3.407 1.412 4.907L1.87 21.085l5.578-1.46c.19.011.089.006.199-.008z" />
                                </svg>
                              </div>
                            </div>
                          </td>

                          <td
                            onClick={() => setSelectedContact(c)}
                            className="py-4 px-6 font-bold text-gray-800 cursor-pointer hover:text-indigo-600 transition-colors text-[13px]"
                          >
                            {c.first_name} {c.last_name || ''}
                          </td>

                          <td className="py-4 px-6 text-center text-gray-500 font-medium text-[11px] leading-tight max-w-[120px]">
                            {c.origin === 'Mensaje de Entrada' ? (
                              <span>Mensaje de<br/>Entrada</span>
                            ) : (
                              c.origin || 'Mensaje de Entrada'
                            )}
                          </td>

                          <td className="py-4 px-6">
                            <div className="relative inline-block w-full max-w-[140px]">
                              <select
                                value={c.assigned_admin || 'Sin asignar'}
                                onChange={(e) => handleUpdateAdmin(c.id, e.target.value)}
                                className="w-full appearance-none bg-white border border-gray-200 text-[12px] font-medium text-gray-500 rounded-lg pl-3 pr-8 py-1.5 focus:outline-none focus:border-gray-300 cursor-pointer shadow-sm"
                              >
                                <option value="Sin asignar">Sin asignar</option>
                                <option value="Admin Principal">Admin Principal</option>
                                <option value="Soporte Ventas">Soporte Ventas</option>
                                <option value="Soporte Técnico">Soporte Técnico</option>
                              </select>
                              <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none w-3.5 h-3.5" />
                            </div>
                          </td>

                          <td className="py-4 px-6 text-center text-gray-500 font-medium text-xs">
                            {c.last_seen || 'hace 10 minutos'}
                          </td>

                          <td className="py-4 px-6 text-center text-gray-500 font-medium text-xs">
                            {c.created_at || 'hace 2 horas'}
                          </td>

                          <td className="py-4 px-6 text-center">
                            <button
                              type="button"
                              onClick={() => handleStartMessage(c)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#e6c900] bg-[#fff9d7] px-3 py-2 text-[11px] font-bold text-[#665600] transition-colors hover:bg-[#FFD400] hover:text-black"
                              title="Enviar mensaje por WhatsApp"
                            >
                              <MessageCircle size={13} />
                              Mensaje
                            </button>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {messageContact && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4 text-gray-800 backdrop-blur-sm">
            <div className="relative flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xl">
              <div className="border-b border-gray-100 px-6 py-5 pr-14">
                <button
                  type="button"
                  onClick={closeMessageModal}
                  disabled={sendingTemplate}
                  className="absolute right-5 top-5 text-gray-400 transition-colors hover:text-gray-700 disabled:opacity-40"
                >
                  <X size={18} />
                </button>
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#fff6bd] text-[#776400]">
                    <MessageCircle size={19} />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-gray-900">Iniciar conversación</h3>
                    <p className="mt-0.5 text-[11px] text-gray-500">
                      {messageContact.first_name} {messageContact.last_name || ''} · {messageContact.whatsapp_id}
                    </p>
                  </div>
                </div>
              </div>

              <div className="overflow-y-auto px-6 py-5">
                <div className="mb-4 rounded-xl border border-[#ead978] bg-[#fff9d9] px-4 py-3 text-[11px] leading-relaxed text-[#6c5a00]">
                  Este contacto todavía no tiene una conversación. WhatsApp exige enviar una plantilla aprobada para iniciar el chat.
                </div>

                {messageError && (
                  <p className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[11px] font-semibold leading-relaxed text-red-600">
                    {messageError}
                  </p>
                )}

                {loadingTemplates ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-xs font-semibold text-gray-400">
                    <Loader2 size={16} className="animate-spin" /> Cargando plantillas aprobadas…
                  </div>
                ) : waTemplates.length === 0 && !messageError ? (
                  <div className="rounded-xl border border-dashed border-gray-200 px-4 py-8 text-center text-xs text-gray-400">
                    No hay plantillas aprobadas disponibles en esta cuenta de WhatsApp.
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Selecciona una plantilla</p>
                    <div className="grid gap-2">
                      {waTemplates.map(template => {
                        const isSelected = selectedTemplate?.name === template.name && selectedTemplate?.language === template.language
                        return (
                          <button
                            key={`${template.name}-${template.language}`}
                            type="button"
                            onClick={() => {
                              setSelectedTemplate(template)
                              setTemplateValues({})
                              setMessageError('')
                            }}
                            className={`rounded-xl border px-4 py-3 text-left transition-colors ${isSelected ? 'border-[#d5b800] bg-[#fff9d7]' : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'}`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-xs font-bold text-gray-800">{template.name}</span>
                              <span className="rounded-md bg-white px-2 py-1 text-[9px] font-semibold uppercase text-gray-400">{template.language}</span>
                            </div>
                            <p className="mt-1.5 line-clamp-2 text-[10px] leading-relaxed text-gray-500">{getTemplateBody(template)}</p>
                          </button>
                        )
                      })}
                    </div>

                    {selectedTemplate && (
                      <div className="mt-4 space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Vista previa</p>
                          <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-gray-700">{getTemplateBody(selectedTemplate)}</p>
                        </div>
                        {getTemplateVariableIndexes(selectedTemplate).map(index => (
                          <div key={index}>
                            <label className="mb-1.5 block text-[10px] font-bold text-gray-500">Valor para {`{{${index}}}`}</label>
                            <input
                              type="text"
                              value={templateValues[index] || ''}
                              onChange={event => {
                                setTemplateValues(values => ({ ...values, [index]: event.target.value }))
                                setMessageError('')
                              }}
                              placeholder={`Escribe el valor de {{${index}}}`}
                              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-xs text-gray-700 outline-none focus:border-[#d2b400] focus:ring-2 focus:ring-[#FFD400]/20"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-gray-100 bg-white px-6 py-4">
                <button
                  type="button"
                  onClick={closeMessageModal}
                  disabled={sendingTemplate}
                  className="rounded-lg border border-gray-300 px-5 py-2.5 text-xs font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSendFirstTemplate}
                  disabled={!selectedTemplate || sendingTemplate || loadingTemplates}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FFD400] px-5 py-2.5 text-xs font-bold text-black shadow-sm transition-colors hover:bg-[#e8c100] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {sendingTemplate ? <Loader2 size={14} className="animate-spin" /> : <MessageCircle size={14} />}
                  {sendingTemplate ? 'Enviando…' : 'Enviar plantilla'}
                </button>
              </div>
            </div>
          </div>
        )}

        {isCreateModalOpen && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 text-gray-800">
            <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl relative border border-gray-100 font-sans animate-in fade-in zoom-in-95 duration-150">
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="absolute top-5 right-5 text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X size={18} />
              </button>

              <h3 className="text-base font-extrabold text-gray-900 mb-4">Añadir Nuevo Contacto</h3>

              <form onSubmit={handleCreateContact} className="space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700 block">Nombre Completo</label>
                  <input
                    type="text"
                    required
                    value={newFirstName}
                    onChange={(e) => setNewFirstName(e.target.value)}
                    placeholder="Ej. Juan Pérez"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-yellow-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700 block">Correo Electrónico</label>
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="Ej. juan@correo.com"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-yellow-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700 block">Teléfono (WhatsApp)</label>
                  <input
                    type="text"
                    required
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="Ej. +52 1 55 1234 5678"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-yellow-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700 block">Origen</label>
                  <select
                    value={newOrigin}
                    onChange={(e) => setNewOrigin(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 focus:outline-none cursor-pointer bg-white"
                  >
                    <option value="Mensaje de Entrada">Mensaje de Entrada</option>
                    <option value="Lead Ad Form">Formulario Lead Ad</option>
                    <option value="Instagram Comentario">Comentario de Instagram</option>
                    <option value="Webchat Widget">Widget de Webchat</option>
                  </select>
                </div>

                <div className="flex justify-between items-center pt-4 border-t border-gray-100 bg-white select-none">
                  <button
                    type="button"
                    onClick={() => setIsCreateModalOpen(false)}
                    className="px-5 py-2.5 border border-gray-300 rounded-lg text-xs font-semibold text-gray-500 bg-white hover:bg-gray-50 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-[#FFD400] hover:bg-[#E2B20F] text-white font-bold text-xs rounded-lg shadow transition-colors"
                  >
                    Guardar
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {selectedContact && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 text-gray-800">
            <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl relative border border-gray-100 font-sans animate-in fade-in zoom-in-95 duration-150">
              <button
                onClick={() => setSelectedContact(null)}
                className="absolute top-5 right-5 text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X size={18} />
              </button>

              <h3 className="text-base font-extrabold text-gray-900 mb-4">Detalles del Contacto</h3>

              <div className="space-y-4 text-xs">

                <div className="space-y-2.5 bg-gray-50 border border-gray-200 p-4 rounded-xl">
                  <div className="flex justify-between py-1 border-b border-gray-200">
                    <span className="font-semibold text-gray-600">Nombre:</span>
                    <span className="font-bold text-gray-800">{selectedContact.first_name} {selectedContact.last_name || ''}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-gray-200">
                    <span className="font-semibold text-gray-600">Teléfono (WhatsApp):</span>
                    <span className="font-mono text-gray-700">{selectedContact.whatsapp_id || 'N/A'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-gray-200">
                    <span className="font-semibold text-gray-600">Email:</span>
                    <span>{selectedContact.email || 'N/A'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-gray-200">
                    <span className="font-semibold text-gray-600">Origen:</span>
                    <span>{selectedContact.origin || 'Mensaje de Entrada'}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="font-semibold text-gray-600">Asignada a:</span>
                    <span>{selectedContact.assigned_admin || 'Sin asignar'}</span>
                  </div>
                </div>

                <div>
                  <h4 className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Variables capturadas por el bot</h4>
                  <div className="space-y-2 bg-gray-50 border border-gray-200 p-4 rounded-xl max-h-[140px] overflow-y-auto">
                    {Object.keys(selectedContact.variables || {}).filter(k => !k.startsWith('__')).length === 0 ? (
                      <p className="text-gray-400 italic">No hay variables registradas.</p>
                    ) : (
                      Object.keys(selectedContact.variables).filter(k => !k.startsWith('__')).map(key => (
                        <div key={key} className="flex justify-between py-1 border-b border-gray-200 last:border-0 last:pb-0">
                          <span className="text-indigo-600 font-mono text-[10px]">{key}:</span>
                          <span className="text-gray-700 font-medium text-right max-w-[200px] truncate">{String(selectedContact.variables[key])}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex justify-between items-center pt-4 border-t border-gray-100 bg-white select-none">
                  <button
                    type="button"
                    onClick={() => handleDeleteContact(selectedContact.id)}
                    className="px-4 py-2 border border-red-200 hover:bg-red-50 text-red-500 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5"
                  >
                    <Trash2 size={13} />
                    Eliminar Contacto
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedContact(null)}
                    className="px-5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs rounded-lg transition-colors"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
