import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useModuleQuery } from '@/hooks/useModuleQuery'
import { api } from '@/lib/api'

/** OPEN: el mes en curso. PENDING: ya terminó y falta cerrarlo. */
export type ClosingStatus = 'OPEN' | 'PENDING' | 'CLOSED'

export interface ClosingPeriod {
  period: string // AAAA-MM
  status: ClosingStatus
}

export interface ClosingRow {
  minoristaId: string
  minoristaName: string
  openingBalance: number
  recharges: number
  discounts: number
  profit: number
  refunds: number
  adjustments: number
  expectedBalance: number
  closingBalance: number
  difference: number
  matches: boolean
}

export interface ClosingDetail extends ClosingPeriod {
  canClose: boolean
  note?: string
  closedBy?: string
  closedAt?: string
  rows: ClosingRow[]
}

const KEY = 'monthly-closing'

export const useClosingPeriods = () =>
  useModuleQuery({
    queryKey: [KEY, 'periods'],
    queryFn: async () => (await api.get<{ periods: ClosingPeriod[] }>('/monthly-closing')).periods,
  })

export const useClosingDetail = (period: string | undefined) =>
  useModuleQuery({
    queryKey: [KEY, 'detail', period],
    queryFn: () => api.get<ClosingDetail>(`/monthly-closing/${period}`),
    enabled: !!period,
  })

export const useCloseMonth = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ period, note }: { period: string; note: string }) =>
      api.post<{ period: string }>(`/monthly-closing/${period}/close`, { note }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [KEY] }),
  })
}
