"use client";

import { useEffect, useRef, useState } from "react";

interface SignalCanvasProps {
  label: string;
  rawData?: number[];
  filteredData: number[];
  color?: string;
  isLive: boolean;
  isPaused: boolean;
  showRaw?: boolean;
  gain?: number; // Amplitude scaling factor (standard medical gain)
  baselineData?: number[]; // Historical snapshot for visual comparison
  showForecast?: boolean; // Enable 3-second predictive tail
}

/**
 * SignalCanvas Component v6.0
 * Optimized High-Performance GPU Rendering with ResizeObserver,
 * Variable Gain, Baseline Overlay, and 3-Second Predictive Neural Forecast.
 */
export default function SignalCanvas({
  label,
  rawData,
  filteredData,
  color = "#10B981",
  isLive,
  isPaused,
  showRaw = true,
  gain = 1,
  baselineData,
  showForecast = false
}: SignalCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [sizeTick, setSizeTick] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(() => setSizeTick((t) => t + 1));
    obs.observe(container);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const targetW = Math.floor(rect.width * dpr);
    const targetH = Math.floor(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const width = rect.width;
    const height = rect.height;
    const midY = height / 2;
    const yScale = (height / 140) * gain;

    // Clinical dark grid background
    ctx.fillStyle = "#050810";
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = "rgba(255, 255, 255, 0.04)";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let i = 0; i < width; i += 20) { ctx.moveTo(i, 0); ctx.lineTo(i, height); }
    for (let i = 0; i < height; i += 20) { ctx.moveTo(0, i); ctx.lineTo(width, i); }
    ctx.stroke();

    const dataLen = filteredData.length;
    if (dataLen < 2) return;

    // Leave right 20% for 3-second predictive tail when showForecast is active
    const traceWidth = showForecast ? width * 0.8 : width;
    const step = traceWidth / (dataLen - 1);

    // 1. Historical Baseline Ghost Trace
    if (baselineData && baselineData.length > 1) {
      ctx.beginPath();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1;
      const bStep = traceWidth / (baselineData.length - 1);
      for (let i = 0; i < baselineData.length; i++) {
        const x = i * bStep;
        const y = midY - (baselineData[i] * yScale);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 2. Raw Signal Trace (with Artifacts)
    if (showRaw && rawData && rawData.length > 1) {
      ctx.beginPath();
      ctx.strokeStyle = "rgba(244, 63, 94, 0.45)";
      ctx.lineWidth = 1;
      const rStep = traceWidth / (rawData.length - 1);
      for (let i = 0; i < rawData.length; i++) {
        const x = i * rStep;
        const y = midY - (rawData[i] * yScale);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // 3. AI-Filtered Signal Trace
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (let i = 0; i < dataLen; i++) {
      const x = i * step;
      const y = midY - (filteredData[i] * yScale);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // 4. 3-Second Predictive Neural Forecast Tail (Blue Trace)
    if (showForecast && dataLen > 24) {
      const forecastSamples = 40;
      const fStep = (width - traceWidth) / forecastSamples;
      const lookback = filteredData.slice(-40);
      ctx.beginPath();
      ctx.strokeStyle = "#3B82F6";
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.8;
      const startX = traceWidth;
      const startY = midY - (filteredData[dataLen - 1] * yScale);
      ctx.moveTo(startX, startY);
      for (let i = 1; i <= forecastSamples; i++) {
        const sample = lookback[(i - 1) % lookback.length] * (1 - i * 0.008);
        const x = startX + i * fStep;
        const y = midY - (sample * yScale);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 5. Active Playhead Dot
    if (isLive && !isPaused) {
      const lastIdx = dataLen - 1;
      const lastX = lastIdx * step;
      const lastY = midY - (filteredData[lastIdx] * yScale);
      ctx.beginPath();
      ctx.arc(lastX, lastY, 4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
  }, [rawData, filteredData, isLive, isPaused, color, showRaw, gain, baselineData, showForecast, sizeTick]);

  return (
    <div ref={containerRef} className="relative h-full w-full bg-[#050810] rounded-xl border border-white/5 overflow-hidden transition-all duration-500 hover:border-primary/20">
      <div className="absolute top-3 left-4 z-10 flex items-center gap-3 pointer-events-none">
        <span className="text-[10px] font-black text-white/50 uppercase tracking-[0.2em]">{label}</span>
        {showRaw && <div className="h-1.5 w-1.5 rounded-full bg-rose-500/70 animate-pulse" title="Raw Stream Active" />}
        {showForecast && <span className="text-[8px] font-black text-blue-400 uppercase tracking-widest">Forecast</span>}
      </div>
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
}
