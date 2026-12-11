import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Shared utility for conditional Tailwind class merging.
 * Engineered for 'Titanium' UI responsiveness.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';
export const LOGO_URL = `${BASE_PATH}/assets/icon/app_icon.svg`;
