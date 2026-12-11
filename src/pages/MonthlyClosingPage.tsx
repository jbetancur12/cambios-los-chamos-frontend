import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Lock } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DeleteConfirmationModal } from '@/components/ui/DeleteConfirmationModal'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  useCloseMonth,
  useClosingDetail,
  useClosingPeriods,
  type ClosingDetail,
  type ClosingRow,
  type ClosingStatus,
} from '@/hooks/queries/useMonthlyClosingQueries'
import { formatCurrency } from '@/lib/formatCurrency'
import { cn } from '@/lib/utils'

const STATUS_LABELS: Record<ClosingStatus, string> = {
  OPEN: 'En curso',
  PENDING: 'Por cerrar',
  CLOSED: 'Cerrado',
}

const monthName = (period: string) => {
  const [year, month] = period.split('-').map(Number)
  const name = new Date(year, month - 1, 1).toLocaleDateString('es-CO', { month: 'long' })
  return `${name} de ${year}`
}

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' })

/** Positivo: saldo a favor. Negativo: deuda. */
function Balance({ value }: { value: number }) {
  return (
    <span
      className={cn('font-medium', value > 0 && 'text-green-600', value < 0 && 'text-red-600 dark:text-red-400')}
      title={value > 0 ? 'Saldo a favor' : value < 0 ? 'Deuda' : undefined}
    >
      {formatCurrency(value)}
    </span>
  )
}

function Movement({ value }: { value: number }) {
  return value === 0 ? <span className="text-muted-foreground">—</span> : <>{formatCurrency(value)}</>
}

function Result({ row }: { row: ClosingRow }) {
  if (row.matches) {
    return (
      <span className="inline-flex items-center gap-1 text-green-600">
        <CheckCircle2 className="h-4 w-4" /> Cuadra
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
      <AlertTriangle className="h-4 w-4" /> {formatCurrency(row.difference)}
    </span>
  )
}

function Summary({ rows }: { rows: ClosingRow[] }) {
  const matching = rows.filter((row) => row.matches).length
  const inFavor = rows.reduce((sum, row) => sum + Math.max(row.closingBalance, 0), 0)
  const debt = rows.reduce((sum, row) => sum + Math.max(-row.closingBalance, 0), 0)
  const items = [
    { label: 'Cuadran', value: `${matching} de ${rows.length}`, alert: matching < rows.length },
    { label: 'Total saldo a favor', value: formatCurrency(inFavor) },
    { label: 'Total deuda', value: formatCurrency(debt) },
  ]
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      {items.map((item) => (
        <Card key={item.label}>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">{item.label}</p>
            <p className={cn('text-xl font-bold', item.alert && 'text-red-600 dark:text-red-400')}>{item.value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

function ClosePanel({ detail, onClosing }: { detail: ClosingDetail; onClosing: () => void }) {
  const [note, setNote] = useState('')
  const [confirming, setConfirming] = useState(false)
  const closeMonth = useCloseMonth()
  const month = monthName(detail.period)
  const differences = detail.rows.filter((row) => !row.matches).length

  if (detail.status === 'CLOSED') {
    return (
      <Card>
        <CardContent className="p-4 space-y-1 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <Lock className="h-4 w-4" /> Cerrado por {detail.closedBy}
            {detail.closedAt && ` el ${formatDateTime(detail.closedAt)}`}
          </p>
          {detail.note && <p className="text-muted-foreground whitespace-pre-wrap">{detail.note}</p>}
        </CardContent>
      </Card>
    )
  }

  if (!detail.canClose) {
    return (
      <p className="text-sm text-muted-foreground">
        {detail.status === 'OPEN'
          ? 'El mes sigue en curso: los saldos cambian con cada movimiento. Se puede cerrar cuando termine.'
          : 'Primero hay que cerrar el mes anterior.'}
      </p>
    )
  }

  const confirm = () => {
    // Deja fijo este mes: al cerrarse ya no es el que se muestra por defecto
    onClosing()
    closeMonth.mutate(
      { period: detail.period, note },
      {
        onSuccess: () => toast.success(`Quedó cerrado ${month}`),
        onError: (error) => toast.error(error.message || 'No se pudo cerrar el mes'),
        onSettled: () => setConfirming(false),
      }
    )
  }

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="space-y-1">
          <Label htmlFor="closing-note">
            {differences > 0 ? 'Nota: explica los saldos que no cuadran' : 'Nota (opcional)'}
          </Label>
          <textarea
            id="closing-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={1000}
            rows={2}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
        <Button onClick={() => setConfirming(true)} disabled={differences > 0 && !note.trim()}>
          <Lock className="h-4 w-4 mr-2" /> Cerrar {month}
        </Button>
        <DeleteConfirmationModal
          open={confirming}
          onOpenChange={setConfirming}
          onConfirm={confirm}
          title={`¿Cerrar ${month}?`}
          description="Los movimientos de ese mes quedan bloqueados y el cierre no se puede deshacer. Las correcciones se hacen con un movimiento en el mes actual."
          confirmText="Cerrar mes"
          confirmVariant="default"
          loading={closeMonth.isPending}
        />
      </CardContent>
    </Card>
  )
}

function ClosingTable({ rows }: { rows: ClosingRow[] }) {
  // Primero lo que hay que revisar
  const sorted = [...rows].sort((a, b) => Number(a.matches) - Number(b.matches))
  return (
    <Card>
      <CardContent className="p-0 overflow-x-auto">
        <Table className="whitespace-nowrap">
          <TableHeader>
            <TableRow>
              <TableHead>Minorista</TableHead>
              <TableHead>Resultado</TableHead>
              <TableHead className="text-right">Saldo inicial</TableHead>
              <TableHead className="text-right">+ Abonos</TableHead>
              <TableHead className="text-right">− Giros</TableHead>
              <TableHead className="text-right">+ Ganancia</TableHead>
              <TableHead className="text-right">+ Devoluciones</TableHead>
              <TableHead className="text-right">± Ajustes</TableHead>
              <TableHead className="text-right">Saldo final</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((row) => (
              <TableRow key={row.minoristaId}>
                <TableCell className="font-medium">{row.minoristaName}</TableCell>
                <TableCell>
                  <Result row={row} />
                </TableCell>
                <TableCell className="text-right">
                  <Balance value={row.openingBalance} />
                </TableCell>
                {[row.recharges, row.discounts, row.profit, row.refunds, row.adjustments].map((value, index) => (
                  <TableCell key={index} className="text-right">
                    <Movement value={value} />
                  </TableCell>
                ))}
                <TableCell className="text-right">
                  <Balance value={row.closingBalance} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

export function MonthlyClosingPage() {
  const [selected, setSelected] = useState<string>()
  const periods = useClosingPeriods()
  // Por defecto, el mes más antiguo por cerrar; si no hay, el actual
  const pending = periods.data?.filter((p) => p.status === 'PENDING')
  const period = selected ?? pending?.[pending.length - 1]?.period ?? periods.data?.[0]?.period
  const detail = useClosingDetail(period)
  const error = periods.error || detail.error

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-foreground">Cierres mensuales</h1>
        <p className="text-sm text-muted-foreground">
          Saldo de cada minorista: en verde, a favor; en rojo y con signo menos, deuda.
        </p>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {periods.data?.map((p) => (
          <Button
            key={p.period}
            variant={p.period === period ? 'default' : 'outline'}
            onClick={() => setSelected(p.period)}
            className="shrink-0"
          >
            <span className="first-letter:uppercase">{monthName(p.period)}</span>
            <Badge variant="secondary" className="ml-2">
              {STATUS_LABELS[p.status]}
            </Badge>
          </Button>
        ))}
      </div>

      {error ? (
        <div className="space-y-2">
          <p className="text-sm text-red-600 dark:text-red-400">No se pudo cargar el cierre: {error.message}</p>
          <Button variant="outline" onClick={() => void (periods.error ? periods.refetch() : detail.refetch())}>
            Reintentar
          </Button>
        </div>
      ) : detail.data ? (
        <>
          <Summary rows={detail.data.rows} />
          <ClosePanel key={detail.data.period} detail={detail.data} onClosing={() => setSelected(period)} />
          <ClosingTable rows={detail.data.rows} />
        </>
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </div>
  )
}
