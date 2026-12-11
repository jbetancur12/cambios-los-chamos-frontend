import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom'
import { Toaster, toast } from 'sonner'
import { QueryClientProvider } from '@tanstack/react-query'

import { queryClient } from '@/lib/queryClient'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { ACCESS } from '@/lib/permissions'
import { DashboardLayout } from '@/components/DashboardLayout'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { LoginPage } from '@/pages/LoginPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { UsersPage } from '@/pages/UsersPage'
import { GirosPage } from '@/pages/GirosPage'
import { CustomerRegistrationPage } from '@/pages/CustomerRegistrationPage'
import { CustomerManagementPage } from '@/pages/CustomerManagementPage'
import { SendGiroPage } from '@/pages/SendGiroPage'
import { CalculadoraPage } from '@/pages/CalculadoraPage'
import { CalculadoraVesCompraPage } from '@/pages/CalculadoraVesCompraPage'
import { ExchangeRatePage } from '@/pages/ExchangeRatePage'
import { BankTransactionsPage } from '@/pages/BankTransactionsPage'
import { BankAccountsPage } from '@/pages/BankAccountsPage'
import { ReportsPage } from '@/pages/ReportsPage'
import { MonthlyClosingPage } from '@/pages/MonthlyClosingPage'
import { MinoristaReportsPage } from '@/pages/MinoristaReportsPage'
import { MinoristaTransactionsPage } from './pages/MinoristaTransactionsPage'
import { VerifyEmailPage } from '@/pages/VerifyEmailPage'
import { ResetPasswordPage } from '@/pages/ResetPasswordPage'
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage'
import { ConfigPage } from '@/pages/ConfigPage'
import { AuditPage } from '@/pages/AuditPage'
import { BeneficiaryAuditPage } from '@/pages/BeneficiaryAuditPage'
import { LogsPage } from '@/pages/LogsPage'
import InventoryPage from '@/pages/InventoryPage'
import { CobranzasPorCobrarPage } from '@/pages/cobranzas/CobranzasPorCobrarPage'
import { CobranzasPrestamosPage } from '@/pages/cobranzas/CobranzasPrestamosPage'
import { CobranzasClientesPage } from '@/pages/cobranzas/CobranzasClientesPage'

import { useEffect } from 'react'
import { requestNotifyPermission } from './firebase/messaging'
import {
  listenForegroundMessages,
  subscribePermissionChanges,
  getPermissionState,
  refreshToken,
  emitPermissionChanged,
} from '@/services/notificationService'
import { useGiroWebSocket } from '@/hooks/useGiroWebSocket'
import { setupWebSocketSync } from '@/lib/websocketSync'
import { UpdatePrompt } from '@/components/UpdatePrompt'
import { VersionBadge } from '@/components/VersionBadge'

function WebSocketSyncInitializer() {
  const { subscribe } = useGiroWebSocket()

  useEffect(() => {
    const { setupGiroSync } = setupWebSocketSync(queryClient)
    const unsubscribe = setupGiroSync(subscribe)

    return () => {
      unsubscribe()
    }
  }, [subscribe])

  return null
}

function PushInitializer() {
  const { user } = useAuth()
  const navigate = useNavigate()
  // Solo importa quién es el usuario: el objeto cambia cada vez que se recargan sus datos
  const userId = user?.id

  // Permiso automático al iniciar sesión (mantiene comportamiento actual)
  useEffect(() => {
    if (userId) {
      requestNotifyPermission(userId).then(() => {
        emitPermissionChanged()
      })
    }
  }, [userId])

  // Mensajes en primer plano (app abierta): toast + navegar al giro.
  // Se re-configura cuando el permiso cambia (ej: bell button).
  useEffect(() => {
    if (!userId) return

    let unsubscribe: (() => void) | undefined

    const setup = async () => {
      if (getPermissionState() !== 'granted') return
      refreshToken(userId)
      unsubscribe = await listenForegroundMessages((payload) => {
        const giroId = payload.data?.giro_id

        toast(payload.title || 'Nueva notificación', {
          description: payload.body,
          action: giroId
            ? {
                label: 'Ver',
                onClick: () => navigate(`/giros?giroId=${giroId}`),
              }
            : undefined,
        })
      })
    }

    const teardown = () => {
      unsubscribe?.()
      unsubscribe = undefined
    }

    setup()

    const unsubPermission = subscribePermissionChanges(() => {
      teardown()
      setup()
    })

    return () => {
      teardown()
      unsubPermission()
    }
  }, [userId, navigate])

  return null
}

import { ThemeProvider } from '@/components/ThemeProvider'
import { PostHogIdentifier } from '@/components/PostHogIdentifier'

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="light" storageKey="vite-ui-theme">
        <BrowserRouter>
          <AuthProvider>
            <PostHogIdentifier />
            <WebSocketSyncInitializer />
            {/* <PushInitializer /> */}
            <PushInitializer />
            <ErrorBoundary>
              <Routes>
                {/* Public Routes */}
                <Route path="/login" element={<LoginPage />} />
                <Route
                  path="/auditoria-oculta"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.auditoriaOculta}>
                      <DashboardLayout>
                        <AuditPage />
                      </DashboardLayout>
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/auditoria-beneficiarios"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.auditoriaBeneficiarios}>
                      <DashboardLayout>
                        <BeneficiaryAuditPage />
                      </DashboardLayout>
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/clientes-facturacion"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.clientesFacturacion}>
                      <DashboardLayout>
                        <CustomerManagementPage />
                      </DashboardLayout>
                    </ProtectedRoute>
                  }
                />

                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/verify-email" element={<VerifyEmailPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/registro-facturacion" element={<CustomerRegistrationPage />} />

                {/* Protected Routes */}
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedRoute>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <DashboardPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Giros */}
                <Route
                  path="/giros"
                  element={
                    <ProtectedRoute>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <GirosPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Enviar Giro */}
                <Route
                  path="/enviar-giro"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.enviarGiro}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <SendGiroPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/usuarios"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.usuarios}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <UsersPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/tasas"
                  element={
                    <ProtectedRoute>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <ExchangeRatePage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Transaciones Minorista*/}
                <Route
                  path="/transacciones-minorista"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.transaccionesMinorista}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <MinoristaTransactionsPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Calculadora*/}
                <Route
                  path="/calculadora"
                  element={
                    <ProtectedRoute>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <CalculadoraPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Calculadora VES Compra (Super Admin) */}
                <Route
                  path="/calculadora-ves-compra"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.calculadoraVesCompra}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <CalculadoraVesCompraPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Bank Accounts */}
                <Route
                  path="/cuentas-bancarias"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.cuentasBancarias}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <BankAccountsPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Bank Transactions */}
                <Route
                  path="/bank-account/:bankAccountId/transactions"
                  element={
                    <ProtectedRoute>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <BankTransactionsPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Cierres mensuales */}
                <Route
                  path="/cierres"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.cierres}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <MonthlyClosingPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Reports */}
                <Route
                  path="/reportes"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.reportes}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <ReportsPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Minorista Reports */}
                <Route
                  path="/mis-reportes"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.misReportes}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <MinoristaReportsPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/configuracion"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.configuracion}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <ConfigPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/logs"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.logs}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <LogsPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Inventory */}
                <Route
                  path="/inventory"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.inventario}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <InventoryPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Cobranzas — módulo exclusivo Super Admin */}
                <Route
                  path="/cobranzas"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.cobranzas}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <CobranzasPorCobrarPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/cobranzas/prestamos"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.cobranzas}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <CobranzasPrestamosPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/cobranzas/clientes"
                  element={
                    <ProtectedRoute requiredRole={ACCESS.cobranzas}>
                      <ErrorBoundary>
                        <DashboardLayout>
                          <CobranzasClientesPage />
                        </DashboardLayout>
                      </ErrorBoundary>
                    </ProtectedRoute>
                  }
                />

                {/* Redirect root to enviar-giro */}
                <Route path="/" element={<Navigate to="/enviar-giro" replace />} />

                {/* 404 */}
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>
            </ErrorBoundary>

            <Toaster position="top-center" richColors />
            <UpdatePrompt />
            <VersionBadge />
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  )
}

export default App
