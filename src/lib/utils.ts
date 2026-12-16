import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatDate(iso: string) {
  // Posts carry a time and show the day it was in New York, as WordPress did; a bare date is already the right day
  const timeZone = iso.includes('T') ? 'America/New_York' : 'UTC'
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone })
}
