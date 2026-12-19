import { memo, useRef, useState } from 'react'
import { Crosshair, Minus, Plus } from 'lucide-react'
import { states, type Vehicle } from '../shared/model'

// 서울의 강과 주요 도로 형태를 단순화한 가상 관제도. 같은 좌표계를 단말과 공유합니다.
const river =
  'M-70 58 C95 89 164 225 285 237 S438 290 516 267 S597 192 708 205 S824 241 868 184 S924 53 1030 89'
const roads = [
  'M-30 126 L70 148 120 220 281 274 354 256 420 199 486 190 514 128 712 117 849 153 972 196',
  'M67 -30 L177 145 272 184 350 177 434 155 557 149 664 174 712 218 862 322 990 341',
  'M-12 380 L139 320 229 310 361 347 421 336 546 303 617 334 682 339 799 297 999 292',
  'M-74 220 L46 203 157 243 260 353 290 490',
  'M116 480 L238 345 271 238 261 168 312 100 300 -15',
  'M915 -30 L825 110 807 198 753 307 814 490',
  'M775 -22 L713 100 683 197 639 281 694 432 759 490',
  'M-62 39 L126 35 241 97 400 108 495 104 582 84 775 86 970 54',
  'M-35 407 L96 413 235 388 315 426 449 385 576 421 810 407 1000 369',
  'M389 493 L399 355 434 277 473 181 464 100 402 -21',
  'M518 482 L494 410 517 265 536 164 560 107 539 -28',
  'M616 492 L568 325 597 230 622 149 679 57 667 -14',
  'M320 490 L284 376 368 268 382 189 364 139 398 60 444 -20',
  'M849 485 L923 358 853 281 900 152 999 130',
  'M-19 326 L99 282 173 187 196 87 279 -16',
  'M41 477 L112 362 49 266 62 163 -20 132',
  'M659 483 L738 390 840 367 942 265',
  'M200 490 L142 368 151 297 199 240 280 169 350 172 404 124 503 125 618 104 779 142 983 99',
]
const districts = [
  [100, 183, '강서구'],
  [280, 133, '마포구'],
  [466, 64, '종로구'],
  [458, 146, '서울'],
  [420, 235, '용산구'],
  [614, 137, '성동구'],
  [770, 157, '광진구'],
  [901, 245, '강동구'],
  [818, 373, '송파구'],
  [669, 374, '강남구'],
  [530, 402, '서초구'],
  [389, 367, '동작구'],
  [199, 299, '영등포구'],
  [110, 430, '구로구'],
  [91, 44, '김포'],
  [705, 48, '중랑구'],
] as const
const parks = [
  'M0 30L90 39 110 70 90 87 61 76 47 98 0 90Z',
  'M182 0L191 42 243 68 253 47 290 70 292 33 319 5 319 0Z',
  'M300 0L315 43 363 66 407 39 389 17 426 0Z',
  'M460 0L485 48 517 43 536 0Z',
  'M542 0L576 46 609 69 625 41 675 25 655 0Z',
  'M814 0L800 65 850 84 885 53 914 0Z',
  'M947 113L914 152 944 173 982 167 980 97Z',
  'M932 329L877 360 870 406 811 457 960 476Z',
  'M775 286L802 277 814 291 791 305Z',
  'M644 145L666 155 671 182 640 183 622 167Z',
  'M543 468L571 430 610 399 597 377 628 359 637 385 675 410 663 439 677 467Z',
  'M250 484L274 432 332 397 360 403 386 377 420 404 452 392 484 443 528 461Z',
  'M141 354L158 382 136 402 91 383Z',
  'M0 413L25 400 72 453 107 470 0 465Z',
  'M0 298L31 239 56 236 74 279 55 310 21 333Z',
  'M481 174L497 151 519 167 516 180 491 191Z',
  'M313 192L350 181 325 209 287 220 242 196 272 181Z',
  'M238 313L255 289 290 307 269 321Z',
  'M436 333L471 308 479 325 462 345Z',
  'M320 76L338 95 370 76 352 61Z',
]
const grid = Array.from({ length: 40 }, (_, i) => {
  const x = (i % 8) * 130 - 50,
    y = Math.floor(i / 8) * 125 - 45,
    angle = [-21, 16, 31, -9, 3, -25, 12, 35][(i * 3 + Math.floor(i / 8)) % 8]
  return (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
      <rect width="131" height="126" fill={`url(#grid${angle})`} />
    </g>
  )
})
const ground = (
  <svg className="ground" viewBox="0 0 960 462" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      {[-21, 16, 31, -9, 3, -25, 12, 35].map((a) => (
        <pattern
          id={`grid${a}`}
          key={a}
          width="75"
          height="58"
          patternUnits="userSpaceOnUse"
          patternTransform={`rotate(${a})`}
        >
          <rect width="75" height="58" fill="#ebedf2" />
          <path
            d="M0 0H75V58H0ZM0 29H75M36 0V58M18 0V29M54 29V58M0 14H36M36 45H75"
            stroke="#fff"
            strokeWidth="1.8"
            fill="none"
          />
          <path d="M4 5h11v6H4zM23 17h9v8h-9zM40 5h29v7H40zM4 33h16v15H4zM58 32h12v9H58z" fill="#e2e6ec" />
        </pattern>
      ))}
    </defs>
    {grid}
    <g fill="#cfe6d5">
      {parks.map((d) => (
        <path key={d} d={d} />
      ))}
    </g>
    <g fill="none" strokeLinejoin="round">
      <path
        d="M135 470L209 341 216 275 208 215M690 -30L644 75 666 185 667 210M787 480L725 352 754 213"
        stroke="#b1d9f7"
        strokeWidth="8"
      />
      <path d={river} stroke="#c2e2cd" strokeWidth="49" />
      <path d={river} stroke="#fff" strokeWidth="42" />
      <path d={river} stroke="#abd7fb" strokeWidth="33" />
      <path
        d="M-10 44C135 83 133 180 275 208 S426 263 493 242 S581 161 700 177 S839 205 870 135 S949 43 1000 62"
        stroke="#fff"
        strokeWidth="4"
      />
      {roads.map((d, i) => (
        <g key={d}>
          <path d={d} stroke="#d5dce4" strokeWidth={i % 3 === 0 ? 7 : 5} />
          <path d={d} stroke="#fff" strokeWidth={i % 3 === 0 ? 5.5 : 3.6} />
        </g>
      ))}
    </g>
    <g fill="#737f8b" textAnchor="middle">
      {districts.map(([x, y, name]) => (
        <text
          key={name}
          x={x}
          y={y}
          fontSize={name === '서울' ? 24 : 15}
          fontWeight={name === '서울' ? 800 : 600}
        >
          {name}
        </text>
      ))}
    </g>
    <text x="316" y="251" transform="rotate(12 316 251)" fill="#3976a8" fontSize="14" fontWeight="600">
      한 강
    </text>
  </svg>
)
export const FleetMap = memo(function FleetMap({
  list,
  selected,
  choose,
}: {
  list: Vehicle[]
  selected: string
  choose: (id: string) => void
}) {
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState([0, 0])
  const drag = useRef<number[]>([])
  function scale(z: number) {
    setZoom(z)
    setPan([0, 0])
  }
  return (
    <div
      className="map"
      style={{ touchAction: zoom > 1 ? 'none' : 'pan-y' }}
      onPointerDown={(e) => {
        if (zoom === 1 || (e.target instanceof Element && e.target.closest('button'))) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = [e.clientX, e.clientY, ...pan]
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId) || !drag.current.length) return
        const [x, y, px, py] = drag.current
        const clamp = (n: number, w: number) =>
          Math.max((-w * (zoom - 1)) / 2, Math.min(n, (w * (zoom - 1)) / 2))
        setPan([
          clamp(px + e.clientX - x, e.currentTarget.clientWidth),
          clamp(py + e.clientY - y, e.currentTarget.clientHeight),
        ])
      }}
      onPointerUp={() => {
        drag.current = []
      }}
    >
      <div
        className="maplayer"
        style={{
          width: `${zoom * 100}%`,
          height: `${zoom * 100}%`,
          left: `calc(${(1 - zoom) * 50}% + ${pan[0]}px)`,
          top: `calc(${(1 - zoom) * 50}% + ${pan[1]}px)`,
        }}
      >
        {ground}
        {list.map((v) => (
          <button
            type="button"
            key={v.id}
            tabIndex={-1}
            data-state={v.state}
            data-edge={v.x < 250 ? 'left' : v.x > 710 ? 'right' : 'center'}
            data-below={v.y < 116}
            className={`marker ${v.id === selected ? 'selected' : ''}`}
            aria-label={`${v.id} · ${v.speed} km/h ${states[v.state]} 지도에서 선택`}
            aria-pressed={v.id === selected}
            style={{ left: `${v.x / 9.6}%`, top: `${v.y / 4.62}%` }}
            onClick={() => choose(v.id)}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 20 20"
              aria-hidden="true"
              style={{ transform: `rotate(${v.direction}deg)` }}
            >
              <path
                d="M10 2L17 18L10 14L3 18Z"
                fill="white"
                stroke="white"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
            <span>
              {v.id} · {v.speed} km/h
            </span>
          </button>
        ))}
      </div>
      <div className="zoom">
        <button type="button" aria-label="지도 확대" disabled={zoom >= 3} onClick={() => scale(zoom + 0.5)}>
          <Plus />
        </button>
        <button type="button" aria-label="지도 축소" disabled={zoom === 1} onClick={() => scale(zoom - 0.5)}>
          <Minus />
        </button>
        <button type="button" aria-label="지도 초기화" onClick={() => scale(1)}>
          <Crosshair />
        </button>
      </div>
      <small>서울권 가상 지도</small>
    </div>
  )
})
