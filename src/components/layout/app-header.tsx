import { FolderKanban } from 'lucide-react'
import { useWorkspaces } from '@/features/organizations/use-workspaces'
import { lazy, Suspense, type Ref } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { ProfileMenu } from './profile-menu'
import { SidebarTrigger, useSidebar } from '@/components/ui/sidebar'
import { ThemeButton } from './theme-toggle'
import { useTheme } from './use-theme'
const TaskCommandPalette = lazy(async () => ({ default: (await import('./task-command-palette')).TaskCommandPalette }))

function MobileWorkspaceLink() {
  useWorkspaces()
  return <Button size="icon" variant="ghost" asChild>
    <Link to="/organizations" aria-label="Organizations and projects"><FolderKanban /></Link>
  </Button>
}

export function AppHeader({ title, sidebarTrigger, authenticated }: { title: string; sidebarTrigger: Ref<HTMLButtonElement>; authenticated: boolean }) {
  const theme = useTheme()
  const { isMobile, open, openMobile } = useSidebar()

  return (
    <header className="flex min-h-12 items-center justify-between gap-1.5 border-b px-2 sm:px-4">
      <div className="flex min-w-0 items-center gap-1 sm:gap-2">
        <SidebarTrigger ref={sidebarTrigger} aria-expanded={isMobile ? openMobile : open} />
        {authenticated && isMobile && import.meta.env.VITE_ORGANIZATIONS_ENABLED === 'true' && <MobileWorkspaceLink />}
        <span className="truncate text-sm font-medium">{title}</span>
      </div>
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
        {authenticated && <Suspense fallback={<span className="size-8" />}><TaskCommandPalette onToggleTheme={theme.toggleTheme} /></Suspense>}
        <ThemeButton {...theme} />
        {authenticated ? <ProfileMenu /> : <Button variant="outline" asChild><Link to="/sign-in">Sign in</Link></Button>}
      </div>
    </header>
  )
}
