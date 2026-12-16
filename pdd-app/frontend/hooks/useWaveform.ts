"use client";

import { useState, useEffect, useRef } from "react";

export type ArtifactSeverity = 'low' | 'high' | 'none';

export interface DSPFilterConfig {
    lowPass: boolean;  // 35Hz suppression
    highPass: boolean; // 0.5Hz baseline wander suppression
    notch: boolean;    // 50/60Hz mains noise suppression
}

/**
 * useWaveform Hook v5.5
 * Generates Dual Streams: Raw Signal (with artifacts) and AI-Filtered Signal.
 * Supports DSP Filter Suite (Low-Pass, High-Pass, Notch), Sweep Speed, and Manual Stress Testing.
 */
export function useWaveform(
    channelCount: number,
    isLive: boolean,
    isPaused: boolean,
    manualArtifact?: { type: string, severity: ArtifactSeverity },
    sweepSpeed: 12.5 | 25 | 50 = 25,
    dspFilters: DSPFilterConfig = { lowPass: true, highPass: true, notch: true }
) {
  const [channels, setChannels] = useState<{raw: number[][], filtered: number[][]}>(() => ({
    raw: Array(channelCount).fill(null).map(() => Array(200).fill(0)),
    filtered: Array(channelCount).fill(null).map(() => Array(200).fill(0))
  }));

  const [artifactStatus, setArtifactStatus] = useState<{type: string, severity: ArtifactSeverity}>({
    type: 'Optimal',
    severity: 'none'
  });

  const frameRef = useRef<number>();
  const timeRef = useRef(0);
  const lastArtifactRef = useRef<string>('none:Optimal');

  // Ensure channel arrays resize cleanly if modality changes (e.g. ECG 12 <-> EEG 8)
  useEffect(() => {
    setChannels(prev => {
      if (prev.raw.length === channelCount) return prev;
      return {
        raw: Array(channelCount).fill(null).map((_, idx) => prev.raw[idx] || Array(200).fill(0)),
        filtered: Array(channelCount).fill(null).map((_, idx) => prev.filtered[idx] || Array(200).fill(0))
      };
    });
  }, [channelCount]);

  useEffect(() => {
    if (!isLive || isPaused) return;

    const update = () => {
      const speedFactor = sweepSpeed / 25;
      const deltaT = 0.02 * speedFactor;
      timeRef.current += deltaT;

      if (timeRef.current > 3600) timeRef.current = 0;
      const t = timeRef.current;

      const modality = channelCount === 8 ? 'EEG' : (channelCount === 12 ? 'ECG' : 'EMG');

      let currentArtifactType = 'Optimal';
      let currentSeverity: ArtifactSeverity = 'none';

      if (manualArtifact && manualArtifact.severity !== 'none') {
          currentArtifactType = manualArtifact.type;
          currentSeverity = manualArtifact.severity;
      }

      const artifactKey = `${currentSeverity}:${currentArtifactType}`;
      if (lastArtifactRef.current !== artifactKey) {
          lastArtifactRef.current = artifactKey;
          setArtifactStatus({ type: currentArtifactType, severity: currentSeverity });
      }

      setChannels(prev => {
        const nextRaw: number[][] = new Array(channelCount);
        const nextFiltered: number[][] = new Array(channelCount);

        for (let i = 0; i < channelCount; i++) {
          const prevRawChan = prev.raw[i] || Array(200).fill(0);
          const prevFiltChan = prev.filtered[i] || Array(200).fill(0);
          const rawChan = prevRawChan.slice(prevRawChan.length >= 200 ? 1 : 0);
          const filtChan = prevFiltChan.slice(prevFiltChan.length >= 200 ? 1 : 0);

          // --- 1. Base Signal Generation (lead-specific phase & polarity nuances) ---
          let cleanVal = 0;
          const leadScale = i === 3 ? -0.85 : (1 + ((i % 4) - 1.5) * 0.08); // aVR inverted

          if (modality === 'ECG') {
              const bpm = 72;
              const beatPeriod = 60 / bpm;
              const phase = t % beatPeriod;
              if (phase > 0.1 && phase < 0.2) cleanVal += 2.2 * Math.sin((phase - 0.1) * Math.PI / 0.1);
              if (phase > 0.3 && phase < 0.35) cleanVal -= 5 * Math.sin((phase - 0.3) * Math.PI / 0.05);
              else if (phase >= 0.35 && phase < 0.4) cleanVal += 40 * Math.sin((phase - 0.35) * Math.PI / 0.05);
              else if (phase >= 0.4 && phase < 0.45) cleanVal -= 8 * Math.sin((phase - 0.4) * Math.PI / 0.05);
              if (phase > 0.6 && phase < 0.8) cleanVal += 4.5 * Math.sin((phase - 0.6) * Math.PI / 0.2);
              cleanVal *= leadScale;
          } else if (modality === 'EEG') {
              const chPhase = i * 0.4;
              cleanVal = 8 * Math.sin(t * 10 * Math.PI + chPhase) + 4 * Math.sin(t * 24 * Math.PI + chPhase);
          } else if (modality === 'EMG') {
              cleanVal = (Math.random() - 0.5) * 18 * (1 + Math.sin(t * 2 + i * 0.3));
          }

          // --- 2. Add Realistic Noise / Stress-Test Artifacts to Raw ---
          let noise = (Math.random() - 0.5) * 2.2;
          const hfNoise = Math.sin(t * 150 + i) * (currentSeverity === 'high' ? 12 : 1.5);
          const bwNoise = Math.sin(t * 0.2 + i * 0.2) * (currentSeverity === 'high' ? 28 : 1.0);
          const mainsNoise = Math.sin(t * 100 * Math.PI) * (currentSeverity === 'high' ? 8 : 0.4);

          if (currentSeverity === 'low') noise += hfNoise * 5;
          else if (currentSeverity === 'high') noise += hfNoise * 10 + bwNoise + mainsNoise;

          const rawVal = cleanVal + noise;

          // --- 3. Neural DSP Filter Chain ---
          let filteredVal = rawVal;
          if (dspFilters.lowPass) filteredVal -= (hfNoise * 0.95);
          if (dspFilters.highPass) filteredVal -= (bwNoise * 0.98);
          if (dspFilters.notch) filteredVal -= (mainsNoise * 0.99);
          filteredVal = cleanVal + ((filteredVal - cleanVal) * 0.12);

          rawChan.push(rawVal);
          filtChan.push(filteredVal);

          nextRaw[i] = rawChan;
          nextFiltered[i] = filtChan;
        }

        return { raw: nextRaw, filtered: nextFiltered };
      });

      frameRef.current = requestAnimationFrame(update);
    };

    frameRef.current = requestAnimationFrame(update);
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [isLive, isPaused, channelCount, manualArtifact, sweepSpeed, dspFilters]);

  return { channels, artifactStatus };
}
