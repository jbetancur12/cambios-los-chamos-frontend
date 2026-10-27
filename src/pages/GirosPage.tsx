import { useState, useRef, useEffect } from 'react'
import { useSearchParams, useLocation } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/contexts/AuthContext'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Search, Calendar, ChevronDown, ArrowRight, Printer, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { GiroDetailSheet } from '@/components/GiroDetailSheet'
import { PrintTicketModal } from '@/components/PrintTicketModal'
import { PrintFacturaModal } from '@/components/PrintFacturaModal'
import { ReassignGiroModal } from '@/components/ReassignGiroModal'
import { useGirosList, useGirosTotals } from '@/hooks/queries/useGiroQueries'
import { useMinoristaBalance } from '@/hooks/queries/useMinoristaQueries'
import { useAllUsers } from '@/hooks/queries/useUserQueries'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useFacturarGiro, useDownloadFacturaPdf, useDownloadFacturaXml } from '@/hooks/mutations/useGiroMutations'
import type { Giro, GiroStatus } from '@/types/api'
import { getTodayString, getStartOfDayISO, getEndOfDayISO } from '@/lib/dateUtils'
import { getExecutionTypeBadge, getGiroStatusBadge, formatGiroCurrency } from '@/lib/giroUtils'
import { FacturarGiroDialog } from '@/components/FacturarGiroDialog'

type DateFilterType =
  | 'SINGLE_DATE'
  | 'YESTERDAY'
  | 'THIS_WEEK'
  | 'LAST_WEEK'
  | 'THIS_MONTH'
  | 'LAST_MONTH'
  | 'CUSTOM'
  | 'ALL'

export function GirosPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const location = useLocation()

  // Filter states
  const [filterStatus, setFilterStatus] = useState<GiroStatus | 'ALL'>('ASIGNADO')
  const [filterDate, setFilterDate] = useState<DateFilterType>('SINGLE_DATE')
  const [singleDate, setSingleDate] = useState(getTodayString())
  const [filterUserType, setFilterUserType] = useState<'MINORISTA' | 'TRANSFERENCISTA' | 'ALL'>('MINORISTA')
  const [selectedTransferencistaId, setSelectedTransferencistaId] = useState<string | 'ALL'>('ALL')
  const [customDateRange, setCustomDateRange] = useState<{ from: string; to: string }>({
    from: getTodayString(),
    to: getTodayString(),
  })

  // UI states
  const dateInputRef = useRef<HTMLInputElement>(null)
  const [customDateModalOpen, setCustomDateModalOpen] = useState(false)
  const [dateFiltersExpanded, setDateFiltersExpanded] = useState(false)
  const [userFiltersExpanded, setUserFiltersExpanded] = useState(false)
  const [detailSheetOpen, setDetailSheetOpen] = useState(false)
  const [selectedGiroId, setSelectedGiroId] = useState<string | null>(null)
  const [selectedGiroStatus, setSelectedGiroStatus] = useState<GiroStatus | undefined>(undefined)

  // Abrir detalle si se llegó desde una notificación (?giroId=)
  useEffect(() => {
    const giroId = searchParams.get('giroId')
    if (giroId) {
      setSelectedGiroId(giroId)
      setDetailSheetOpen(true)
      const params = new URLSearchParams(searchParams)
      params.delete('giroId')
      window.history.replaceState(null, '', `${location.pathname}?${params.toString()}`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [page, setPage] = useState(1)
  const [showPrintModal, setShowPrintModal] = useState(false)
  const [selectedGiroForPrint, setSelectedGiroForPrint] = useState<string | null>(null)

  const [showPrintFacturaModal, setShowPrintFacturaModal] = useState(false)
  const [selectedGiroForFacturaPrint, setSelectedGiroForFacturaPrint] = useState<string | null>(null)

  const [reassignModalOpen, setReassignModalOpen] = useState(false)
  const [selectedGiroForReassign, setSelectedGiroForReassign] = useState<Giro | null>(null)

  // Facturación Electronica states
  const [showFacturaDialog, setShowFacturaDialog] = useState(false)
  const [giroToFacturar, setGiroToFacturar] = useState<Giro | null>(null)

  const facturarGiroMutation = useFacturarGiro()
  const downloadPdfMutation = useDownloadFacturaPdf()
  const downloadXmlMutation = useDownloadFacturaXml()

  const handleFacturar = (
    giro: Giro,
    cedula: string,
    billingType: 'STANDARD' | 'MANDATO',
    mandanteIdentification?: string
  ) => {
    if (!giro) return
    facturarGiroMutation.mutate(
      {
        giroId: giro.id,
        customerIdentification: cedula.trim() ? cedula.trim() : undefined,
        billingType,
        mandanteIdentification,
      },
      {
        onSuccess: () => {
          toast.success('Factura POS generada exitosamente')
          setShowFacturaDialog(false)
          setGiroToFacturar(null)
        },
        onError: (error: Error) => {
          const errorMessage = error.message || 'Error al generar factura'
          toast.error('Error del proveedor DIAN Factus', { description: errorMessage })
        },
      }
    )
  }

  const handleDownloadPdf = async (giroFacturado: Giro) => {
    downloadPdfMutation.mutate(
      { giroId: giroFacturado.id },
      {
        onSuccess: (base64) => {
          const url = `data:application/pdf;base64,${base64}`
          const a = document.createElement('a')
          a.href = url
          a.download = `factura_${giroFacturado.id}.pdf`
          a.click()
        },
      }
    )
  }

  const handleDownloadXml = async (giroFacturado: Giro) => {
    downloadXmlMutation.mutate(
      { giroId: giroFacturado.id },
      {
        onSuccess: (base64) => {
          const url = `data:application/xml;base64,${base64}`
          const a = document.createElement('a')
          a.href = url
          a.download = `factura_${giroFacturado.id}.xml`
          a.click()
        },
      }
    )
  }

  const itemsPerPage = 15

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery)
      setPage(1) // Reset page on search
    }, 500)
    return () => clearTimeout(timer)
  }, [searchQuery])

  // Calculate date range based on filter
  const getDateRange = (filterType: DateFilterType) => {
    // Get "today" in Venezuela timezone
    const todayStr = getTodayString()

    // Default to today
    let dateFromISO = getStartOfDayISO(todayStr)
    let dateToISO = getEndOfDayISO(todayStr)

    switch (filterType) {
      case 'SINGLE_DATE':
        dateFromISO = getStartOfDayISO(singleDate)
        dateToISO = getEndOfDayISO(singleDate)
        break

      case 'YESTERDAY': {
        const today = new Date(todayStr)
        const yesterday = new Date(today)
        yesterday.setDate(yesterday.getDate() - 1)
        const yesterdayStr = yesterday.toISOString().split('T')[0]
        dateFromISO = getStartOfDayISO(yesterdayStr)
        dateToISO = getEndOfDayISO(yesterdayStr)
        break
      }

      case 'THIS_WEEK': {
        // Logic: Start from Monday of this week
        const t = new Date(todayStr)
        const day = t.getDay() || 7 // 1 (Mon) to 7 (Sun)
        if (day !== 1) t.setHours(-24 * (day - 1))
        const startOfWeekStr = t.toISOString().split('T')[0]
        dateFromISO = getStartOfDayISO(startOfWeekStr)
        // dateTo uses default today end
        break
      }

      case 'LAST_WEEK': {
        // Logic: Monday to Sunday of last week
        const t2 = new Date(todayStr)
        const day2 = t2.getDay() || 7
        const endOfLastWeek = new Date(t2)
        endOfLastWeek.setDate(t2.getDate() - day2) // Last Sunday
        const startOfLastWeek = new Date(endOfLastWeek)
        startOfLastWeek.setDate(endOfLastWeek.getDate() - 6) // Last Monday

        dateFromISO = getStartOfDayISO(startOfLastWeek.toISOString().split('T')[0])
        dateToISO = getEndOfDayISO(endOfLastWeek.toISOString().split('T')[0])
        break
      }

      case 'THIS_MONTH': {
        const t3 = new Date(todayStr)
        t3.setDate(1) // First day of month
        dateFromISO = getStartOfDayISO(t3.toISOString().split('T')[0])
        // dateTo is today (end of day)
        break
      }

      case 'LAST_MONTH': {
        const t4 = new Date(todayStr) // Current day
        // Go to first day of current month, then subtract 1 day to get last day of prev month
        const firstOfCurrent = new Date(t4.getFullYear(), t4.getMonth(), 1)
        const lastOfPrev = new Date(firstOfCurrent.getTime() - 24 * 60 * 60 * 1000)
        const firstOfPrev = new Date(lastOfPrev.getFullYear(), lastOfPrev.getMonth(), 1)

        dateFromISO = getStartOfDayISO(firstOfPrev.toISOString().split('T')[0])
        dateToISO = getEndOfDayISO(lastOfPrev.toISOString().split('T')[0])
        break
      }

      case 'CUSTOM':
        dateFromISO = getStartOfDayISO(customDateRange.from)
        dateToISO = getEndOfDayISO(customDateRange.to)
        break

      case 'ALL':
        if (filterType === 'ALL') return undefined
        return undefined
    }

    return { from: dateFromISO, to: dateToISO }
  }

  // Build query params
  // Fetch Minorista Balance if user is minorista
  const { data: minoristaBalanceData } = useMinoristaBalance(user?.role)

  const dateRange = getDateRange(filterDate)

  // For ASIGNADO and PROCESANDO, we want to see ALL active giros regardless of date
  // For other statuses (COMPLETADO, CANCELADO, etc), we respect the date filter
  const ignoreDateFilter = filterStatus === 'ASIGNADO' || filterStatus === 'PROCESANDO'

  const queryParams = {
    // Cuando es ASIGNADO, no enviamos filtro para obtener todos y filtrar en frontend (incluir DEVUELTO)
    status:
      filterStatus === 'ALL'
        ? 'COMPLETADO' // Para "Todos", pedimos completados
        : filterStatus !== 'ASIGNADO'
          ? filterStatus
          : undefined, // undefined to get ASIGNADO + DEVUELTO handled by backend? No, backend filters exact match usually.
    // Wait, previous frontend logic for ASIGNADO was: status === 'ASIGNADO' || status === 'DEVUELTO'
    // Backend `listGiros` handles array/comma separated.
    // If filterStatus is ASIGNADO, we want 'ASIGNADO,DEVUELTO'
    ...(filterStatus === 'ASIGNADO' ? { status: 'ASIGNADO,DEVUELTO' } : {}),

    showAllTraffic: filterStatus === 'ALL', // Flag para ver tráfico global (incl. minoristas)
    dateFrom: ignoreDateFilter ? undefined : dateRange?.from,
    dateTo: ignoreDateFilter ? undefined : dateRange?.to,
    limit: itemsPerPage,
    page: page,
    search: debouncedSearch || undefined,
    transferencistaId:
      filterUserType === 'TRANSFERENCISTA' && selectedTransferencistaId !== 'ALL'
        ? selectedTransferencistaId
        : undefined,
  }

  // React Query hooks
  const { data, isLoading, error } = useGirosList(queryParams)
  const giros = data?.giros || []
  const pagination = data?.pagination

  const { data: transferencistas = [] } = useAllUsers(
    user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN' ? 'TRANSFERENCISTA' : null
  )

  const handleGiroClick = (giro: Giro) => {
    setSelectedGiroId(giro.id)
    setSelectedGiroStatus(giro.status)
    setDetailSheetOpen(true)
  }

  // Filter giros based on search query and user type
  // MOVED TO BACKEND: We only do client side filtering for user type if strictly needed, but better to rely on backend.
  // Previous logic had complex filtering. "filteredGiros" was the source of truth for table.

  // We still need to filter by Transferencista specific ID if selected?
  // Backend supports `userRole === TRANSFERENCISTA` but not arbitrary filtering by transferencista ID for Admin.
  // Plan didn't include adding `transferencistaId` filter to backend `listGiros` explictly for filtering,
  // but it seems `listGiros` does not support `transferencistaId` param (only `minoristaId`).
  // Check backend `listGiros` again...
  // It has `userId` and `userRole`.
  // If I am Admin and want to filter by a specific Transferencista, I can't do it via params yet.
  // I should add `transferencistaId` to backend params if I want that filter to work server-side.
  // OR temporarily filter client side? But we only have `itemsPerPage` giros. Client side filter on page 1 is wrong.

  // FIX: For now, I will assume the user requested primarily SEARCH and PAGINATION.
  // I'll leave the Transferencista User filter as a client side filter on the returned page? NO, that breaks pagination.
  // Implies I should update backend to support filtering by `transferencistaId`.
  // I'll defer that for a quick second iteration or do it now?
  // User asked for "busqueda tambien deberia ser por backend".
  // The transferencista filter is separate from search.
  // I'll update backend to support `transferencistaId` param as well?
  // Let's stick to what's robust. If I filter client side on a paginated result, I end up with empty pages.
  // So I MUST filter on backend.
  // `useGirosList` params sends everything.
  // Let's modify `listGiros` in next step if needed, or simply assume the "Sort/Filter" logic for transferencista ID is vital.
  // It IS vital.
  // I will add `transferencistaId` to `useGirosList` params and backend.

  const paginatedGiros = giros // They are already paginated from backend
  const totalPages = pagination?.totalPages || 0

  // Calculate totals - THESE ARE NOW ONLY FOR CURRENT PAGE.
  // If we want GLOBAL totals, we need a separate endpoint or backend to return aggregation.
  // The user didn't explicitly ask for global totals, but usually dashboards need it.
  // Existing code calculated totals from `filteredGiros` (all fetched).
  // Now we only fetch `itemsPerPage`. Totalizers will be wrong (only for current page).
  // This is a common trade-off. Attempting to calculate global totals on every request is heavy.
  // For now, I'll calculate based on `paginatedGiros` (current page) or just hide/accept it.
  // Most users understand "Totals" on a paginated table as "visible rows".
  // If they want global, they usually look at a "Dashboard" card.

  // Fetch totals separately
  const { data: totalsData } = useGirosTotals(queryParams)

  const totals = totalsData || {
    count: pagination?.total || 0,
    cop: 0,
    bs: 0,
    minoristaProfit: 0,
    systemProfit: 0,
    bankCommission: 0,
  }

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto">
      {/* Header */}
      {/* <div className="mb-6">
        <h1 className="text-2xl md:text-3xl font-bold text-foreground">Giros</h1>
        <p className="text-sm md:text-base text-muted-foreground mt-1">Gestiona tus giros y transferencias</p>
      </div> */}

      {/* Search Bar */}
      {/* Search Bar - Visible only to Admins, SuperAdmins, and Transferencistas */}
      {(user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN' || user?.role === 'TRANSFERENCISTA') && (
        <div className="relative mb-6">
          <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por minorista..."
            className="pl-10 pr-10"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-3 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {/* Status Filters */}
      <div className="mb-4">
        <p className="text-sm font-semibold mb-2">Estado</p>
        <div className="flex gap-2 overflow-x-auto pb-2">
          <Button
            variant={filterStatus === 'ASIGNADO' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setFilterStatus('ASIGNADO')}
            className={filterStatus === 'ASIGNADO' ? 'text-white' : ''}
            style={filterStatus === 'ASIGNADO' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}}
          >
            Asignados
          </Button>
          <Button
            variant={filterStatus === 'PROCESANDO' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setFilterStatus('PROCESANDO')}
            className={filterStatus === 'PROCESANDO' ? 'text-white' : ''}
            style={filterStatus === 'PROCESANDO' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}}
          >
            En Proceso
          </Button>
          <Button
            variant={filterStatus === 'COMPLETADO' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setFilterStatus('COMPLETADO')}
            className={filterStatus === 'COMPLETADO' ? 'text-white' : ''}
            style={filterStatus === 'COMPLETADO' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}}
          >
            Completados
          </Button>
          <Button
            variant={filterStatus === 'ALL' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setFilterStatus('ALL')}
            className={filterStatus === 'ALL' ? 'text-white' : ''}
            style={filterStatus === 'ALL' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}}
          >
            Todos
          </Button>
        </div>
      </div>

      {/* User Type Filters - Only for Admin/SuperAdmin */}
      {(user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN') && (
        <div className="mb-4 border rounded-lg bg-card">
          <button
            onClick={() => setUserFiltersExpanded(!userFiltersExpanded)}
            className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
          >
            <p className="text-base font-semibold ">Tipo de Usuario</p>
            <ChevronDown
              className={`h-4 w-4 text-muted-foreground transition-transform ${
                userFiltersExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          {userFiltersExpanded && (
            <div className="border-t p-3 space-y-3">
              <div className="flex gap-2 overflow-x-auto pb-2">
                <Button
                  variant={filterUserType === 'MINORISTA' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => {
                    setFilterUserType('MINORISTA')
                    setSelectedTransferencistaId('ALL')
                  }}
                  className={filterUserType === 'MINORISTA' ? 'text-white' : ''}
                  style={
                    filterUserType === 'MINORISTA' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}
                  }
                >
                  Minoristas
                </Button>
                <Button
                  variant={filterUserType === 'TRANSFERENCISTA' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setFilterUserType('TRANSFERENCISTA')}
                  className={filterUserType === 'TRANSFERENCISTA' ? 'text-white' : ''}
                  style={
                    filterUserType === 'TRANSFERENCISTA'
                      ? { background: 'linear-gradient(to right, #136BBC, #274565)' }
                      : {}
                  }
                >
                  Trasferencistas
                </Button>
              </div>

              {/* Subfiltro de Trasferencistas */}
              {filterUserType === 'TRANSFERENCISTA' && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground">Filtrar por Trasferencista</p>
                  <div className="flex flex-wrap gap-2">
                    {transferencistas.map((t) => {
                      const isNotAvailable = t.available === false
                      return (
                        <Button
                          key={t.transferencistaId}
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            if (!isNotAvailable && t.transferencistaId) {
                              setSelectedTransferencistaId(t.transferencistaId)
                            }
                          }}
                          disabled={isNotAvailable}
                          className={cn(
                            selectedTransferencistaId === t.transferencistaId
                              ? 'bg-[linear-gradient(to_right,#136BBC,#274565)] text-white hover:bg-[linear-gradient(to_right,#136BBC,#274565)]'
                              : '',
                            isNotAvailable && 'opacity-50 cursor-not-allowed'
                          )}
                        >
                          {t.fullName}
                        </Button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Collapsible Date Filters */}
      <div className="mb-6 border rounded-lg bg-card">
        <button
          onClick={() => setDateFiltersExpanded(!dateFiltersExpanded)}
          className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
        >
          <p className="text-base font-semibold ">Fecha</p>
          <ChevronDown
            className={`h-4 w-4 text-muted-foreground transition-transform ${dateFiltersExpanded ? 'rotate-180' : ''}`}
          />
        </button>

        {dateFiltersExpanded && (
          <div className="border-t p-3 space-y-3">
            <div className="flex gap-2 overflow-x-auto pb-2 flex-wrap">
              <Button
                variant={filterDate === 'SINGLE_DATE' ? 'default' : 'outline'}
                size="sm"
                className={`relative overflow-hidden ${filterDate === 'SINGLE_DATE' ? 'text-white' : ''}`}
                style={
                  filterDate === 'SINGLE_DATE' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}
                }
                onClick={() => dateInputRef.current?.showPicker()}
              >
                <Calendar className="mr-2 h-3 w-3" />
                {singleDate === new Date().toISOString().split('T')[0] ? 'Ver día (Hoy)' : `Ver día: ${singleDate}`}
              </Button>
              <input
                ref={dateInputRef}
                type="date"
                value={singleDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setSingleDate(e.target.value)
                    setFilterDate('SINGLE_DATE')
                  }
                }}
                className="absolute opacity-0 pointer-events-none w-0 h-0"
                tabIndex={-1}
                title="Seleccionar día"
              />
              {/* <Button
                variant={filterDate === 'YESTERDAY' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setFilterDate('YESTERDAY')}
                className={filterDate === 'YESTERDAY' ? 'text-white' : ''}
                style={filterDate === 'YESTERDAY' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}}
              >
                Ayer
              </Button>
              <Button
                variant={filterDate === 'THIS_WEEK' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setFilterDate('THIS_WEEK')}
                className={filterDate === 'THIS_WEEK' ? 'text-white' : ''}
                style={filterDate === 'THIS_WEEK' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}}
              >
                Esta Semana
              </Button>
              <Button
                variant={filterDate === 'LAST_WEEK' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setFilterDate('LAST_WEEK')}
                className={filterDate === 'LAST_WEEK' ? 'text-white' : ''}
                style={filterDate === 'LAST_WEEK' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}}
              >
                Semana Pasada
              </Button>
              <Button
                variant={filterDate === 'THIS_MONTH' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setFilterDate('THIS_MONTH')}
                className={filterDate === 'THIS_MONTH' ? 'text-white' : ''}
                style={filterDate === 'THIS_MONTH' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}}
              >
                Este Mes
              </Button>
              <Button
                variant={filterDate === 'LAST_MONTH' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setFilterDate('LAST_MONTH')}
                className={filterDate === 'LAST_MONTH' ? 'text-white' : ''}
                style={filterDate === 'LAST_MONTH' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}}
              >
                Mes Pasado
              </Button> */}
              <Button
                variant={filterDate === 'CUSTOM' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setCustomDateModalOpen(true)}
                className={filterDate === 'CUSTOM' ? 'text-white' : ''}
                style={filterDate === 'CUSTOM' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}}
              >
                <Calendar className="h-3 w-3 mr-1" />
                Personalizado
              </Button>
              {/* <Button
                variant={filterDate === 'ALL' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setFilterDate('ALL')}
                className={filterDate === 'ALL' ? 'text-white' : ''}
                style={filterDate === 'ALL' ? { background: 'linear-gradient(to right, #136BBC, #274565)' } : {}}
              >
                Todos
              </Button> */}
            </div>
          </div>
        )}
      </div>

      {/* Giros List */}
      {isLoading ? (
        <>
          {/* Desktop Skeleton: Table */}
          <div className="hidden md:block border rounded-lg overflow-hidden bg-card">
            <div className="overflow-x-auto">
              <table className="w-full text-base">
                <thead>
                  <tr className="border-b bg-muted/50">
                    {user?.role !== 'MINORISTA' && (
                      <th className="px-3 py-2 text-left font-semibold w-28">
                        {filterUserType === 'TRANSFERENCISTA' ? 'Trasferencista' : 'Minorista'}
                      </th>
                    )}
                    <th className="px-3 py-2 text-right font-semibold w-24">COP</th>
                    <th className="px-3 py-2 text-right font-semibold w-20">Bs</th>
                    <th className="px-3 py-2 text-left font-semibold w-32">Banco</th>
                    <th className="px-3 py-2 text-center font-semibold w-20">Estado</th>
                    <th className="px-3 py-2 text-center font-semibold w-24">Tipo</th>
                    <th className="px-3 py-2 text-center font-semibold w-16">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i} className="border-b">
                      {user?.role !== 'MINORISTA' && (
                        <td className="px-3 py-2">
                          <Skeleton className="h-4 w-20" />
                        </td>
                      )}
                      <td className="px-3 py-2">
                        <Skeleton className="h-4 w-16 ml-auto" />
                      </td>
                      <td className="px-3 py-2">
                        <Skeleton className="h-4 w-12 ml-auto" />
                      </td>
                      <td className="px-3 py-2">
                        <Skeleton className="h-4 w-24" />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-center">
                          <Skeleton className="h-5 w-16 rounded-full" />
                        </div>
                      </td>
                      {/* <td className="px-3 py-2">
                        <div className="flex justify-center">
                          <Skeleton className="h-5 w-20 rounded-full" />
                        </div>
                      </td> */}
                      <td className="px-3 py-2">
                        <div className="flex justify-center">
                          <Skeleton className="h-4 w-4 rounded" />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Skeleton: Cards */}
          <div className="md:hidden space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="bg-card border rounded p-3">
                <div className={`grid ${user?.role === 'MINORISTA' ? 'grid-cols-2' : 'grid-cols-2'} gap-2 text-xs`}>
                  {user?.role !== 'MINORISTA' && (
                    <div>
                      <Skeleton className="h-3 w-16 mb-1" />
                      <Skeleton className="h-4 w-24" />
                    </div>
                  )}
                  <div className={user?.role === 'MINORISTA' ? 'col-span-1' : ''}>
                    <Skeleton className="h-3 w-8 mb-1" />
                    <Skeleton className="h-4 w-20" />
                  </div>
                  <div>
                    <Skeleton className="h-3 w-6 mb-1" />
                    <Skeleton className="h-4 w-16" />
                  </div>
                  <div>
                    <Skeleton className="h-3 w-12 mb-1" />
                    <Skeleton className="h-4 w-20" />
                  </div>
                  <div>
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                  <div className="text-right">
                    <Skeleton className="h-5 w-20 rounded-full ml-auto" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : error ? (
        <Card>
          <CardContent className="p-8 text-center">
            <p className="text-sm text-destructive">
              {error instanceof Error ? error.message : 'Error al cargar giros'}
            </p>
          </CardContent>
        </Card>
      ) : giros.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <ArrowRight className="h-8 w-8 mx-auto mb-3 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">No hay giros registrados</p>
          </CardContent>
        </Card>
      ) : giros.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            {searchQuery ? (
              <>
                <Search className="h-8 w-8 mx-auto mb-3 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">No se encontraron giros</p>
              </>
            ) : (
              <>
                <ArrowRight className="h-8 w-8 mx-auto mb-3 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">No hay giros registrados</p>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Desktop: Compact Table */}
          <div className="hidden md:block border rounded-lg overflow-hidden bg-card">
            <div className="overflow-x-auto">
              <table className="w-full text-xs md:text-base">
                <thead>
                  <tr className="border-b bg-muted/50">
                    {user?.role !== 'MINORISTA' && (
                      <th className="px-3 py-2 text-left font-semibold w-28">
                        {filterUserType === 'TRANSFERENCISTA' ? 'Trasferencista' : 'Minorista'}
                      </th>
                    )}
                    <th className="px-3 py-2 text-right font-semibold w-24">COP</th>
                    <th className="px-3 py-2 text-right font-semibold w-20">Bs</th>
                    <th className="px-3 py-2 text-left font-semibold w-32">Banco</th>
                    <th className="px-3 py-2 text-center font-semibold w-20">Estado</th>
                    {/* <th className="px-3 py-2 text-center font-semibold w-24">Tipo</th> */}
                    <th className="px-3 py-2 text-center font-semibold w-16">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedGiros.map((giro) => {
                    const statusBadge = getGiroStatusBadge(giro.status)
                    {
                      /* const executionTypeBadge = getExecutionTypeBadge(giro.executionType) */
                    }
                    const copAmount = giro.currencyInput === 'COP' ? giro.amountInput : 0
                    const userName =
                      filterUserType === 'TRANSFERENCISTA'
                        ? giro.transferencista?.user?.fullName || '—'
                        : user?.role === 'TRANSFERENCISTA'
                          ? giro.createdBy?.fullName || '—'
                          : giro.minorista?.user?.fullName || giro.createdBy?.fullName || '—'
                    return (
                      <tr
                        key={giro.id}
                        className={`border-b cursor-pointer transition-colors ${
                          giro.status === 'DEVUELTO'
                            ? 'bg-[linear-gradient(to_right,#510200,#f80000)] text-white hover:opacity-90'
                            : 'hover:bg-muted/30'
                        }`}
                        onClick={() => handleGiroClick(giro)}
                      >
                        {user?.role !== 'MINORISTA' && (
                          <td className="px-3 py-2 truncate text-sm w-28">
                            <div
                              className={`font-medium truncate ${giro.status === 'DEVUELTO' ? 'text-white' : 'text-foreground'}`}
                            >
                              {userName}
                            </div>
                          </td>
                        )}
                        <td className="px-3 py-2 text-right whitespace-nowrap font-semibold w-24">
                          {copAmount > 0 ? formatGiroCurrency(copAmount, 'COP') : '—'}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap font-semibold w-20">
                          {giro.amountBs > 0
                            ? giro.amountBs.toLocaleString('es-VE', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })
                            : '—'}
                        </td>
                        <td className="px-3 py-2 truncate w-32">
                          <div className="text-xs truncate" title={giro.bankName}>
                            {giro.bankName}
                          </div>
                        </td>
                        <td className="px-3 py-2 w-20">
                          <div className="flex justify-center">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${statusBadge.className}`}
                            >
                              {statusBadge.label}
                            </span>
                          </div>
                        </td>
                        {/* <td className="px-3 py-2 w-24">
                          <div className="flex justify-center">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${executionTypeBadge.className}`}
                            >
                              {executionTypeBadge.label}
                            </span>
                          </div>
                        </td> */}
                        <td className="px-3 py-2 w-16">
                          <div className="flex justify-center">
                            {(giro.status === 'COMPLETADO' ||
                              user?.role === 'SUPER_ADMIN' ||
                              user?.role === 'ADMIN') && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedGiroForPrint(giro.id)
                                  setShowPrintModal(true)
                                }}
                                className="p-1 hover:bg-blue-100 dark:hover:bg-blue-900 rounded transition-colors"
                                title="Imprimir"
                              >
                                <Printer className="h-4 w-4 text-blue-600" />
                              </button>
                            )}
                            {(user?.role === 'SUPER_ADMIN' ||
                              user?.role === 'ADMIN' ||
                              user?.role === 'TRANSFERENCISTA') &&
                              (giro.status === 'ASIGNADO' || giro.status === 'PROCESANDO') && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setSelectedGiroForReassign(giro)
                                    setReassignModalOpen(true)
                                  }}
                                  className="p-1 hover:bg-orange-100 dark:hover:bg-orange-900 rounded transition-colors ml-1"
                                  title="Reasignar Giro"
                                >
                                  <svg
                                    xmlns="http://www.w3.org/2000/svg"
                                    width="16"
                                    height="16"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="text-orange-600"
                                  >
                                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                                    <circle cx="9" cy="7" r="4" />
                                    <line x1="19" y1="8" x2="19" y2="14" />
                                    <line x1="22" y1="11" x2="16" y2="11" />
                                  </svg>
                                </button>
                              )}

                            {/* Actions for Electronic Invoicing Factus */}
                            {(user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN') &&
                              giro.status === 'COMPLETADO' && (
                                <div className="flex gap-1 items-center ml-1">
                                  {!giro.isFacturado ? (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        setGiroToFacturar(giro)
                                        setShowFacturaDialog(true)
                                      }}
                                      className="p-1 hover:bg-green-100 dark:hover:bg-green-900 rounded transition-colors"
                                      title="Emitir Factura POS"
                                      disabled={facturarGiroMutation.isPending && giroToFacturar?.id === giro.id}
                                    >
                                      <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        width="16"
                                        height="16"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        className="text-green-600"
                                      >
                                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                        <polyline points="14 2 14 8 20 8" />
                                        <line x1="16" y1="13" x2="8" y2="13" />
                                        <line x1="16" y1="17" x2="8" y2="17" />
                                        <polyline points="10 9 9 9 8 9" />
                                      </svg>
                                    </button>
                                  ) : (
                                    <>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          setSelectedGiroForFacturaPrint(giro.id)
                                          setShowPrintFacturaModal(true)
                                        }}
                                        className="p-1 hover:bg-green-100 dark:hover:bg-green-900 rounded transition-colors"
                                        title="Tirilla POS"
                                      >
                                        <svg
                                          xmlns="http://www.w3.org/2000/svg"
                                          width="16"
                                          height="16"
                                          viewBox="0 0 24 24"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="2"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          className="text-green-600"
                                        >
                                          <path d="M6 14h12V6a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v8zm8-10v2M10 4v2" />
                                          <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                                          <path d="M6 14h12v6a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-6z" />
                                        </svg>
                                      </button>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          handleDownloadPdf(giro)
                                        }}
                                        className="p-1 hover:bg-red-100 dark:hover:bg-red-900 rounded transition-colors"
                                        title="Descargar PDF Factura"
                                        disabled={downloadPdfMutation.isPending}
                                      >
                                        <svg
                                          xmlns="http://www.w3.org/2000/svg"
                                          width="16"
                                          height="16"
                                          viewBox="0 0 24 24"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="2"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          className="text-red-500"
                                        >
                                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                          <polyline points="14 2 14 8 20 8" />
                                          <path d="M9 15h6" />
                                          <path d="M12 18v-6" />
                                        </svg>
                                      </button>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          handleDownloadXml(giro)
                                        }}
                                        className="p-1 hover:bg-orange-100 dark:hover:bg-orange-900 rounded transition-colors"
                                        title="Descargar XML Factura"
                                        disabled={downloadXmlMutation.isPending}
                                      >
                                        <svg
                                          xmlns="http://www.w3.org/2000/svg"
                                          width="16"
                                          height="16"
                                          viewBox="0 0 24 24"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="2"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          className="text-orange-500"
                                        >
                                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                          <polyline points="14 2 14 8 20 8" />
                                          <line x1="16" y1="13" x2="8" y2="13" />
                                          <line x1="16" y1="17" x2="8" y2="17" />
                                          <polyline points="10 9 9 9 8 9" />
                                        </svg>
                                      </button>
                                    </>
                                  )}
                                </div>
                              )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile: Compact Cards */}
          <div className="md:hidden space-y-2">
            {paginatedGiros.map((giro) => {
              const statusBadge = getGiroStatusBadge(giro.status)
              const executionTypeBadge = getExecutionTypeBadge(giro.executionType)
              const copAmount = giro.currencyInput === 'COP' ? giro.amountInput : 0
              const userName =
                filterUserType === 'TRANSFERENCISTA'
                  ? giro.transferencista?.user?.fullName || '—'
                  : user?.role === 'TRANSFERENCISTA'
                    ? giro.createdBy?.fullName || '—'
                    : giro.minorista?.user?.fullName || giro.createdBy?.fullName || '—'
              return (
                <div
                  key={giro.id}
                  className={`border rounded p-3 cursor-pointer transition-colors ${
                    giro.status === 'DEVUELTO'
                      ? 'bg-[linear-gradient(to_right,#510200,#f80000)] text-white hover:opacity-90'
                      : 'bg-card hover:bg-muted/50'
                  }`}
                  onClick={() => handleGiroClick(giro)}
                >
                  <div className={`grid ${user?.role === 'MINORISTA' ? 'grid-cols-2' : 'grid-cols-2'} gap-2 text-xs`}>
                    {user?.role !== 'MINORISTA' && (
                      <div>
                        <p
                          className={`font-semibold ${giro.status === 'DEVUELTO' ? 'text-white/80' : 'text-muted-foreground'}`}
                        >
                          {filterUserType === 'TRANSFERENCISTA' ? 'Trasferencista' : 'Minorista'}
                        </p>
                        <p className={`font-medium truncate ${giro.status === 'DEVUELTO' ? 'text-white' : ''}`}>
                          {userName}
                        </p>
                      </div>
                    )}
                    <div className={user?.role === 'MINORISTA' ? 'col-span-1' : ''}>
                      <p
                        className={`font-semibold ${giro.status === 'DEVUELTO' ? 'text-white/80' : 'text-muted-foreground'}`}
                      >
                        COP
                      </p>
                      <p className={`font-semibold ${giro.status === 'DEVUELTO' ? 'text-white' : ''}`}>
                        {copAmount > 0 ? formatGiroCurrency(copAmount, 'COP') : '—'}
                      </p>
                    </div>
                    <div>
                      <p
                        className={`font-semibold ${giro.status === 'DEVUELTO' ? 'text-white/80' : 'text-muted-foreground'}`}
                      >
                        Bs
                      </p>
                      <p className={`font-semibold ${giro.status === 'DEVUELTO' ? 'text-white' : ''}`}>
                        {giro.amountBs > 0 ? giro.amountBs.toLocaleString('es-VE') : '—'}
                      </p>
                    </div>
                    <div>
                      <p
                        className={`font-semibold ${giro.status === 'DEVUELTO' ? 'text-white/80' : 'text-muted-foreground'}`}
                      >
                        Banco
                      </p>
                      <p className={`truncate text-xs ${giro.status === 'DEVUELTO' ? 'text-white' : ''}`}>
                        {giro.bankName}
                      </p>
                    </div>
                    <div>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${statusBadge.className}`}
                      >
                        {statusBadge.label}
                      </span>
                    </div>
                    <div className="text-right">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${executionTypeBadge.className}`}
                      >
                        {executionTypeBadge.label}
                      </span>
                    </div>
                  </div>

                  {/* Mobile Actions */}
                  <div className="mt-3 pt-3 border-t flex justify-end gap-3">
                    {(user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN' || user?.role === 'TRANSFERENCISTA') &&
                      (giro.status === 'ASIGNADO' || giro.status === 'PROCESANDO') && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            setSelectedGiroForReassign(giro)
                            setReassignModalOpen(true)
                          }}
                          className="h-8 px-2 text-orange-600 hover:text-orange-700 hover:bg-orange-50 dark:text-orange-400 dark:hover:bg-orange-900/30"
                          title="Reasignar Giro"
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="mr-1.5"
                          >
                            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                            <circle cx="9" cy="7" r="4" />
                            <line x1="19" y1="8" x2="19" y2="14" />
                            <line x1="22" y1="11" x2="16" y2="11" />
                          </svg>
                          <span className="text-xs font-medium">Reasignar</span>
                        </Button>
                      )}

                    {/* FACTURAR MOBILE ACTIONS  */}
                    {(user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN') && giro.status === 'COMPLETADO' && (
                      <div className="flex gap-2 items-center w-full justify-end">
                        {!giro.isFacturado ? (
                          <Button
                            variant="default"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              setGiroToFacturar(giro)
                              setShowFacturaDialog(true)
                            }}
                            className="bg-green-600 hover:bg-green-700 text-white h-8 px-3 ml-auto"
                            disabled={facturarGiroMutation.isPending && giroToFacturar?.id === giro.id}
                          >
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="mr-1.5"
                            >
                              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                              <polyline points="14 2 14 8 20 8" />
                              <line x1="16" y1="13" x2="8" y2="13" />
                              <line x1="16" y1="17" x2="8" y2="17" />
                              <polyline points="10 9 9 9 8 9" />
                            </svg>
                            Facturar
                          </Button>
                        ) : (
                          <div className="flex gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation()
                                setSelectedGiroForFacturaPrint(giro.id)
                                setShowPrintFacturaModal(true)
                              }}
                              className="h-8 px-2 border-green-200 text-green-700 hover:bg-green-50"
                            >
                              Tirilla POS
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleDownloadPdf(giro)
                              }}
                              className="h-8 px-2 border-red-200 text-red-600 hover:bg-red-50"
                              disabled={downloadPdfMutation.isPending}
                            >
                              PDF
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleDownloadXml(giro)
                              }}
                              className="h-8 px-2 border-orange-200 text-orange-600 hover:bg-orange-50"
                              disabled={downloadXmlMutation.isPending}
                            >
                              XML
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Compact Summary Footer */}
          <div
            className="mt-3 rounded border text-white text-xs md:text-base"
            style={{ background: 'linear-gradient(to right, #136BBC, #274565)', borderColor: '#136BBC' }}
          >
            <div className="p-3 flex justify-between items-center gap-4">
              <div>
                <span className="font-semibold md:text-lg">{totals.count}</span>
                <span className="ml-1">giro{totals.count !== 1 ? 's' : ''}</span>
              </div>
              <div className="text-right">
                <span className="font-semibold">COP: </span>
                <span className="font-mono md:text-lg">{formatGiroCurrency(totals.cop, 'COP')}</span>
              </div>
              <div className="text-right">
                <span className="font-semibold">Bs: </span>
                <span className="font-mono md:text-lg">{totals.bs.toLocaleString('es-VE')}</span>
              </div>
            </div>

            {/* Additional info when viewing completed giros - only for Admin/SuperAdmin */}
            {/* Additional info */}
            {/* Additional info when viewing completed or all giros - only for Admin/SuperAdmin */}
            {(((filterStatus === 'COMPLETADO' || filterStatus === 'ALL') &&
              (user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN')) ||
              user?.role === 'MINORISTA') && (
              <div className="border-t border-white border-opacity-30 px-3 py-2">
                {user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN' ? (
                  // ADMIN & SUPER_ADMIN View
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    {/* Minorista Profit - Hide if filtering only system traffic (COMPLETADO) */}
                    {filterStatus === 'ALL' && (
                      <div className="text-left">
                        <p className="text-xs opacity-80">Ganancia Minoristas</p>
                        <p className="font-semibold">{formatGiroCurrency(totals.minoristaProfit, 'COP')}</p>
                      </div>
                    )}

                    <div className="text-left">
                      <p className="text-xs opacity-80">Comisión Banco</p>
                      <p className="font-semibold">{formatGiroCurrency(totals.bankCommission, 'VES')}</p>
                    </div>

                    {user?.role === 'SUPER_ADMIN' && (
                      <div className="text-left">
                        <p className="text-xs opacity-80">Ganancia del Sitio</p>
                        <p className="font-semibold">{formatGiroCurrency(totals.systemProfit, 'COP')}</p>
                      </div>
                    )}

                    {/* Total Profit - Show if viewing all traffic */}
                    {filterStatus === 'ALL' && user?.role === 'SUPER_ADMIN' && (
                      <div className="text-left">
                        <p className="text-xs opacity-80">Total Ganancias</p>
                        <p className="font-semibold">
                          {formatGiroCurrency(totals.minoristaProfit + totals.systemProfit, 'COP')}
                        </p>
                      </div>
                    )}
                  </div>
                ) : user?.role === 'MINORISTA' && minoristaBalanceData ? (
                  // MINORISTA: Deuda Actual, Crédito Asignado
                  <div className="grid grid-cols-3 gap-4">
                    <div className="text-left">
                      <p className="text-xs opacity-80">Total Ganancia</p>
                      <p className="font-semibold">{formatGiroCurrency(totals.minoristaProfit, 'COP')}</p>
                    </div>
                    <div className="text-left">
                      <p className="text-xs opacity-80">Deuda Actual</p>
                      <p className="font-semibold text-red-100">
                        {formatGiroCurrency(
                          Math.max(
                            0,
                            minoristaBalanceData.creditLimit -
                              (minoristaBalanceData.availableCredit + (minoristaBalanceData.creditBalance || 0))
                          ),
                          'COP'
                        )}
                      </p>
                    </div>
                    <div className="text-left">
                      <p className="text-xs opacity-80">Crédito Asignado</p>
                      <p className="font-semibold">{formatGiroCurrency(minoristaBalanceData.creditLimit, 'COP')}</p>
                    </div>
                  </div>
                ) : (
                  // Default fallback for Minorista if data not loaded
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <div className="text-left">
                      <p className="text-xs opacity-80">Total Ganancia</p>
                      <p className="font-semibold">{formatGiroCurrency(totals.minoristaProfit, 'COP')}</p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Pagination Controls */}
          <div className="flex items-center justify-between border-t pt-4 mt-4">
            <div className="text-sm text-muted-foreground">
              Página {page} de {totalPages || 1} • Total: {totals.count}
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage(Math.max(1, page - 1))}
                disabled={page === 1 || isLoading}
              >
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage(Math.min(totalPages, page + 1))}
                disabled={page >= totalPages || isLoading}
              >
                Siguiente
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Custom Date Range Modal */}
      {customDateModalOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setCustomDateModalOpen(false)
            }
          }}
        >
          <Card className="w-full max-w-sm">
            <div className="p-6 space-y-4">
              <h2 className="text-lg font-semibold">Rango de Fechas Personalizado</h2>
              <div className="space-y-2">
                <label className="text-xs font-semibold">Desde</label>
                <Input
                  type="date"
                  value={customDateRange.from}
                  onChange={(e) => setCustomDateRange({ ...customDateRange, from: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs font-semibold">Hasta</label>
                <Input
                  type="date"
                  value={customDateRange.to}
                  onChange={(e) => setCustomDateRange({ ...customDateRange, to: e.target.value })}
                />
              </div>
              <div className="flex gap-2 pt-4">
                <Button
                  onClick={() => {
                    setFilterDate('CUSTOM')
                    setCustomDateModalOpen(false)
                  }}
                  className="flex-1"
                  size="sm"
                >
                  Aplicar
                </Button>
                <Button onClick={() => setCustomDateModalOpen(false)} variant="outline" className="flex-1" size="sm">
                  Cancelar
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Giro Detail Sheet */}
      {selectedGiroId && (
        <GiroDetailSheet
          open={detailSheetOpen}
          onOpenChange={setDetailSheetOpen}
          giroId={selectedGiroId}
          initialStatus={selectedGiroStatus}
          onUpdate={() => {}}
        />
      )}

      {/* Print Modal */}
      {selectedGiroForPrint && (
        <PrintTicketModal
          giroId={selectedGiroForPrint}
          open={showPrintModal}
          onOpenChange={(open) => {
            setShowPrintModal(open)
          }}
        />
      )}

      {/* Print Factura POS Modal */}
      {selectedGiroForFacturaPrint && (
        <PrintFacturaModal
          giroId={selectedGiroForFacturaPrint}
          open={showPrintFacturaModal}
          onOpenChange={(open) => {
            setShowPrintFacturaModal(open)
          }}
        />
      )}

      {/* Facturar Modal using dedicated component */}
      {showFacturaDialog && giroToFacturar && (
        <FacturarGiroDialog
          giro={giroToFacturar}
          isOpen={showFacturaDialog}
          onClose={() => setShowFacturaDialog(false)}
          onFacturar={handleFacturar}
          isPending={facturarGiroMutation.isPending}
        />
      )}

      <ReassignGiroModal
        giro={selectedGiroForReassign}
        open={reassignModalOpen}
        onOpenChange={setReassignModalOpen}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ['giros', 'list'] })
          queryClient.invalidateQueries({ queryKey: ['giros', 'totals'] })
        }}
      />
    </div>
  )
}
