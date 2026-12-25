import { Bell, CircleDot, CreditCard, FileText, Settings, Tags, Users, Zap, type LucideIcon } from 'lucide-react'

export const settingsViews = ['settings', 'people', 'notifications', 'rules', 'billing'] as const

type SettingsLink = {
  view: typeof settingsViews[number]
  label: string
  icon: LucideIcon
  hash?: string
  ownerOnly?: boolean
  requiresAlerts?: boolean
}

export const settingsGroups: { label: string; links: SettingsLink[] }[] = [
  { label: 'Workspace', links: [
    { view: 'settings', label: 'General', icon: Settings },
    { view: 'people', label: 'Members & teams', icon: Users },
    { view: 'notifications', label: 'Notifications', icon: Bell, requiresAlerts: true },
    { view: 'billing', label: 'Plan & billing', icon: CreditCard, ownerOnly: true },
  ] },
  { label: 'Issues', links: [
    { view: 'rules', hash: '#statuses', label: 'Statuses', icon: CircleDot, ownerOnly: true },
    { view: 'rules', hash: '#templates', label: 'Templates', icon: FileText, ownerOnly: true },
    { view: 'rules', hash: '#labels', label: 'Labels', icon: Tags, ownerOnly: true },
    { view: 'rules', hash: '#automation', label: 'Automations', icon: Zap, ownerOnly: true },
  ] },
]
