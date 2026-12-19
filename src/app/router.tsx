import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { AuthBoundary, RequireSession, SignedOutOnly } from '@/features/auth/auth-boundary'
import { CredentialsPage } from '@/features/auth/credentials-page'
import { TaskLoading } from '@/features/tasks/components/task-feedback'

const AppShell = lazy(async () => ({ default: (await import('@/components/layout/app-shell')).AppShell }))
const ContinueSignupPage = lazy(async () => ({ default: (await import('@/features/auth/continue-signup-page')).ContinueSignupPage }))
const SsoCallbackPage = lazy(async () => ({ default: (await import('@/features/auth/sso-callback-page')).SsoCallbackPage }))
const ForgotPasswordPage = lazy(async () => ({ default: (await import('@/features/auth/forgot-password-page')).ForgotPasswordPage }))
const SessionTaskPage = lazy(async () => ({ default: (await import('@/features/auth/session-task-page')).SessionTaskPage }))
const VerifyEmailPage = lazy(async () => ({ default: (await import('@/features/auth/verify-email-page')).VerifyEmailPage }))
const DesignSystemPage = lazy(async () => ({ default: (await import('@/pages/design-system-page')).DesignSystemPage }))
const NotFoundPage = lazy(async () => ({ default: (await import('@/pages/not-found-page')).NotFoundPage }))
const WorkspaceLayout = lazy(async () => ({ default: (await import('./workspace-layout')).WorkspaceLayout }))
const DiscussionPage = lazy(() => import('@/features/discussion/discussion-page'))
const OrganizationsPage = lazy(() => import('@/features/organizations/organizations-page'))
const ExecutionPage = lazy(async () => ({ default: (await import('@/features/execution/execution-page')).ExecutionPage }))
const TimelinePage = lazy(async () => ({ default: (await import('@/features/execution/timeline-page')).TimelinePage }))
const FocusPage = lazy(async () => ({ default: (await import('@/features/execution/focus-page')).FocusPage }))
const WorkflowsPage = lazy(async () => ({ default: (await import('@/features/workflows/workflows-page')).WorkflowsPage }))
const ProfilePage = lazy(async () => ({ default: (await import('@/features/profile/profile-page')).ProfilePage }))
const DashboardPage = lazy(async () => ({ default: (await import('@/features/dashboard/pages/dashboard-page')).DashboardPage }))
const TaskLinkPage = lazy(async () => ({ default: (await import('@/features/tasks/pages/task-link-page')).TaskLinkPage }))
const TasksPage = lazy(async () => ({ default: (await import('@/features/tasks/pages/tasks-page')).TasksPage }))
const CalendarPage = lazy(async () => ({ default: (await import('@/features/tasks/pages/calendar-page')).CalendarPage }))
const BoardPage = lazy(async () => ({ default: (await import('@/features/tasks/pages/board-page')).BoardPage }))

export function AppRoutes({ configured }: { configured: boolean }) {
  return (
    <Suspense fallback={<p role="status" className="p-6">Loading TaskFlow…</p>}>
      <Routes>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route element={<AuthBoundary configured={configured} />}>
          <Route element={<SignedOutOnly />}>
            <Route path="sign-in" element={<CredentialsPage key="signin" mode="sign-in" />} />
            <Route path="sign-up" element={<CredentialsPage key="signup" mode="sign-up" />} />
            <Route path="sign-in/verify-email" element={<VerifyEmailPage key="signin" mode="signin" />} />
            <Route path="sign-up/verify-email" element={<VerifyEmailPage key="signup" mode="signup" />} />
            <Route path="sign-up/continue" element={<ContinueSignupPage />} />
            <Route path="forgot-password" element={<ForgotPasswordPage />} />
            <Route path="reset-password" element={<ForgotPasswordPage />} />
          </Route>
          <Route path="sso-callback" element={<SsoCallbackPage />} />
          <Route path="auth/session-task" element={<SessionTaskPage />} />
          <Route element={<RequireSession />}>
            <Route element={<WorkspaceLayout />}>
              {import.meta.env.VITE_ORGANIZATIONS_ENABLED === 'true' && <Route path="organizations/:orgId?" element={<Suspense fallback={<TaskLoading label="Loading organizations" />}><OrganizationsPage /></Suspense>} />}
              {import.meta.env.VITE_COLLABORATION_ENABLED === 'true' && <Route path="discussion/:taskId" element={<Suspense fallback={<TaskLoading label="Loading discussion" />}><DiscussionPage /></Suspense>} />}
              <Route path="execution" element={<Suspense fallback={<TaskLoading label="Loading execution" />}><ExecutionPage /></Suspense>} />
              <Route path="timeline" element={<Suspense fallback={<TaskLoading label="Loading timeline" />}><TimelinePage /></Suspense>} />
              <Route path="focus" element={<Suspense fallback={<TaskLoading label="Loading focus" />}><FocusPage /></Suspense>} />
              <Route path="workflows" element={<Suspense fallback={<TaskLoading label="Loading workflows" />}><WorkflowsPage /></Suspense>} />
              <Route path="dashboard" element={<Suspense fallback={<TaskLoading label="Loading dashboard" />}><DashboardPage /></Suspense>} />
              <Route path="profile" element={<Suspense fallback={<TaskLoading label="Loading profile" />}><ProfilePage /></Suspense>} />
              <Route path="tasks" element={<Suspense fallback={<TaskLoading label="Loading tasks" />}><TasksPage /></Suspense>} />
              <Route path="tasks/:taskId" element={<Suspense fallback={<TaskLoading label="Loading task link" />}><TaskLinkPage /></Suspense>} />
              <Route path="calendar" element={<Suspense fallback={<TaskLoading label="Loading calendar" />}><CalendarPage /></Suspense>} />
              <Route path="board" element={<Suspense fallback={<TaskLoading label="Loading board" />}><BoardPage /></Suspense>} />
            </Route>
          </Route>
        </Route>
        <Route element={<AppShell />}>
          {import.meta.env.DEV && <Route path="design-system" element={<DesignSystemPage />} />}
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
