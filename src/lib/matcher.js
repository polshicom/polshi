/**
 * Category-first market matcher with fingerprint-enhanced scoring.
 *
 * 1. Pre-compute fingerprints + keywords for every market (once)
 * 2. Categorize → compare within categories using multi-signal scoring
 * 3. Cross-category fallback for miscategorized markets
 * 4. Greedy 1:1 assignment (best score wins, with edge-weighted tiebreak)
 * 5. Build result with edge/arb calculations
 */

import { categorize, buildFingerprint } from './fingerprint.js'

// ── Helpers ──────────────────────────────────────────

function probToCents(prob) {
  return Math.round(prob * 100)
}

function formatVolume(vol) {
  if (vol >= 1_000_000) return `$${(vol / 1_000_000).toFixed(1)}M`
  if (vol >= 1_000) return `$${(vol / 1_000).toFixed(0)}K`
  return `$${vol.toFixed(0)}`
}

// ── Text Normalization ──────────────────────────────

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'will', 'would', 'could', 'should', 'may', 'might', 'can', 'do', 'does',
  'did', 'has', 'have', 'had', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
  'by', 'from', 'or', 'and', 'not', 'no', 'if', 'but', 'so', 'as', 'it',
  'its', 'this', 'that', 'than', 'then', 'what', 'which', 'who', 'whom',
  'how', 'when', 'where', 'why', 'all', 'each', 'any', 'both', 'few',
  'more', 'most', 'other', 'some', 'such', 'only', 'very', 'just',
  'before', 'after', 'between', 'during', 'about', 'into', 'through',
  'above', 'below', 'up', 'down', 'out', 'off', 'over', 'under',
  'there', 'here', 'they', 'them', 'their', 'we', 'our', 'you', 'your',
  'he', 'she', 'his', 'her', 'my', 'me', 'i',
])

function normalizeText(text) {
  return text
    .toLowerCase()
    .replace(/['']/g, '')
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 2 && !STOPWORDS.has(w))
}

function getKeywords(market) {
  const q = market.question || ''
  const desc = market.description || ''
  const qWords = normalizeText(q)
  const descWords = normalizeText(desc).slice(0, 10)
  const set = new Set(qWords)
  for (const w of descWords) set.add(w)
  return set
}

function getBigrams(market) {
  const words = normalizeText(market.question || '')
  const bigrams = new Set()
  for (let i = 0; i < words.length - 1; i++) {
    bigrams.add(`${words[i]} ${words[i + 1]}`)
  }
  return bigrams
}

// ── Similarity Scoring ──────────────────────────────

function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 0
  let intersection = 0
  for (const w of setA) {
    if (setB.has(w)) intersection++
  }
  const union = setA.size + setB.size - intersection
  return union > 0 ? intersection / union : 0
}

function overlapCoefficient(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0
  let intersection = 0
  for (const w of setA) {
    if (setB.has(w)) intersection++
  }
  return intersection / Math.min(setA.size, setB.size)
}

// ── Kalshi Sub-market Gate ──────────────────────────

function questionContainsAnswer(question, answer) {
  const qLower = question.toLowerCase()
  if (qLower.includes(answer)) return true
  const allWords = answer.split(/\s+/)
  const sigWords = allWords.filter(w => w.length >= 3)
  if (sigWords.length === 0 || !sigWords.every(w => qLower.includes(w))) return false
  // Kalshi occasionally truncates a subtitle mid-word (seen live: "Los
  // Angeles L" for "Lakers"). The dropped trailing fragment is exactly
  // what would disambiguate it from a same-prefix sibling outcome
  // ("Los Angeles C" for Clippers) — without this, both candidates pass
  // equally since "los"/"angeles" alone match either team. Require that
  // short leftover fragment to match at a real word-start, not just
  // appear as a substring anywhere (which a single letter almost always
  // would).
  const lastWord = allWords[allWords.length - 1]
  if (lastWord.length > 0 && lastWord.length < 3 && !sigWords.includes(lastWord)) {
    const escaped = lastWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (!new RegExp(`\\b${escaped}`, 'i').test(qLower)) return false
  }
  return true
}

// ── Pre-computed Market Data ────────────────────────

function precompute(market) {
  return {
    keywords: getKeywords(market),
    bigrams: getBigrams(market),
    fp: buildFingerprint(market),
    category: categorize(market.question),
  }
}

// ── Indexed Candidate Generation ─────────────────────
// blocker.js's generateCandidates() is fine at the scale the shadow
// pipeline was built for, but its Pass 1/3 are still O(n×m) loops —
// cheap per-iteration, but that stops mattering once Kalshi's real
// individual-market count (accounting for dense "ladder" events like
// CPI threshold series, each expanding into a dozen+ sub-markets)
// reaches ~190,000. 2,000 × 190,000 is ~380M iterations even at a few
// cheap ops each, enough to blow a serverless time/memory budget. This
// builds actual inverted indices (keyword → markets, entity → markets)
// so lookup cost scales with how many markets share a term, not with
// the full size of both platforms' combined market universe.
function buildIndexedCandidates(polyData, kalshiData) {
  const kalshiByKeyword = new Map()
  const kalshiByEntity = new Map()

  for (let ki = 0; ki < kalshiData.length; ki++) {
    const d = kalshiData[ki]
    for (const kw of d.keywords) {
      if (!kalshiByKeyword.has(kw)) kalshiByKeyword.set(kw, [])
      kalshiByKeyword.get(kw).push(ki)
    }
    for (const ent of (d.fp.allEntities || [])) {
      const key = ent.toLowerCase()
      if (!kalshiByEntity.has(key)) kalshiByEntity.set(key, [])
      kalshiByEntity.get(key).push(ki)
    }
  }

  // A keyword shared by too many Kalshi markets isn't a useful signal —
  // it just means the term is common within this market universe (e.g.
  // "election", "championship"), not that it meaningfully narrows
  // anything down. Skip those rather than let them flood every
  // Polymarket market with thousands of low-value candidates.
  const MAX_KEYWORD_FANOUT = 400

  const candidatePairs = new Map()

  for (let pi = 0; pi < polyData.length; pi++) {
    const d = polyData[pi]
    const candidateKis = new Set()

    for (const ent of (d.fp.allEntities || [])) {
      const matches = kalshiByEntity.get(ent.toLowerCase())
      if (matches) for (const ki of matches) candidateKis.add(ki)
    }

    for (const kw of d.keywords) {
      if (kw.length < 4) continue
      const matches = kalshiByKeyword.get(kw)
      if (matches && matches.length <= MAX_KEYWORD_FANOUT) {
        for (const ki of matches) candidateKis.add(ki)
      }
    }

    for (const ki of candidateKis) {
      candidatePairs.set(`${pi}:${ki}`, { pi, ki })
    }
  }

  return [...candidatePairs.values()]
}

// ── Event-Group Matching ─────────────────────────────
// Many markets belong to a multi-outcome event (e.g. Polymarket's
// "Presidential Election Winner 2028" or Kalshi's "NBA Finals Winner",
// each containing one binary market per candidate/team). Matching the
// *event* first — before comparing individual outcomes — means we only
// ever compare candidates/teams from the same event, instead of every
// candidate against every candidate across the whole platform. That
// gives both better precision (no cross-event false positives) and
// better recall (a context-confirmed match can clear a lower bar).
//
// This phase is purely additive: it feeds extra high-confidence
// candidates into the same candidateMap used by the category-based
// pass, so it can only add matches, never remove ones the fallback
// logic would otherwise have found.

const EVENT_MATCH_THRESHOLD = 25
const EVENT_CONTEXT_BONUS = 15

function groupIndicesByEvent(markets) {
  const groups = new Map()
  for (let i = 0; i < markets.length; i++) {
    const key = markets[i].eventKey
    if (key == null) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(i)
  }
  // Only multi-outcome events are useful here — a group of one is just
  // a standalone market, already covered by the category-based pass.
  for (const [key, idxs] of groups) {
    if (idxs.length < 2) groups.delete(key)
  }
  return groups
}

function eventSynthetic(markets, idxs) {
  const title = markets[idxs[0]].eventTitle || markets[idxs[0]].question
  return { question: title, description: '', endDate: null }
}

function addEventGroupCandidates(polymarkets, kalshiMarkets, polyData, kalshiData, candidateMap) {
  const polyGroups = groupIndicesByEvent(polymarkets)
  const kalshiGroups = groupIndicesByEvent(kalshiMarkets)
  if (polyGroups.size === 0 || kalshiGroups.size === 0) return

  const polyEvents = [...polyGroups.entries()].map(([key, idxs]) => {
    const synth = eventSynthetic(polymarkets, idxs)
    return { key, idxs, synth, data: precompute(synth) }
  })
  const kalshiEvents = [...kalshiGroups.entries()].map(([key, idxs]) => {
    const synth = eventSynthetic(kalshiMarkets, idxs)
    return { key, idxs, synth, data: precompute(synth) }
  })

  // Score every event-pair (small N — cheap even as a full cross product)
  const eventCandidates = []
  for (const pe of polyEvents) {
    for (const ke of kalshiEvents) {
      const result = scorePair(pe.synth, ke.synth, pe.data, ke.data)
      if (result.score >= EVENT_MATCH_THRESHOLD) {
        eventCandidates.push({ pe, ke, score: result.score })
      }
    }
  }

  // Greedy 1:1 event assignment — best score wins
  eventCandidates.sort((a, b) => b.score - a.score)
  const usedPolyEvents = new Set()
  const usedKalshiEvents = new Set()
  const matchedEventPairs = []
  for (const c of eventCandidates) {
    if (usedPolyEvents.has(c.pe.key) || usedKalshiEvents.has(c.ke.key)) continue
    usedPolyEvents.add(c.pe.key)
    usedKalshiEvents.add(c.ke.key)
    matchedEventPairs.push(c)
  }

  console.log(`[matcher] Event groups: ${polyEvents.length} poly × ${kalshiEvents.length} kalshi → ${matchedEventPairs.length} event matches`)

  // Within each matched event pair, compare every outcome combination.
  // We already know the surrounding context matches, so boost the score
  // and let a slightly weaker text match still clear the bar.
  for (const { pe, ke } of matchedEventPairs) {
    for (const pi of pe.idxs) {
      for (const ki of ke.idxs) {
        const result = scorePair(polymarkets[pi], kalshiMarkets[ki], polyData[pi], kalshiData[ki], true)
        const boosted = Math.min(100, result.score + EVENT_CONTEXT_BONUS)
        if (boosted < MATCH_THRESHOLD) continue
        const key = `${pi}:${ki}`
        const existing = candidateMap.get(key)
        if (!existing || boosted > existing.score) {
          candidateMap.set(key, {
            pmIdx: pi,
            kIdx: ki,
            score: boosted,
            reason: `${result.reason} [event: "${pe.synth.question}" ↔ "${ke.synth.question}", +${EVENT_CONTEXT_BONUS}]`,
            cat: polyData[pi].category,
            eventTitle: pe.synth.question,
          })
        }
      }
    }
  }
}

// ── Pair Scoring (multi-signal) ─────────────────────
// Uses pre-computed keywords, bigrams, and fingerprints.

// Diagnostic counters for a single matchMarkets() call — reset at the
// start of each run, read back via getLastMatchStats(). Not meant to be
// precise under concurrent calls; this module only ever runs one scan
// cycle at a time per the scanner-worker's reentrancy guard.
let matchStats = null

function scorePair(pm, km, pmData, kmData, eventConfirmed = false) {
  const pmQ = pm.question || ''

  if (matchStats) matchStats.pairsScored++

  // Kalshi sub-market gate — only applies when this market is a genuine
  // named sub-outcome of a multi-candidate event. yesSubTitle is only
  // ever set by kalshi.js when the event actually has multiple outcomes
  // (see fetchKalshiMarkets' isMultiMarket check) — unlike guessing from
  // "question text contains a dash," which also fires on single-outcome
  // markets whose own natural title happens to contain one (e.g. "Fed
  // Decision - December Meeting"), incorrectly gating them against a
  // fragment of their own title.
  const kAnswer = km.yesSubTitle ? km.yesSubTitle.toLowerCase() : null

  // Some genuine multi-outcome events have *date ranges* as their
  // outcomes, not named candidates (Kalshi "timing" markets: "Next
  // pandemic - Before 2028", "S&P 500 above $10,000? - Before Dec 31").
  // yesSubTitle is real here, but text-containment is useless as a gate
  // for it — nearly any Polymarket question with the same deadline
  // contains the word "before" and the year, regardless of topic. These
  // need topic/entity agreement instead of a text check.
  const isDateRangeAnswer = kAnswer && /^(before|after|by|in|through|until)\s+([a-z]+\s+)?\d{4}$|^\d{4}([\s-]+\d{4})?$|^never$/.test(kAnswer.trim())

  if (kAnswer && !isDateRangeAnswer && !questionContainsAnswer(pmQ, kAnswer)) {
    if (matchStats) matchStats.gateRejects++
    return { score: 0, reason: 'sub-market mismatch' }
  }

  const pmFp = pmData.fp
  const kmFp = kmData.fp

  if (isDateRangeAnswer) {
    const sharesTopic = pmFp.topic && kmFp.topic && pmFp.topic !== 'generic_unknown' && pmFp.topic === kmFp.topic
    const pmEnt = new Set((pmFp.allEntities || []).map(e => e.toLowerCase()))
    const kmEnt = new Set((kmFp.allEntities || []).map(e => e.toLowerCase()))
    const sharesEntity = [...pmEnt].some(e => kmEnt.has(e))
    if (!sharesTopic && !sharesEntity) {
      if (matchStats) matchStats.gateRejects++
      return { score: 0, reason: 'sub-market mismatch (date-range outcome, no topic/entity overlap)' }
    }
  }

  // Signal 1: Keyword similarity (unigrams)
  const jaccard = jaccardSimilarity(pmData.keywords, kmData.keywords)
  const overlap = overlapCoefficient(pmData.keywords, kmData.keywords)
  const unigramScore = (jaccard * 0.4 + overlap * 0.6) * 50

  // Signal 2: Bigram similarity (phrase matching)
  const bigramJaccard = jaccardSimilarity(pmData.bigrams, kmData.bigrams)
  const bigramScore = bigramJaccard * 15

  let bonus = 0
  let penalty = 0
  const reasons = []

  // Signal 3: Canonical entity overlap from fingerprints
  const pmEntities = new Set((pmFp.allEntities || []).map(e => e.toLowerCase()))
  const kmEntities = new Set((kmFp.allEntities || []).map(e => e.toLowerCase()))
  let entityOverlap = 0
  let meaningfulEntityOverlap = false
  if (pmEntities.size > 0 && kmEntities.size > 0) {
    for (const e of pmEntities) {
      if (kmEntities.has(e)) entityOverlap++
    }
    const entityRatio = entityOverlap / Math.min(pmEntities.size, kmEntities.size)
    if (entityRatio >= 0.5) { bonus += 12; reasons.push(`${entityOverlap} entities`); meaningfulEntityOverlap = true }

    // Primary entity must match if both have one
    if (pmFp.entity && kmFp.entity) {
      const pmPrimary = pmFp.entity.toLowerCase()
      const kmPrimary = kmFp.entity.toLowerCase()
      if (pmPrimary === kmPrimary || pmPrimary.includes(kmPrimary) || kmPrimary.includes(pmPrimary)) {
        bonus += 8
        reasons.push('same subject')
        meaningfulEntityOverlap = true
      } else if (entityOverlap === 0) {
        penalty += 12
        reasons.push('diff subject')
      }
    } else if (entityOverlap === 0) {
      // Neither side had a single unambiguous "primary" entity (e.g.
      // multiple names in one question), but if they share NONE of their
      // extracted entities at all, that's still real evidence they're
      // about different things — e.g. "Trump pardon Musk" vs "Ukraine
      // election" share zero entities and shouldn't coast through on
      // unrelated signals like a shared "before 2027" deadline.
      penalty += 10
      reasons.push('no shared entities')
    }

    // Partial overlap with a DIFFERENT extra entity on each side is its
    // own signal, independent of the overlap-ratio bonus above — e.g.
    // "Trump visit Greenland" vs "Trump visit Trump National Doral"
    // share "Trump" (clearing the >=0.5 bonus threshold since each side
    // only has 2 entities) but differ on the entity that actually
    // distinguishes the claim (Greenland vs Doral). The overlap bonus
    // alone doesn't catch this because it only looks at how much
    // overlaps, never at what's left over on each side.
    const pmExtra = pmEntities.size - entityOverlap
    const kmExtra = kmEntities.size - entityOverlap
    if (pmExtra > 0 && kmExtra > 0) {
      penalty += 8
      reasons.push('differing extra entities')
    }
  } else if (pmEntities.size > 0 || kmEntities.size > 0) {
    // One side has a recognizable entity, the other has NONE at all —
    // e.g. "Taylor Swift pregnant" vs "Will SHREK 5 be delayed?" (the
    // all-caps "SHREK" and bare "5" never match the proper-noun
    // regex, so that side's entity set comes up empty). The entire
    // entity-comparison block above is gated on BOTH sides having at
    // least one entity, so this asymmetric case silently skipped every
    // disambiguating check that otherwise exists — losing the only
    // signal that could have caught two completely unrelated claims.
    penalty += 10
    reasons.push('entity presence asymmetry')
  }

  // Signal 4: Topic match from fingerprints
  const pmHasTopic = pmFp.topic && pmFp.topic !== 'generic_unknown'
  const kmHasTopic = kmFp.topic && kmFp.topic !== 'generic_unknown'
  if (pmHasTopic && kmHasTopic) {
    if (pmFp.topic === kmFp.topic) { bonus += 8; reasons.push('same topic') }
    else { penalty += 5; reasons.push('diff topic') }
  } else if (pmHasTopic !== kmHasTopic) {
    // One side has a classifiable topic and the other doesn't — weak
    // evidence on its own, but the sub-market gate and category bucketing
    // fixes already took care of the real recall bottleneck, so this can
    // afford to pull its own weight again instead of being nearly inert.
    penalty += 5
    reasons.push('topic unclear on one side')
  }

  // Signal 4b: Both sides completely unclassifiable — no recognizable
  // topic AND no shared entity. Real matches almost always carry at
  // least one of those (a specific company/person/place, or a
  // recognizable topic like "fed_rates"); two generic numeric-threshold
  // questions with neither ("average GPU rental price" vs "broccoli
  // prices", both equally topic-less) are agreeing only by coincidence
  // — same year/month/target/action, because thousands of unrelated
  // "X above $Y in [month]" markets exist on both platforms. Without
  // this, that coincidence alone was enough to clear the match bar.
  if (!pmHasTopic && !kmHasTopic && !meaningfulEntityOverlap) {
    penalty += 25
    reasons.push('no topic or entity signal on either side')
  }

  // Signal 5: Action match
  const pmHasAction = pmFp.action && pmFp.action !== 'unknown'
  const kmHasAction = kmFp.action && kmFp.action !== 'unknown'
  if (pmHasAction && kmHasAction) {
    if (pmFp.action === kmFp.action) { bonus += 5; reasons.push('same action') }
    else if (
      (pmFp.action === 'above' && kmFp.action === 'reach') ||
      (pmFp.action === 'reach' && kmFp.action === 'above') ||
      (pmFp.action === 'win' && kmFp.action === 'happen') ||
      (pmFp.action === 'happen' && kmFp.action === 'win')
    ) {
      bonus += 3
      reasons.push('similar action')
    } else if (
      (pmFp.action === 'win' && kmFp.action === 'finalist') ||
      (pmFp.action === 'finalist' && kmFp.action === 'win')
    ) {
      // "Will X win the MVP" vs "MVP Finalists - X" — being a finalist
      // is a much higher-probability, different claim than winning.
      // Worth a much stronger penalty than a generic action mismatch.
      penalty += 20
      reasons.push('win vs finalist/qualifier')
    } else {
      penalty += 6
      reasons.push('diff action')
    }
  } else if (pmHasAction !== kmHasAction) {
    penalty += 2
    reasons.push('action unclear on one side')
  }

  // Signal 6: Scope match (tournament vs group vs match)
  if (pmFp.scope && kmFp.scope) {
    if (pmFp.scope !== kmFp.scope) { penalty += 15; reasons.push('diff scope') }
  }

  // Signal 6a: League/sport match — "Milwaukee Bucks win the NBA
  // Finals" was matching "2027 Pro Baseball Champion - Milwaukee"
  // purely on shared city name; detectTopic buckets every sport into
  // one 'sports_championship' topic with no concept of which sport.
  // Checked independently of topic for exactly that reason.
  if (pmFp.league && kmFp.league && pmFp.league !== kmFp.league) {
    penalty += 25
    reasons.push('diff league')
  }

  // Signal 6a2: Narrowing qualifier mismatch — "best AI model" vs
  // "best CODING model - same company" share an entity and a date but
  // ask fundamentally different-scope questions. A qualifier word
  // present on exactly one side is a sharper, more deterministic
  // signal than the generic "topic unclear" check, so it's weighted
  // closer to the scope/league penalties above rather than the weak
  // default.
  const pmQualifiers = pmFp.qualifiers || new Set()
  const kmQualifiers = kmFp.qualifiers || new Set()
  if (pmQualifiers.size > 0 || kmQualifiers.size > 0) {
    const sharedQualifiers = [...pmQualifiers].some(q => kmQualifiers.has(q))
    const onlyOneSideHasAny = (pmQualifiers.size > 0) !== (kmQualifiers.size > 0)
    if (onlyOneSideHasAny || (!sharedQualifiers && pmQualifiers.size > 0 && kmQualifiers.size > 0)) {
      penalty += 15
      reasons.push('narrowing qualifier mismatch')
    }
  }

  // Signal 6b: Election stage match — "win the general election",
  // "win a state primary", "announce a candidacy", and "be endorsed"
  // are different claims about the same person, not different
  // phrasings of one claim. Without this, shared entity + shared
  // "election" topic + a same/unknown action was routinely enough to
  // match "will X win the presidency" to "who will X be endorsed by"
  // or "who will be first to announce a run" or "win the Iowa primary".
  if (pmFp.electionStage && kmFp.electionStage && pmFp.electionStage !== kmFp.electionStage) {
    penalty += 25
    reasons.push('diff election stage')
  }

  // Signal 7: Year match
  const pmYear = pmFp.yearInText
  const kmYear = kmFp.yearInText
  if (pmYear && kmYear) {
    if (pmYear === kmYear) { bonus += 8; reasons.push('same year') }
    else { penalty += 20; reasons.push('diff year') }
  }

  // Signal 8: Month match
  const pmMonth = pmFp.monthInText
  const kmMonth = kmFp.monthInText
  if (pmMonth && kmMonth) {
    if (pmMonth === kmMonth) { bonus += 5; reasons.push('same month') }
    else { penalty += 10; reasons.push('diff month') }
  }

  // Signal 9: Numeric target match
  const pmTarget = pmFp.numericTarget
  const kmTarget = kmFp.numericTarget
  if (pmTarget != null && kmTarget != null) {
    const ratio = Math.min(pmTarget, kmTarget) / Math.max(pmTarget, kmTarget)
    if (ratio >= 0.95) { bonus += 15; reasons.push('same target') }
    else if (ratio >= 0.8) { bonus += 5; reasons.push('close target') }
    else if (ratio < 0.5) { penalty += 15; reasons.push('diff target') }
  }

  // Signal 9b: Small-count target match ("9 rate cuts" vs "0 rate
  // cuts") — numericTarget's \d{3,} floor never catches these, so two
  // markets differing only in the count they ask about had no numeric
  // signal at all. Absolute difference, not ratio, since a ratio check
  // breaks down whenever either side is 0.
  const pmCount = pmFp.countTarget
  const kmCount = kmFp.countTarget
  if (pmCount != null && kmCount != null && pmCount.noun === kmCount.noun) {
    // Only compare counts of the same thing ("cuts" vs "cuts") — two
    // markets each counting a DIFFERENT kind of event ("government
    // shutdowns" vs "Millennium Prize solutions") that happen to name
    // the same number aren't "matching," they're coincidental.
    const diff = Math.abs(pmCount.value - kmCount.value)
    if (diff === 0) { bonus += 15; reasons.push('same count') }
    else if (diff <= 1) { bonus += 5; reasons.push('close count') }
    else { penalty += 15; reasons.push('diff count') }
  }

  // Signal 10: Polarity match
  if (pmFp.polarity !== kmFp.polarity) {
    penalty += 15
    reasons.push('polarity mismatch')
  }

  // Signal 11: End date proximity — one of the strongest disambiguating
  // signals we have. Platforms round resolution deadlines differently
  // (Kalshi's close_time vs Polymarket's endDate can land a day or two
  // apart for the literal same event), so close-but-not-identical dates
  // are treated as strong confirmation, not a strict requirement. But two
  // markets with genuinely distant end dates are very rarely the same
  // event — e.g. a NZ election and a UK election can both involve a
  // "Labour Party" and superficially similar text, but their resolution
  // dates are months apart, which should weigh heavily against the match.
  if (pm.endDate && km.endDate) {
    const pmDate = new Date(pm.endDate)
    const kmDate = new Date(km.endDate)
    if (!isNaN(pmDate) && !isNaN(kmDate)) {
      const diffDays = Math.abs(pmDate - kmDate) / (1000 * 60 * 60 * 24)
      if (diffDays <= 2) { bonus += 18; reasons.push('same end date') }
      else if (diffDays <= 7) { bonus += 10; reasons.push('close end date') }
      else if (diffDays <= 21) { bonus += 2; reasons.push('plausible end date') }
      else if (!eventConfirmed) {
        // A date mismatch is weak evidence once the event-group matcher
        // has already confirmed the surrounding context (e.g. these are
        // two candidates in the same "who succeeds Netanyahu" event) —
        // platforms often set different placeholder deadlines for
        // open-ended "who will be next X" markets. Only penalize date
        // drift for pairs found via the raw cross product, where it's
        // one of the few signals available to catch things like a NZ
        // election superficially matching a UK election.
        if (diffDays <= 45) { penalty += 10; reasons.push('different end dates') }
        else { penalty += 30; reasons.push('far end dates') }
      }
    }
  }

  const textScore = unigramScore + bigramScore
  const finalScore = Math.max(0, Math.min(100, Math.round(textScore + bonus - penalty)))
  if (matchStats) {
    if (finalScore >= MATCH_THRESHOLD) matchStats.aboveThreshold++
    else if (finalScore >= MATCH_THRESHOLD - 10) matchStats.nearMiss++
  }
  return {
    score: finalScore,
    reason: `text=${textScore.toFixed(0)} +${bonus} -${penalty} [${reasons.join(', ')}]`,
    jaccard: Math.round(jaccard * 100),
    overlap: Math.round(overlap * 100),
  }
}

// ── Build Match Entry ────────────────────────────────

function buildMatch(pm, km, score, reason, pmCategory, eventTitle) {
  const pmProb = pm.prob
  const kProb = km.prob
  const pmCents = probToCents(pmProb)
  const kCents = probToCents(kProb)
  const combinedVol = (pm.volume || 0) + (km.volume || 0)
  const edgeCents = Math.round(Math.abs(pmProb - kProb) * 100)

  let confidence
  if (score >= 70) confidence = 'High'
  else if (score >= 50) confidence = 'Medium'
  else confidence = 'Low'

  const verified = score >= 45 && edgeCents > 0
  const isArbSafe = verified && score >= 65

  let buyPlatform = null
  if (edgeCents > 0) {
    buyPlatform = pmCents <= kCents ? 'polymarket' : 'kalshi'
  }

  return {
    question: pm.question,
    category: pmCategory || categorize(pm.question),
    eventTitle: eventTitle || null,
    polymarket: pmCents,
    kalshi: kCents,
    edge: edgeCents,
    difference: edgeCents,
    buyPlatform,
    totalCost: 100 - edgeCents,
    verified,
    isArbSafe,
    matchConfidence: score,
    matchReason: reason,
    confidence,
    matchScore: score / 100,
    volume: formatVolume(combinedVol),
    polymarketUrl: pm.url || null,
    kalshiUrl: km.url || null,
    endDate: pm.endDate || km.endDate || null,
    _kalshiQuestion: km.question,
    _polyDescription: pm.description || '',
    _kalshiDescription: km.description || '',
    updated: 'just now',
    debug: {
      poly_prob: pmProb,
      kalshi_prob: kProb,
      poly_source: pm.priceSource,
      kalshi_source: km.priceSource,
      poly_raw: pm._raw,
      kalshi_raw: km._raw,
    },
  }
}

// ── Main Matching ────────────────────────────────────

const MATCH_THRESHOLD = 24

export function getLastMatchStats() {
  return matchStats
}

export function matchMarkets(polymarkets, kalshiMarkets) {
  matchStats = { pairsScored: 0, gateRejects: 0, aboveThreshold: 0, nearMiss: 0 }

  // Step 1: Pre-compute fingerprints, keywords, bigrams, categories ONCE
  const polyData = polymarkets.map(m => precompute(m))
  const kalshiData = kalshiMarkets.map(m => precompute(m))

  // Step 2/3: Score candidate pairs. Categories are informational (shown
  // in the UI, used by the event-group phase) but NOT a gate on which
  // pairs get compared — Polymarket and Kalshi each run categorize()
  // independently on differently-phrased text, so the same real-world
  // event can land in different buckets on each side; bucketing by
  // category silently excludes those pairs from ever being scored.
  //
  // A true full cross product (every poly × every kalshi) found this
  // correctly but doesn't fit a serverless function's time budget —
  // Kalshi's real individual-market count (accounting for dense
  // "ladder" events like CPI threshold series) is ~190,000, not the
  // ~22,700 events that contain them. buildIndexedCandidates() uses
  // actual inverted indices (keyword/entity → markets) so lookup cost
  // scales with how many markets share a term, not with the full
  // combined size of both platforms.
  const candidates0 = buildIndexedCandidates(polyData, kalshiData)

  const catCounts = {}
  for (const d of polyData) {
    if (!catCounts[d.category]) catCounts[d.category] = { poly: 0, kalshi: 0 }
    catCounts[d.category].poly++
  }
  for (const d of kalshiData) {
    if (!catCounts[d.category]) catCounts[d.category] = { poly: 0, kalshi: 0 }
    catCounts[d.category].kalshi++
  }
  console.log(`[matcher] Categories: ${Object.entries(catCounts).map(([c, n]) => `${c}(${n.poly}p/${n.kalshi}k)`).join(', ')}`)

  const candidateMap = new Map()

  for (const { pi, ki } of candidates0) {
    const result = scorePair(polymarkets[pi], kalshiMarkets[ki], polyData[pi], kalshiData[ki])
    if (result.score >= MATCH_THRESHOLD) {
      const key = `${pi}:${ki}`
      candidateMap.set(key, { pmIdx: pi, kIdx: ki, score: result.score, reason: result.reason, cat: polyData[pi].category })
    }
  }

  // Step 4.5: Event-group matching — match multi-outcome events (e.g.
  // "NBA Finals Winner") first, then compare only the outcomes within
  // matched event pairs. Purely additive — can only add candidates.
  addEventGroupCandidates(polymarkets, kalshiMarkets, polyData, kalshiData, candidateMap)

  // Diagnostic: candidate count per category, before greedy assignment
  // collapses them down to 1:1. Shows whether low final match count is
  // from candidates being scarce in the first place, or from many
  // candidates existing but concentrating on a small set of indices
  // that greedy assignment can only resolve to one match each.
  if (matchStats) {
    matchStats.candidatesByCategory = {}
    for (const c of candidateMap.values()) {
      matchStats.candidatesByCategory[c.cat] = (matchStats.candidatesByCategory[c.cat] || 0) + 1
    }
    matchStats.uniquePolyInCandidates = new Set([...candidateMap.values()].map(c => c.pmIdx)).size
    matchStats.uniqueKalshiInCandidates = new Set([...candidateMap.values()].map(c => c.kIdx)).size
  }

  // Step 5: Greedy 1:1 assignment — best score wins, tiebreak by edge potential
  const candidates = [...candidateMap.values()]
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const aEdge = Math.abs(polymarkets[a.pmIdx].prob - kalshiMarkets[a.kIdx].prob)
    const bEdge = Math.abs(polymarkets[b.pmIdx].prob - kalshiMarkets[b.kIdx].prob)
    return bEdge - aEdge
  })

  const usedPoly = new Set()
  const usedKalshi = new Set()
  const matches = []

  for (const c of candidates) {
    if (usedPoly.has(c.pmIdx) || usedKalshi.has(c.kIdx)) continue
    usedPoly.add(c.pmIdx)
    usedKalshi.add(c.kIdx)
    matches.push(buildMatch(polymarkets[c.pmIdx], kalshiMarkets[c.kIdx], c.score, c.reason, polyData[c.pmIdx].category, c.eventTitle))
  }

  // Sort: high-confidence high-edge first
  matches.sort((a, b) => {
    if (a.verified && !b.verified) return -1
    if (!a.verified && b.verified) return 1
    const aWeight = (a.matchConfidence / 100) * a.edge
    const bWeight = (b.matchConfidence / 100) * b.edge
    return bWeight - aWeight
  })

  console.log(`[matcher] ${polymarkets.length} poly × ${kalshiMarkets.length} kalshi → ${candidates.length} candidates → ${matches.length} matches (${matches.filter(m => m.verified).length} verified)`)

  return matches
}

export { categorize } from './fingerprint.js'
