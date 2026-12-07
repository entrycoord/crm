import { userDateFormat } from '@/utils/dateTime'
import { dayjs } from 'frappe-ui'

export type DashboardDateRange = string | [string, string] | [] | null

export function getLastXDays(range: number = 30): string | null {
  const today = new Date()
  const lastXDate = new Date(today)
  lastXDate.setDate(today.getDate() - range)

  return `${dayjs(lastXDate).format('YYYY-MM-DD')},${dayjs(today).format(
    'YYYY-MM-DD',
  )}`
}

export function parseDateRange(range: DashboardDateRange): [string, string] {
  if (!range) return ['', '']
  const dates = Array.isArray(range) ? range : range.split(',')
  return [dates[0] || '', dates[1] || '']
}

export function formatter(range: DashboardDateRange) {
  const [from, to] = parseDateRange(range)
  return `${formatRange(from)} to ${formatRange(to)}`
}

// The range dates are plain local dates; they follow the System Settings date format
export function formatRange(date: string) {
  return dayjs(date).format(userDateFormat())
}
