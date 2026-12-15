export interface Bot {
  id: string
  name: string
  status: 'active' | 'inactive'
  settings?: Record<string, any>
  created_at?: string

  updated_at?: string
  is_active?: boolean
  inbox_integration?: boolean
  modified_at?: string
}

export interface Flow {
  id: string
  bot_id: string
  name: string
  nodes: any[]
  edges: any[]
  created_at?: string
  updated_at?: string
  is_active?: boolean
  inbox_integration?: boolean
  modified_at?: string
  startNodeId?: string
  folderId?: string
}

export interface Contact {
  id: string
  first_name: string
  last_name?: string
  whatsapp_id?: string
  email?: string
  tags: string[]
  variables: Record<string, any>
  created_at?: string
  origin?: string
  assigned_admin?: string
  last_seen?: string
  channel?: 'whatsapp' | 'instagram' | 'messenger' | 'facebook' | 'webchat' | 'email'
  bot_id?: string | null
}

export interface Conversation {
  id: string
  contact_id: string
  channel_id?: string
  bot_id?: string | null
  status: 'open' | 'bot' | 'waiting' | 'resolved'
  last_message_preview?: string
  last_message_at: string
  created_at?: string
  contacts?: Contact
  channels?: Channel
  currentNodeId?: string

  assigned_admin_ids?: string[]
}

export interface Attachment {
  url: string
  type: 'image' | 'video' | 'audio' | 'document' | 'location'
  name?: string

  latitude?: number
  longitude?: number
  address?: string
}

export interface MessageButton {
  id: string
  label: string
  action: 'message' | 'flow' | 'url' | 'call' | 'runAction' | 'step' | 'externalStep'
  flowId?: string
  targetNodeId?: string
  url?: string
  phone?: string
  runActionType?: 'addTag' | 'removeTag' | 'setCUF'
  runActionKey?: string
  runActionValue?: string
}

export interface Message {
  id: string
  conversation_id: string
  sender: 'contact' | 'bot' | 'operator'
  content: string
  media_url?: string
  media_type?: 'image' | 'video' | 'audio' | 'document' | 'location'
  attachments?: Attachment[]
  buttons?: MessageButton[]
  metadata?: Record<string, any>

  payload?: Record<string, any> | null

  is_internal_note?: boolean

  subject?: string | null
  html_body?: string | null
  created_at: string
}

export interface Channel {
  id: string
  type: 'whatsapp' | 'facebook' | 'instagram' | 'telegram' | 'webchat' | 'email' | 'voice'
  name: string
  credentials?: Record<string, any>
  created_at?: string
  bot_id?: string | null
}

export interface BroadcastCondition {
  id: string
  field: string
  operator: string
  value: string
}

export interface Broadcast {
  id: string
  name: string
  tag: string
  message: string
  status: 'pending' | 'sending' | 'completed' | 'failed'
  sent_count: number
  failed_count?: number
  total_contacts: number
  created_at: string
  broadcast_type?: 'template' | 'active_24h'
  flow_id?: string
  template_name?: string
  template_language?: string
  conditions?: BroadcastCondition[]
  error?: string
}

export interface SequenceStep {
  id: string
  delay: string
  message: string
}

export interface MessageSequence {
  id: string
  bot_id: string
  name: string
  active: boolean
  trigger_type: 'tag' | 'action'
  trigger_tag?: string | null
  steps: SequenceStep[]
  created_at?: string
  updated_at?: string
}

export interface CUF {
  key: string
  type: 'text' | 'number' | 'date' | 'datetime' | 'boolean' | 'long_text' | 'select'
  description?: string

  bot_id?: string | null
}

export interface AITriggerCufField {
  key: string
  question?: string

  validation?: 'none' | 'phone' | 'email' | 'number'

  aiSearch?: boolean
}

export interface CopilotPromptBlock {
  id: string
  title: string
  description: string
  content: string
}

export interface AIAgent {
  id: string
  name: string
  provider: string
  model: string
  systemPrompt: string
  temperature: number
  knowledgeBase: string
  specialty: string
  isDefault: boolean
  modified: string
}

export interface AITrigger {
  id: string
  name: string
  description: string
  cufsToCollect: AITriggerCufField[]
  targetNodeId: string
  outputMessage?: string
  bot_id?: string | null
}

export interface Pipeline {
  id: string
  name: string
  bot_id: string
}

export interface PipelineStage {
  id: string
  pipeline_id: string
  name: string
}

export interface Opportunity {
  id: string
  pipeline_id: string
  stage_id: string
  contact_id: string
  name: string
  value: number
  description: string
  attachments: { name: string; url: string }[]
  notes: { id: string; text: string; createdAt: string }[]
  created_at: string
}

export interface MediaFolder {
  id: string
  bot_id: string
  name: string
  created_at?: string
}

export type MediaChannelType = 'whatsapp' | 'facebook' | 'instagram' | 'email'

export interface MediaSecurityRules {

  allowedChannels?: MediaChannelType[]

  requireCorporateEmail?: boolean
}

export interface MediaItem {
  id: string
  bot_id: string
  folder_id: string | null
  name: string
  description: string
  url: string

  send_once_smart?: boolean

  file_type?: 'image' | 'document' | 'video'
  security_rules?: MediaSecurityRules | null
  created_at?: string
}
