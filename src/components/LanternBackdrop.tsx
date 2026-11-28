import { memo } from 'react';

interface LanternSpec {
  id: string;
  left: string;
  top: string;
  width: number;
  height: number;
  opacity: number;
  durationSec: number;
  delaySec: number;
  rotateDeg: number;
}

const HERO_LANTERNS: LanternSpec[] = [
  { id: 'l1', left: '88%', top: '9%', width: 34, height: 44, opacity: 0.5, durationSec: 10, delaySec: 0, rotateDeg: -3 },
  { id: 'l2', left: '94%', top: '26%', width: 42, height: 54, opacity: 0.56, durationSec: 12, delaySec: -3, rotateDeg: 2.5 },
  { id: 'l3', left: '80%', top: '42%', width: 24, height: 31, opacity: 0.38, durationSec: 11, delaySec: -5, rotateDeg: -2 },
  { id: 'l4', left: '91%', top: '65%', width: 36, height: 46, opacity: 0.46, durationSec: 13, delaySec: -2, rotateDeg: 3.5 },
  { id: 'l5', left: '72%', top: '18%', width: 20, height: 26, opacity: 0.3, durationSec: 14, delaySec: -7, rotateDeg: 1.5 },
  { id: 'l6', left: '83%', top: '81%', width: 28, height: 36, opacity: 0.4, durationSec: 10.5, delaySec: -4, rotateDeg: -2.5 },
  { id: 'l7', left: '16%', top: '74%', width: 28, height: 36, opacity: 0.32, durationSec: 12, delaySec: -1, rotateDeg: 2.5 },
  { id: 'l8', left: '24%', top: '34%', width: 20, height: 26, opacity: 0.24, durationSec: 13.5, delaySec: -6, rotateDeg: -3 },
  { id: 'l9', left: '58%', top: '9%', width: 22, height: 28, opacity: 0.28, durationSec: 14, delaySec: -2, rotateDeg: -1.5 },
  { id: 'l10', left: '95%', top: '86%', width: 22, height: 28, opacity: 0.34, durationSec: 10, delaySec: -3.5, rotateDeg: -2.5 },
];

const DISTANT_SPARK_LANTERNS: Array<{
  id: string;
  left: string;
  top: string;
  size: number;
  opacity: number;
  delaySec: number;
}> = [
  { id: 's1', left: '72%', top: '7%', size: 5, opacity: 0.38, delaySec: -1 },
  { id: 's2', left: '79%', top: '24%', size: 6, opacity: 0.34, delaySec: -3 },
  { id: 's3', left: '86%', top: '34%', size: 4, opacity: 0.32, delaySec: -2 },
  { id: 's4', left: '66%', top: '31%', size: 4, opacity: 0.25, delaySec: -4 },
  { id: 's5', left: '76%', top: '56%', size: 6, opacity: 0.3, delaySec: -1.5 },
  { id: 's6', left: '90%', top: '49%', size: 5, opacity: 0.36, delaySec: -5 },
  { id: 's7', left: '96%', top: '16%', size: 5, opacity: 0.32, delaySec: -2.5 },
  { id: 's8', left: '52%', top: '14%', size: 4, opacity: 0.24, delaySec: -0.5 },
  { id: 's9', left: '34%', top: '12%', size: 4, opacity: 0.2, delaySec: -4.2 },
  { id: 's10', left: '12%', top: '33%', size: 5, opacity: 0.24, delaySec: -3.1 },
  { id: 's11', left: '18%', top: '62%', size: 4, opacity: 0.22, delaySec: -1.8 },
  { id: 's12', left: '88%', top: '91%', size: 5, opacity: 0.3, delaySec: -0.8 },
];

export function LanternIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="lanternIconGlow" cx="50%" cy="55%" r="55%">
          <stop offset="0%" stopColor="#FFFBEB" />
          <stop offset="42%" stopColor="#FDE68A" />
          <stop offset="82%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#B45309" />
        </radialGradient>
      </defs>
      <circle cx="14" cy="16" r="13" fill="#F59E0B" fillOpacity="0.18" />
      <path
        d="M8.5 7.5C8.5 6.4 10.9 5.5 14 5.5C17.1 5.5 19.5 6.4 19.5 7.5L21 21.5C21 23.2 17.9 24.5 14 24.5C10.1 24.5 7 23.2 7 21.5L8.5 7.5Z"
        fill="url(#lanternIconGlow)"
        stroke="#FCD34D"
        strokeOpacity="0.65"
        strokeWidth="0.9"
      />
      <ellipse cx="14" cy="23.4" rx="4.4" ry="1.2" fill="#78350F" fillOpacity="0.7" />
      <ellipse cx="14" cy="22.8" rx="1.7" ry="2.2" fill="#FFFBEB" />
      <path
        d="M11 6.2L10.2 23.5M17 6.2L17.8 23.5"
        stroke="#B45309"
        strokeOpacity="0.3"
        strokeWidth="0.7"
      />
    </svg>
  );
}

export const LanternBackdrop = memo(function LanternBackdrop() {
  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      {/* Nền bầu trời đêm chạng vạng xanh chàm sâu lắng */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, #050712 0%, #090C22 50%, #101230 100%)',
        }}
      />
      {/* Ánh sáng bokeh đèn lồng ấm khuếch tán mềm qua các lớp kính mờ */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 62% 50% at 86% 18%, rgba(251, 191, 36, 0.14) 0%, rgba(217, 119, 6, 0.05) 42%, transparent 74%), radial-gradient(ellipse 46% 40% at 52% 38%, rgba(245, 158, 11, 0.055) 0%, transparent 66%), radial-gradient(ellipse 50% 42% at 14% 82%, rgba(245, 158, 11, 0.085) 0%, transparent 66%), radial-gradient(ellipse 68% 52% at 36% 10%, rgba(99, 102, 241, 0.11) 0%, transparent 72%)',
        }}
      />

      {/* Các đèn lồng giấy thả trời phát sáng ấm */}
      {HERO_LANTERNS.map((item) => (
        <div
          key={item.id}
          className="lantern-float absolute"
          style={{
            left: item.left,
            top: item.top,
            width: `${item.width}px`,
            height: `${item.height}px`,
            opacity: item.opacity,
            animationDuration: `${item.durationSec}s`,
            animationDelay: `${item.delaySec}s`,
            ['--lantern-rot' as string]: `${item.rotateDeg}deg`,
          }}
        >
          <div
            className="absolute -inset-6 rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(251, 191, 36, 0.3) 0%, rgba(245, 158, 11, 0.09) 50%, transparent 74%)',
            }}
          />
          <svg viewBox="0 0 36 46" fill="none" className="relative h-full w-full">
            <defs>
              <radialGradient id={`lg_${item.id}`} cx="50%" cy="62%" r="60%">
                <stop offset="0%" stopColor="#FFFDF5" />
                <stop offset="35%" stopColor="#FDE68A" />
                <stop offset="76%" stopColor="#F59E0B" />
                <stop offset="100%" stopColor="#9A3412" />
              </radialGradient>
            </defs>
            <path
              d="M9 9C9 6.2 13 4.5 18 4.5C23 4.5 27 6.2 27 9L29.5 34.5C29.5 37.8 24.4 40 18 40C11.6 40 6.5 37.8 6.5 34.5L9 9Z"
              fill={`url(#lg_${item.id})`}
              stroke="#FDE68A"
              strokeOpacity="0.4"
              strokeWidth="0.8"
            />
            <path
              d="M13.5 5.4L12.3 38.5M22.5 5.4L23.7 38.5"
              stroke="#9A3412"
              strokeOpacity="0.25"
              strokeWidth="0.7"
            />
            <ellipse cx="18" cy="37.8" rx="6.5" ry="1.8" fill="#78350F" fillOpacity="0.7" />
            <ellipse cx="18" cy="36.2" rx="2.8" ry="3.6" fill="#FFFBEB" fillOpacity="0.95" />
          </svg>
        </div>
      ))}

      {/* Các đốm sáng đèn lồng xa tạo chiều sâu bầu trời */}
      {DISTANT_SPARK_LANTERNS.map((spark) => (
        <span
          key={spark.id}
          className="lantern-spark absolute rounded-[2px]"
          style={{
            left: spark.left,
            top: spark.top,
            width: `${spark.size}px`,
            height: `${Math.round(spark.size * 1.28)}px`,
            opacity: spark.opacity,
            animationDelay: `${spark.delaySec}s`,
            background:
              'radial-gradient(circle at 50% 62%, #FFFBEB 0%, #FCD34D 45%, #D97706 100%)',
            boxShadow: '0 0 12px 2px rgba(251, 191, 36, 0.34)',
          }}
        />
      ))}

      {/* Đường chân trời tĩnh lặng & ánh nước phản chiếu dịu ở đáy trang */}
      <div
        className="absolute inset-x-0 bottom-0 h-28"
        style={{
          background:
            'linear-gradient(to top, rgba(245, 158, 11, 0.06) 0%, rgba(16, 18, 48, 0.32) 55%, transparent 100%)',
        }}
      />
    </div>
  );
});
