import type { Frame, Vehicle } from './model.ts'
export function classify(last: number, seq: number) {
  if (seq === last) return 'duplicate'
  if (seq < last) return 'old'
  if (seq > last + 1) return 'gap'
  return 'next'
}
export function empty() {
  return {
    epoch: '',
    last: 0,
    vehicles: new Map<string, Vehicle>(),
    duplicate: 0,
    old: 0,
    gaps: 0,
    replayed: 0,
  }
}
export function merge(s: ReturnType<typeof empty>, frame: Frame) {
  if (frame.type === 'snapshot') {
    s.epoch = frame.epoch
    s.last = frame.last
    s.vehicles = new Map(frame.vehicles.map((v) => [v.id, v]))
    return true
  }
  if (s.epoch !== frame.epoch) return false
  for (const event of frame.events) {
    const key = classify(s.last, event.seq)
    if (key === 'gap') {
      s.gaps++
      return false
    }
    if (key !== 'next') {
      s[key]++
      continue
    }
    s.last = event.seq
    s.vehicles.set(event.vehicle.id, event.vehicle)
    if (frame.type === 'replay') s.replayed++
  }
  if (frame.last > s.last) {
    s.gaps++
    return false
  }
  return true
}
