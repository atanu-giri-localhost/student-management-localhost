'use client';

import { useEffect, useRef } from 'react';
import { Chart } from 'chart.js/auto';

/**
 * Thin Chart.js wrapper. The chart is created on mount and destroyed on cleanup.
 *
 * @param {{ type?: string, data: object, options?: object, height?: number, ariaLabel?: string }} props
 */
export function ChartPanel({ type = 'bar', data, options = {}, height = 240, ariaLabel = 'Chart' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return undefined;
    const chart = new Chart(canvasRef.current, {
      type,
      data,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        ...options,
      },
    });
    return () => chart.destroy();
  }, [type, data, options]);

  return (
    <div style={{ height }} className="w-full">
      <canvas ref={canvasRef} role="img" aria-label={ariaLabel} />
    </div>
  );
}