import { supabase } from '../supabaseClient'

const HISTORY_KEY = 'dailyHistory'
const DRAFT_KEY = 'dailyDraft'
const SEEN_KEY = 'unlimitedSeen'

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage unavailable */ }
}

export async function fetchDaily() {
  const { data, error } = await supabase.rpc('get_daily')
  if (error) throw new Error(error.message)
  return { ...data, skewMs: new Date(data.server_now).getTime() - Date.now() }
}

export function dailyIsStale(daily) {
  return Date.now() + daily.skewMs >= new Date(daily.next_reset_at).getTime()
}

export function dailyLabel(daily) {
  return daily && daily.daily_number >= 1 ? `Daily #${daily.daily_number}` : 'Daily'
}

// Completed dailies, keyed by the server's game_date string
export function getHistory() { return readJSON(HISTORY_KEY, {}) }
export function getDailyResult(gameDate) { return getHistory()[gameDate] ?? null }
export function saveDailyResult(gameDate, result) {
  writeJSON(HISTORY_KEY, { ...getHistory(), [gameDate]: result })
}
export function getPlayedDailyIds() {
  return Object.values(getHistory()).map(r => r.profileId)
}

// In-progress daily guesses, so a refresh doesn't lose them
export function getDraft(gameDate) {
  const d = readJSON(DRAFT_KEY, null)
  return d && d.gameDate === gameDate ? d : null
}
export function saveDraft(gameDate, guesses) { writeJSON(DRAFT_KEY, { gameDate, guesses }) }
export function clearDraft() {
  try { localStorage.removeItem(DRAFT_KEY) } catch { /* ignore */ }
}

// Unlimited: profiles already shown
export function getSeenIds() { return readJSON(SEEN_KEY, []) }
export function addSeenId(id) {
  const seen = getSeenIds()
  if (!seen.includes(id)) writeJSON(SEEN_KEY, [...seen, id])
}
export function resetSeenIds() {
  try { localStorage.removeItem(SEEN_KEY) } catch { /* ignore */ }
}