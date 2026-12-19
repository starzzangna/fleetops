export const states = { drive: '운행 중', idle: '대기 중', alert: '경보' }
export type State = keyof typeof states
export const kinds = { position: '위치 수신', change: '상태 변경', alert: '경보 발생', ack: '경보 확인' }
export type Kind = keyof typeof kinds
export type Vehicle = {
  id: string
  area: string
  from: string
  to: string
  x: number
  y: number
  direction: number
  speed: number
  fuel: number
  distance: number
  state: State
  reason: string
  alarm: number
  acknowledged: boolean
  at: number
  step: number
}
export type EventRow = { seq: number; kind: Kind; vehicle: Vehicle }
export type Totals = { drive: number; idle: number; alert: number; all: number }
export function count(list: Vehicle[]) {
  const counts: Totals = { drive: 0, idle: 0, alert: 0, all: list.length }
  for (const v of list) counts[v.state]++
  return counts
}
export type Frame = { epoch: string; last: number; trend: Totals[] } & (
  | { type: 'snapshot'; vehicles: Vehicle[] }
  | { type: 'batch' | 'replay'; events: EventRow[] }
)
export type HistoryRow = {
  seq: number
  id: string
  at: number
  kind: Kind
  x: number
  y: number
  speed: number
  fuel: number
  state: State
  previous: State | null
  reason: string
  operator: string | null
}
export const points = [
  [459, 193, '용산구', '마포', '성수'],
  [165, 168, '강서구', '김포', '마포'],
  [702, 134, '광진구', '성수', '구리'],
  [338, 96, '서대문구', '은평', '종로'],
  [570, 335, '서초구', '반포', '양재'],
  [845, 304, '송파구', '잠실', '하남'],
  [201, 385, '구로구', '구로', '금천'],
  [509, 85, '종로구', '광화문', '동대문'],
  [304, 316, '영등포구', '영등포', '신길'],
  [766, 415, '송파구', '문정', '가락'],
  [92, 277, '양천구', '신월', '목동'],
  [645, 240, '강남구', '압구정', '청담'],
  [298, 203, '마포구', '합정', '공덕'],
  [807, 74, '중랑구', '상봉', '구리'],
  [409, 416, '관악구', '신림', '봉천'],
  [582, 169, '성동구', '왕십리', '성수'],
  [75, 104, '강서구', '마곡', '가양'],
  [712, 307, '강남구', '역삼', '삼성'],
  [438, 318, '동작구', '상도', '흑석'],
  [902, 165, '강동구', '암사', '천호'],
  [643, 422, '강남구', '도곡', '수서'],
  [130, 338, '양천구', '신정', '구로'],
  [370, 167, '마포구', '공덕', '용산'],
  [243, 83, '은평구', '수색', '홍대'],
] as const
export function vehicleId(index: number) {
  return `FL-${1001 + index}`
}
export function nextVehicle(index: number, at: number, prev?: Vehicle, allowAlarm = true): Vehicle {
  const [cx, cy, area, from, to] = points[index % points.length]
  const step = (prev?.step ?? index * 13) + 1
  const phase = step % 48
  const sign = index % 2 === 0 ? 1 : -1
  const state: State =
    prev?.state === 'alert' && !prev.acknowledged
      ? 'alert'
      : prev?.state === 'alert'
        ? 'drive'
        : (prev ? allowAlarm && step % 83 === 0 : [2, 7, 17].includes(index))
          ? 'alert'
          : (step + index * 5) % 23 < 5
            ? 'idle'
            : 'drive'
  const reason = state === 'alert' ? (index % 2 === 0 ? '연료 부족' : '제한 속도 초과') : ''
  const low = reason === '연료 부족'
  const speed = state === 'idle' ? 0 : reason === '제한 속도 초과' ? 86 : 28 + ((step * 7 + index) % 34)
  const stopped = prev && !speed
  const offset = (phase < 24 ? phase - 12 : 36 - phase) * sign
  return {
    id: vehicleId(index),
    area,
    from,
    to,
    step,
    at,
    state,
    reason,
    acknowledged: false,
    alarm: prev?.state === 'alert' && state === 'alert' ? prev.alarm : 0,
    x: stopped ? prev.x : cx + offset * 2.1,
    y: stopped ? prev.y : cy - offset * 0.83,
    direction: sign * (phase < 24 ? 1 : -1) > 0 ? 68 : 248,
    speed,
    fuel: low ? 9 : 42 + ((((index * 19 + 33 - Math.floor(step / 15)) % 52) + 52) % 52),
    distance:
      Math.round(
        ((prev?.distance ?? 82 + index * 9.3) +
          (speed * Math.min(10_000, Math.max(0, at - (prev?.at ?? at)))) / 3600000) *
          1000,
      ) / 1000,
  }
}
