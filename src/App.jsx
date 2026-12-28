import { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabaseClient'
import LandingPage from './components/LandingPage'
import ProfileCard from './components/ProfileCard'
import RevealScreen from './components/RevealScreen'
import DailyConfirmModal from './components/DailyConfirmModal'
import { playToggleClick, startLoadingLoop, stopLoadingLoop } from './lib/uiSfx'
import { initMusic } from './lib/music'
import ProfileCardSkeleton from './components/ProfileCardSkeleton'
import MusicMenu from './components/MusicMenu'
import SubmitProfileForm from './components/SubmitProfileForm'
import PrivacyPolicy from './components/PrivacyPolicy'
import CookieBanner from './components/CookieBanner'
import CookiePreferencesModal from './components/CookiePreferencesModal'
import { hasConsentDecision, reapplyStoredConsent } from './lib/consent'
import { DEFAULT_FILTERS, getFilterData, getMatchingProfileIds } from './lib/filterData'
import {
  fetchDaily, dailyIsStale, dailyLabel,
  getDailyResult, saveDailyResult, getPlayedDailyIds,
  getDraft, saveDraft, clearDraft,
  getSeenIds, addSeenId, resetSeenIds,
} from './lib/daily'
import { trackStartGameClick, trackLevelStart, trackLevelEnd, trackPostScore } from './lib/analytics'

const CYCLE = [null, 'Admitted', 'Waitlisted', 'Rejected']

function scoreGuesses(schools, guesses) {
  let correct = 0
  for (const school of schools) {
    if (guesses[school.id] === school.outcome) correct++
  }
  return correct
}

// Fisher-Yates shuffle: returns a new array, doesn't mutate the original
function shuffleArray(array) {
  const result = [...array]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

export default function App() {
  const [mode, setMode]               = useState('landing') // 'landing' | 'daily' | 'unlimited'
  const [daily, setDaily]             = useState(null)
  const [dailyError, setDailyError]   = useState(null)
  const [dailyResult, setDailyResult] = useState(null)
  const [profile, setProfile]         = useState(null)
  const [loading, setLoading]         = useState(false)
  const [error, setError]             = useState(null)
  const [exhausted, setExhausted]     = useState(false)
  const [guesses, setGuesses]         = useState({})
  const [submitted, setSubmitted]     = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [guessMode, setGuessMode]     = useState(
    () => localStorage.getItem('guessMode') ?? 'drag'
  )
  const [profileStartTime, setProfileStartTime] = useState(null)
  const [roundElapsedMs, setRoundElapsedMs]     = useState(0)
  const [showSubmitForm, setShowSubmitForm]     = useState(false)
  const [showPrivacyPolicy, setShowPrivacyPolicy] = useState(false)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [showCookieBanner, setShowCookieBanner] = useState(() => !hasConsentDecision())
  const [showCookieSettings, setShowCookieSettings] = useState(false)
  // null while the filter dataset hasn't loaded/matched yet
  const [filteredIds, setFilteredIds] = useState(null)

  // The lock lifts once today's daily is done. If the daily itself fails to load,
  // Unlimited opens so the game isn't dead. For a future "straight to Unlimited"
  // tab, add the bypass here.
  const unlimitedUnlocked = Boolean(dailyResult) || Boolean(dailyError)

  useEffect(() => {
    let cancelled = false
    getFilterData().then(data => {
      if (!cancelled) setFilteredIds(getMatchingProfileIds(data, filters))
    })
    return () => { cancelled = true }
  }, [filters])

  const loadDaily = useCallback(async () => {
    setDailyError(null)
    try {
      const d = await fetchDaily()
      const saved = getDailyResult(d.game_date)
      setDaily(d)
      setDailyResult(saved && saved.profileId === d.profile.id ? saved : null)
    } catch (e) {
      setDailyError(e.message)
    }
  }, [])

  useEffect(() => { loadDaily() }, [loadDaily])

  // Refresh on tab focus if the day rolled over while the player was on the home screen
  useEffect(() => {
    function handleVisible() {
      if (document.visibilityState === 'visible' && mode === 'landing' && daily && dailyIsStale(daily)) {
        loadDaily()
      }
    }
    document.addEventListener('visibilitychange', handleVisible)
    return () => document.removeEventListener('visibilitychange', handleVisible)
  }, [mode, daily, loadDaily])

  // Save in-progress daily guesses so a refresh restores them
  useEffect(() => {
    if (mode === 'daily' && daily && !submitted && Object.keys(guesses).length > 0) {
      saveDraft(daily.game_date, guesses)
    }
  }, [guesses, mode, daily, submitted])

  const fetchUnlimitedProfile = useCallback(async (ignorePlayedDailies = false) => {
    setLoading(true)
    setError(null)
    setExhausted(false)
    setGuesses({})
    setSubmitted(false)

    let allIds = filteredIds
    if (!allIds) {
      const { data: idRows, error: idError } = await supabase.from('profiles').select('id')
      if (idError) { setError(idError.message); setLoading(false); return }
      allIds = idRows.map(r => r.id)
    }
    if (allIds.length === 0) {
      setError('No applicants match your filters. Go home and widen them.')
      setLoading(false)
      return
    }

    const excluded = new Set([...getSeenIds(), ...(ignorePlayedDailies ? [] : getPlayedDailyIds())])
    const pool = allIds.filter(id => !excluded.has(id))
    if (pool.length === 0) { setExhausted(true); setLoading(false); return }

    const randomId = pool[Math.floor(Math.random() * pool.length)]
    const { data, error } = await supabase
      .from('profiles')
      .select('*, schools (*)')
      .eq('id', randomId)
      .single()

    if (error) {
      setError(error.message)
    } else {
      setProfile({ ...data, schools: shuffleArray(data.schools) })
      addSeenId(randomId)
      setProfileStartTime(Date.now())
      trackLevelStart('unlimited')
    }
    setLoading(false)
  }, [filteredIds])

  // Start background music once, on mount. Safe to call more than once (see music.js).
  useEffect(() => {
    initMusic()
  }, [])

  // Re-applies a returning player's stored cookie choice to GA4's Consent Mode.
  useEffect(() => {
    reapplyStoredConsent()
  }, [])

  // Loading loop: on while an Unlimited profile is in flight from Supabase.
  useEffect(() => {
    if (loading) {
      startLoadingLoop()
    } else {
      stopLoadingLoop()
    }
    return () => stopLoadingLoop()
  }, [loading])

  function handleCycle(schoolId) {
    setGuesses(prev => {
      const current = prev[schoolId] ?? null
      const next    = CYCLE[(CYCLE.indexOf(current) + 1) % CYCLE.length]
      return { ...prev, [schoolId]: next }
    })
  }

  function handleDrop(schoolId, outcome) {
    setGuesses(prev => ({ ...prev, [schoolId]: outcome }))
  }

  function toggleMode() {
    playToggleClick()
    setGuessMode(prev => {
      const next = prev === 'cycle' ? 'drag' : 'cycle'
      localStorage.setItem('guessMode', next)
      return next
    })
  }

  function startDaily() {
    if (!daily) return
    trackStartGameClick('daily')
    setError(null)
    setExhausted(false)
    setShowConfirm(false)
    setProfile({ ...daily.profile, schools: shuffleArray(daily.profile.schools) })
    if (dailyResult) {
      setGuesses(dailyResult.guesses ?? {})
      setRoundElapsedMs(dailyResult.elapsedMs ?? 0)
      setSubmitted(true)
    } else {
      setGuesses(getDraft(daily.game_date)?.guesses ?? {})
      setSubmitted(false)
      setProfileStartTime(Date.now())
      trackLevelStart(`daily_${daily.game_date}`)
    }
    setMode('daily')
  }

  function startUnlimited() {
    if (!unlimitedUnlocked) return
    trackStartGameClick('unlimited')
    setShowConfirm(false)
    setMode('unlimited')
    fetchUnlimitedProfile()
  }

  function handleSubmitRequest() {
    if (mode === 'daily' && profile.schools.some(s => !guesses[s.id])) {
      setShowConfirm(true)
      return
    }
    handleSubmit()
  }

  function handleSubmit() {
    setShowConfirm(false)
    const elapsed = profileStartTime ? Date.now() - profileStartTime : 0
    const correct = scoreGuesses(profile.schools, guesses)
    const total = profile.schools.length
    setRoundElapsedMs(elapsed)

    if (mode === 'daily') {
      const result = { profileId: profile.id, correct, total, guesses, elapsedMs: elapsed }
      saveDailyResult(daily.game_date, result) // written before the reveal, so a refresh can't replay
      clearDraft()
      setDailyResult(result)
      trackLevelEnd(`daily_${daily.game_date}`, correct, total)
      trackPostScore(`daily_${daily.game_date}`, correct)
    } else {
      trackLevelEnd('unlimited', correct, total)
      trackPostScore('unlimited', correct)
    }
    setSubmitted(true)
  }

  function handleNext() {
    fetchUnlimitedProfile()
  }

  function handleGoHome() {
    setMode('landing')
    setProfile(null)
    setGuesses({})
    setSubmitted(false)
    setShowConfirm(false)
    setError(null)
    setExhausted(false)
    if (daily && dailyIsStale(daily)) loadDaily()
  }

  const anyGuessed = Object.values(guesses).some(v => v !== null)
  const unguessedCount = profile ? profile.schools.filter(s => !guesses[s.id]).length : 0

  // Rendered on top of every screen below. Fixed-position, so where it sits
  // in the tree doesn't matter, only that every return path includes it.
  const cookieOverlay = (
    <>
      {showCookieBanner && (
        <CookieBanner onDecided={() => setShowCookieBanner(false)} />
      )}
      {showCookieSettings && (
        <CookiePreferencesModal onClose={() => setShowCookieSettings(false)} />
      )}
    </>
  )

  if (showSubmitForm) {
    return (
      <>
        {cookieOverlay}
        <SubmitProfileForm onClose={() => setShowSubmitForm(false)} />
      </>
    )
  }

  if (showPrivacyPolicy) {
    return (
      <>
        {cookieOverlay}
        <PrivacyPolicy
          onClose={() => setShowPrivacyPolicy(false)}
          onOpenCookieSettings={() => setShowCookieSettings(true)}
        />
      </>
    )
  }

  if (mode === 'landing') {
    return (
      <>
        {cookieOverlay}
        <LandingPage
          daily={daily}
          dailyError={dailyError}
          dailyResult={dailyResult}
          unlimitedUnlocked={unlimitedUnlocked}
          onPlayDaily={startDaily}
          onPlayUnlimited={startUnlimited}
          onRefreshDaily={loadDaily}
          onSubmitProfile={() => setShowSubmitForm(true)}
          onPrivacyPolicy={() => setShowPrivacyPolicy(true)}
          onCookieSettings={() => setShowCookieSettings(true)}
          filters={filters}
          onFiltersChange={setFilters}
        />
      </>
    )
  }

  if (error) return (
    <>
      {cookieOverlay}
      <div className="min-h-screen bg-[#F2F0EB] flex items-center justify-center px-4">
        <div className="max-w-xl w-full bg-red-50 border border-red-200 rounded-2xl px-6 py-4">
          <p className="text-sm font-semibold text-red-600 mb-1">Database error</p>
          <p className="text-sm text-red-500 mb-4">{error}</p>
          <button onClick={handleGoHome}
                  className="px-5 py-2 rounded-xl text-sm font-semibold border border-slate-300 bg-white text-slate-600 hover:bg-slate-50">
            Home
          </button>
        </div>
      </div>
    </>
  )

  if (exhausted) return (
    <>
      {cookieOverlay}
      <div className="min-h-screen bg-[#F2F0EB] flex items-center justify-center px-4">
        <div className="max-w-xl w-full bg-white rounded-2xl border border-slate-200 px-6 py-8 text-center">
          <h2 style={{ fontFamily: "'Playfair Display', serif" }}
              className="text-2xl font-semibold text-slate-900 mb-2">
            You've read every applicant
          </h2>
          <p className="text-sm text-slate-600 mb-6">
            Start over to see them again, or change your filters from the home screen.
          </p>
          <div className="flex justify-center gap-3">
            <button onClick={handleGoHome}
                    className="px-6 py-3 rounded-xl font-semibold text-sm border border-slate-300 bg-white text-slate-600 hover:bg-slate-50">
              Home
            </button>
            <button onClick={() => { resetSeenIds(); fetchUnlimitedProfile(true) }}
                    className="px-8 py-3 rounded-xl font-semibold text-sm bg-slate-900 text-white hover:bg-slate-700">
              Start over
            </button>
          </div>
        </div>
      </div>
    </>
  )

  if (!profile && !loading) return null

  return (
    <div className="min-h-screen bg-[#F2F0EB]">
      {cookieOverlay}
      <header className="px-6 md:px-10 lg:px-16 pt-10 pb-6">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <h1 style={{ fontFamily: "'Playfair Display', serif" }}
              className="text-3xl md:text-4xl font-semibold text-slate-900 tracking-tight">
            Admissions Simulator
          </h1>
          <div className="flex items-center gap-2 mt-2 shrink-0">
            <button
              onClick={() => { playToggleClick(); handleGoHome() }}
              style={{ fontFamily: "'JetBrains Mono', monospace" }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white
                         text-xs text-slate-600 hover:bg-slate-50 transition-colors"
            >
              Home
            </button>
            {!submitted && (
              <button
                onClick={toggleMode}
                style={{ fontFamily: "'JetBrains Mono', monospace" }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white
                           text-xs text-slate-600 hover:bg-slate-50 transition-colors
                           inline-flex items-center gap-1.5"
              >
                <span className="relative w-4 h-4 flex items-center justify-center shrink-0">
                  <span
                    className={`absolute inset-0 mode-toggle-transition ${
                      guessMode === 'cycle'
                        ? 'opacity-100 scale-100 rotate-0'
                        : 'opacity-0 scale-75 -rotate-12 pointer-events-none'
                    }`}
                  >
                    <svg viewBox="0 0 20 20" fill="none" stroke="#aa3bff" strokeWidth="1.5"
                         strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
                      <path d="M2.5 10h15" />
                      <path d="M13.5 5.5 18 10l-4.5 4.5" />
                      <path d="M6.5 5.5 2 10l4.5 4.5" />
                    </svg>
                  </span>
                  <span
                    className={`absolute inset-0 mode-toggle-transition ${
                      guessMode === 'drag'
                        ? 'opacity-100 scale-100 rotate-0'
                        : 'opacity-0 scale-75 rotate-12 pointer-events-none'
                    }`}
                  >
                    <svg viewBox="0 0 20 20" fill="none" stroke="#aa3bff" strokeWidth="1.35"
                         strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
                      <rect x="3" y="3" width="14" height="14" rx="3" />
                      <path d="m6.5 10 2.5 2.5 4.5-5" />
                    </svg>
                  </span>
                </span>
                <span>{guessMode === 'cycle' ? 'Drag mode' : 'Tap mode'}</span>
              </button>
            )}
            <MusicMenu />
          </div>
        </div>
        <p style={{ fontFamily: "'JetBrains Mono', monospace" }}
           className="text-sm text-slate-500 uppercase tracking-widest">
          {mode === 'daily' ? dailyLabel(daily) : 'Unlimited'}
        </p>
      </header>

      <main className="px-6 md:px-10 lg:px-16 pb-16">
        {loading ? (
          <ProfileCardSkeleton />
        ) : !submitted ? (
          <ProfileCard
            profile={profile}
            guesses={guesses}
            onCycle={handleCycle}
            onDrop={handleDrop}
            guessMode={guessMode}
            anyGuessed={anyGuessed}
            onSubmit={handleSubmitRequest}
          />
        ) : (
          <RevealScreen
            profile={profile}
            guesses={guesses}
            mode={mode}
            onNext={handleNext}
            onHome={handleGoHome}
            onPlayUnlimited={startUnlimited}
            nextResetAt={daily?.next_reset_at}
            skewMs={daily?.skewMs ?? 0}
            elapsedMs={roundElapsedMs}
          />
        )}
      </main>

      {showConfirm && (
        <DailyConfirmModal
          unguessedCount={unguessedCount}
          onConfirm={handleSubmit}
          onCancel={() => setShowConfirm(false)}
        />
      )}
    </div>
  )
}