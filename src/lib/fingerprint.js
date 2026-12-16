/**
 * Market Fingerprinting — structured feature extraction for safe matching.
 *
 * Instead of fuzzy string comparison, we extract a structured fingerprint
 * from each market and compare fields independently. This prevents false
 * matches where two markets share keywords but resolve under completely
 * different conditions.
 */

// ── Stopwords ───────────────────────────────────────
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
])

// ── Entity Extraction ───────────────────────────────

// Known entities — politicians, companies, crypto, teams, people
const KNOWN_ENTITIES = [
  // Politicians
  { pattern: /\b(Donald\s+Trump|Trump)\b/i, canonical: 'Donald Trump' },
  { pattern: /\b(Barron\s+Trump)\b/i, canonical: 'Barron Trump' },
  { pattern: /\b(Joe\s+Biden|Biden)\b/i, canonical: 'Joe Biden' },
  { pattern: /\b(Kamala\s+Harris|Harris)\b/i, canonical: 'Kamala Harris' },
  { pattern: /\b(J\.?D\.?\s+Vance|Vance)\b/i, canonical: 'JD Vance' },
  { pattern: /\b(Ron\s+DeSantis|DeSantis)\b/i, canonical: 'Ron DeSantis' },
  { pattern: /\b(Nikki\s+Haley|Haley)\b/i, canonical: 'Nikki Haley' },
  { pattern: /\b(Vivek\s+Ramaswamy|Ramaswamy)\b/i, canonical: 'Vivek Ramaswamy' },
  { pattern: /\b(Gavin\s+Newsom|Newsom)\b/i, canonical: 'Gavin Newsom' },
  { pattern: /\b(Robert\s+F\.?\s*Kennedy|RFK|Kennedy)\b/i, canonical: 'RFK' },
  { pattern: /\b(Michelle\s+Obama)\b/i, canonical: 'Michelle Obama' },
  { pattern: /\b(Pete\s+Buttigieg|Buttigieg)\b/i, canonical: 'Pete Buttigieg' },
  { pattern: /\b(Tim\s+Walz|Walz)\b/i, canonical: 'Tim Walz' },
  { pattern: /\b(Elon\s+Musk|Musk)\b/i, canonical: 'Elon Musk' },
  { pattern: /\b(Jerome\s+Powell|Powell)\b/i, canonical: 'Jerome Powell' },
  { pattern: /\b(Mark\s+Kelly|Kelly)\b/i, canonical: 'Mark Kelly' },
  { pattern: /\b(Josh\s+Shapiro|Shapiro)\b/i, canonical: 'Josh Shapiro' },
  { pattern: /\b(Gretchen\s+Whitmer|Whitmer)\b/i, canonical: 'Gretchen Whitmer' },
  { pattern: /\b(Bernie\s+Sanders|Sanders)\b/i, canonical: 'Bernie Sanders' },
  { pattern: /\b(Marco\s+Rubio|Rubio)\b/i, canonical: 'Marco Rubio' },
  { pattern: /\b(Tucker\s+Carlson|Carlson)\b/i, canonical: 'Tucker Carlson' },
  { pattern: /\b(Volodymyr\s+Zelensky|Zelensky|Zelenskyy)\b/i, canonical: 'Zelensky' },
  { pattern: /\b(Vladimir\s+Putin|Putin)\b/i, canonical: 'Putin' },
  { pattern: /\b(Xi\s+Jinping|Xi)\b/i, canonical: 'Xi Jinping' },
  { pattern: /\b(Benjamin\s+Netanyahu|Netanyahu)\b/i, canonical: 'Netanyahu' },
  { pattern: /\b(Naftali\s+Bennett|Bennett)\b/i, canonical: 'Naftali Bennett' },
  { pattern: /\b(Yair\s+Lapid|Lapid)\b/i, canonical: 'Yair Lapid' },
  { pattern: /\b(Benny\s+Gantz|Gantz)\b/i, canonical: 'Benny Gantz' },
  { pattern: /\b(Yoav\s+Gallant|Gallant)\b/i, canonical: 'Yoav Gallant' },
  { pattern: /\b(Keir\s+Starmer|Starmer)\b/i, canonical: 'Keir Starmer' },
  { pattern: /\b(Emmanuel\s+Macron|Macron)\b/i, canonical: 'Emmanuel Macron' },
  { pattern: /\b(Narendra\s+Modi|Modi)\b/i, canonical: 'Narendra Modi' },
  { pattern: /\b(Justin\s+Trudeau|Trudeau)\b/i, canonical: 'Justin Trudeau' },
  { pattern: /\b(Olaf\s+Scholz|Scholz)\b/i, canonical: 'Olaf Scholz' },
  { pattern: /\b(Friedrich\s+Merz|Merz)\b/i, canonical: 'Friedrich Merz' },
  { pattern: /\b(Pope\s+Francis|Francis)\b/i, canonical: 'Pope Francis' },
  // Companies / Orgs
  { pattern: /\b(Tesla|TSLA)\b/i, canonical: 'Tesla' },
  { pattern: /\b(SpaceX)\b/i, canonical: 'SpaceX' },
  { pattern: /\b(Apple|AAPL)\b/i, canonical: 'Apple' },
  { pattern: /\b(Google|Alphabet|GOOG)\b/i, canonical: 'Google' },
  { pattern: /\b(Microsoft|MSFT)\b/i, canonical: 'Microsoft' },
  { pattern: /\b(Amazon|AMZN)\b/i, canonical: 'Amazon' },
  { pattern: /\b(Meta)\b/i, canonical: 'Meta' },
  { pattern: /\b(Nvidia|NVDA)\b/i, canonical: 'Nvidia' },
  { pattern: /\b(OpenAI)\b/i, canonical: 'OpenAI' },
  { pattern: /\b(TikTok)\b/i, canonical: 'TikTok' },
  // Crypto
  { pattern: /\b(Bitcoin|BTC)\b/i, canonical: 'Bitcoin' },
  { pattern: /\b(Ethereum|ETH)\b/i, canonical: 'Ethereum' },
  { pattern: /\b(Solana|SOL)\b/i, canonical: 'Solana' },
  { pattern: /\b(Dogecoin|DOGE)\b/i, canonical: 'Dogecoin' },
  { pattern: /\b(XRP|Ripple)\b/i, canonical: 'XRP' },
  // Institutions
  { pattern: /\b(Federal Reserve|the Fed|Fed(?:eral)?)\b/i, canonical: 'Fed' },
  { pattern: /\b(FOMC)\b/i, canonical: 'Fed' },
  { pattern: /\b(NATO)\b/i, canonical: 'NATO' },
  { pattern: /\b(European Union|EU)\b/i, canonical: 'EU' },
  // Sports teams — NBA
  { pattern: /\b(Lakers)\b/i, canonical: 'Lakers' },
  { pattern: /\b(Celtics)\b/i, canonical: 'Celtics' },
  { pattern: /\b(Warriors)\b/i, canonical: 'Warriors' },
  { pattern: /\b(Knicks)\b/i, canonical: 'Knicks' },
  { pattern: /\b(76ers|Sixers)\b/i, canonical: '76ers' },
  { pattern: /\b(Bucks)\b/i, canonical: 'Bucks' },
  { pattern: /\b(Heat)\b/i, canonical: 'Heat' },
  { pattern: /\b(Nuggets)\b/i, canonical: 'Nuggets' },
  { pattern: /\b(Suns)\b/i, canonical: 'Suns' },
  { pattern: /\b(Mavericks)\b/i, canonical: 'Mavericks' },
  { pattern: /\b(Thunder)\b/i, canonical: 'Thunder' },
  { pattern: /\b(Timberwolves)\b/i, canonical: 'Timberwolves' },
  { pattern: /\b(Cavaliers|Cavs)\b/i, canonical: 'Cavaliers' },
  { pattern: /\b(Pacers)\b/i, canonical: 'Pacers' },
  // Sports teams — NFL
  { pattern: /\b(Chiefs)\b/i, canonical: 'Chiefs' },
  { pattern: /\b(Eagles)\b/i, canonical: 'Eagles' },
  { pattern: /\b(49ers)\b/i, canonical: '49ers' },
  { pattern: /\b(Cowboys)\b/i, canonical: 'Cowboys' },
  { pattern: /\b(Ravens)\b/i, canonical: 'Ravens' },
  { pattern: /\b(Bills)\b/i, canonical: 'Bills' },
  { pattern: /\b(Lions)\b/i, canonical: 'Lions' },
  { pattern: /\b(Dolphins)\b/i, canonical: 'Dolphins' },
  { pattern: /\b(Bengals)\b/i, canonical: 'Bengals' },
  { pattern: /\b(Packers)\b/i, canonical: 'Packers' },
  { pattern: /\b(Steelers)\b/i, canonical: 'Steelers' },
  // Sports teams — MLB
  { pattern: /\b(Yankees)\b/i, canonical: 'Yankees' },
  { pattern: /\b(Dodgers)\b/i, canonical: 'Dodgers' },
  { pattern: /\b(Braves)\b/i, canonical: 'Braves' },
  { pattern: /\b(Astros)\b/i, canonical: 'Astros' },
  { pattern: /\b(Phillies)\b/i, canonical: 'Phillies' },
  { pattern: /\b(Mets)\b/i, canonical: 'Mets' },
  // Sports teams — NHL
  { pattern: /\b(Oilers)\b/i, canonical: 'Oilers' },
  { pattern: /\b(Panthers)\b/i, canonical: 'Panthers' },
  { pattern: /\b(Maple\s+Leafs)\b/i, canonical: 'Maple Leafs' },
  { pattern: /\b(Canadiens)\b/i, canonical: 'Canadiens' },
  // Soccer
  { pattern: /\b(Arsenal)\b/i, canonical: 'Arsenal' },
  { pattern: /\b(Chelsea)\b/i, canonical: 'Chelsea' },
  { pattern: /\b(Liverpool)\b/i, canonical: 'Liverpool' },
  { pattern: /\b(Manchester\s+United|Man\s+United|Man\s+Utd)\b/i, canonical: 'Manchester United' },
  { pattern: /\b(Manchester\s+City|Man\s+City)\b/i, canonical: 'Manchester City' },
  { pattern: /\b(Real\s+Madrid)\b/i, canonical: 'Real Madrid' },
  { pattern: /\b(Barcelona|Barca)\b/i, canonical: 'Barcelona' },
  { pattern: /\b(Bayern\s+Munich|Bayern)\b/i, canonical: 'Bayern Munich' },
  { pattern: /\b(PSG|Paris\s+Saint.Germain)\b/i, canonical: 'PSG' },
  { pattern: /\b(Juventus)\b/i, canonical: 'Juventus' },
  { pattern: /\b(Inter\s+Milan)\b/i, canonical: 'Inter Milan' },
  // Bare "Milan" (not preceded by "Inter") most commonly refers to AC
  // Milan — a different club. Without this, "Milan" gets picked up by
  // the generic proper-noun fallback as its own entity, and the
  // matcher's substring-based primary-entity check ("inter milan"
  // .includes("milan")) falsely treats AC Milan and Inter Milan as the
  // same subject.
  { pattern: /\b(?<!Inter\s)Milan\b/i, canonical: 'AC Milan' },
  { pattern: /\b(Borussia\s+Dortmund|Dortmund)\b/i, canonical: 'Dortmund' },
  // Sports individuals
  { pattern: /\b(LeBron\s+James|LeBron)\b/i, canonical: 'LeBron James' },
  { pattern: /\b(Stephen\s+Curry|Steph\s+Curry)\b/i, canonical: 'Stephen Curry' },
  { pattern: /\b(Giannis\s+Antetokounmpo|Giannis)\b/i, canonical: 'Giannis' },
  { pattern: /\b(Luka\s+Doncic|Doncic)\b/i, canonical: 'Luka Doncic' },
  { pattern: /\b(Nikola\s+Jokic|Jokic)\b/i, canonical: 'Nikola Jokic' },
  { pattern: /\b(Patrick\s+Mahomes|Mahomes)\b/i, canonical: 'Patrick Mahomes' },
  { pattern: /\b(Lionel\s+Messi|Messi)\b/i, canonical: 'Messi' },
  { pattern: /\b(Cristiano\s+Ronaldo|Ronaldo)\b/i, canonical: 'Ronaldo' },
  { pattern: /\b(Erling\s+Haaland|Haaland)\b/i, canonical: 'Haaland' },
  { pattern: /\b(Kylian\s+Mbappe|Mbappe|Mbappé)\b/i, canonical: 'Mbappe' },
  { pattern: /\b(Shohei\s+Ohtani|Ohtani)\b/i, canonical: 'Ohtani' },
  { pattern: /\b(Connor\s+McDavid|McDavid)\b/i, canonical: 'McDavid' },
  // Countries / regions (as entities in geopolitical markets)
  { pattern: /\b(Ukraine)\b/i, canonical: 'Ukraine' },
  { pattern: /\b(Russia)\b/i, canonical: 'Russia' },
  { pattern: /\b(China)\b/i, canonical: 'China' },
  { pattern: /\b(Israel)\b/i, canonical: 'Israel' },
  { pattern: /\b(Iran)\b/i, canonical: 'Iran' },
  { pattern: /\b(Greenland)\b/i, canonical: 'Greenland' },
  { pattern: /\b(Taiwan)\b/i, canonical: 'Taiwan' },
  { pattern: /\b(Gaza)\b/i, canonical: 'Gaza' },
  { pattern: /\b(Palestine)\b/i, canonical: 'Palestine' },
  { pattern: /\b(North Korea|DPRK)\b/i, canonical: 'North Korea' },
  { pattern: /\b(South Korea)\b/i, canonical: 'South Korea' },
  { pattern: /\b(Syria)\b/i, canonical: 'Syria' },
  { pattern: /\b(Lebanon)\b/i, canonical: 'Lebanon' },
  { pattern: /\b(Canada)\b/i, canonical: 'Canada' },
  { pattern: /\b(Mexico)\b/i, canonical: 'Mexico' },
  { pattern: /\b(Japan)\b/i, canonical: 'Japan' },
  // The US was missing from this list entirely despite dozens of other
  // countries being covered — let "China's inflation rate" vs "US core
  // CPI vs headline CPI" actually register as different countries
  // instead of coasting through on a shared 'inflation' topic alone.
  // The abbreviation form is deliberately case-SENSITIVE — with /i it
  // would match the common pronoun "us" in literally any text, turning
  // nearly every market into a false "United States" entity.
  { pattern: /\b(United\s+States)\b/i, canonical: 'United States' },
  { pattern: /\b(USA|U\.S\.A?\.?)\b/, canonical: 'United States' },
  { pattern: /\b(India)\b/i, canonical: 'India' },
  { pattern: /\b(United\s+Kingdom|\bUK\b)\b/i, canonical: 'United Kingdom' },
  { pattern: /\b(New\s+Zealand)\b/i, canonical: 'New Zealand' },
  { pattern: /\b(Australia)\b/i, canonical: 'Australia' },
  { pattern: /\b(Germany)\b/i, canonical: 'Germany' },
  { pattern: /\b(France)\b/i, canonical: 'France' },
  { pattern: /\b(Italy)\b/i, canonical: 'Italy' },
  { pattern: /\b(Spain)\b/i, canonical: 'Spain' },
  { pattern: /\b(Brazil)\b/i, canonical: 'Brazil' },
  { pattern: /\b(Argentina)\b/i, canonical: 'Argentina' },
  { pattern: /\b(Poland)\b/i, canonical: 'Poland' },
  { pattern: /\b(Netherlands)\b/i, canonical: 'Netherlands' },
  { pattern: /\b(Ireland)\b/i, canonical: 'Ireland' },
  { pattern: /\b(Sweden)\b/i, canonical: 'Sweden' },
  { pattern: /\b(Norway)\b/i, canonical: 'Norway' },
  { pattern: /\b(Turkey)\b/i, canonical: 'Turkey' },
  { pattern: /\b(Saudi\s+Arabia)\b/i, canonical: 'Saudi Arabia' },
  { pattern: /\b(Nigeria)\b/i, canonical: 'Nigeria' },
  { pattern: /\b(South\s+Africa)\b/i, canonical: 'South Africa' },
  { pattern: /\b(Venezuela)\b/i, canonical: 'Venezuela' },
  { pattern: /\b(Portugal)\b/i, canonical: 'Portugal' },
  { pattern: /\b(Belgium)\b/i, canonical: 'Belgium' },
  { pattern: /\b(Austria)\b/i, canonical: 'Austria' },
  { pattern: /\b(Switzerland)\b/i, canonical: 'Switzerland' },
  // US states/cities — without these, "hurricane landfall in Hawaii" and
  // "hurricane landfall in Tampa" share no entity signal at all despite
  // being about completely different places, since neither extraction
  // path otherwise canonicalizes place names distinctly from each other.
  { pattern: /\b(Hawaii)\b/i, canonical: 'Hawaii' },
  { pattern: /\b(Florida)\b/i, canonical: 'Florida' },
  { pattern: /\b(Tampa)\b/i, canonical: 'Tampa' },
  { pattern: /\b(Miami)\b/i, canonical: 'Miami' },
  { pattern: /\b(Doral)\b/i, canonical: 'Doral' },
  { pattern: /\b(Texas)\b/i, canonical: 'Texas' },
  { pattern: /\b(California)\b/i, canonical: 'California' },
  { pattern: /\b(New\s+York)\b/i, canonical: 'New York' },
  { pattern: /\b(Puerto\s+Rico)\b/i, canonical: 'Puerto Rico' },
  { pattern: /\b(Louisiana)\b/i, canonical: 'Louisiana' },
  { pattern: /\b(Alabama)\b/i, canonical: 'Alabama' },
  { pattern: /\b(Georgia)\b/i, canonical: 'Georgia (US)' },
  { pattern: /\b(Washington(?!\s+Commanders))\b/i, canonical: 'Washington' },
  { pattern: /\b(S&P\s*500|SPX|SPY)\b/i, canonical: 'S&P 500' },
  { pattern: /\b(Dow\s*Jones|DJIA|DJI)\b/i, canonical: 'Dow Jones' },
  { pattern: /\b(Nasdaq|QQQ)\b/i, canonical: 'Nasdaq' },
  { pattern: /\b(Cardano|ADA)\b/i, canonical: 'Cardano' },
  { pattern: /\b(Litecoin|LTC)\b/i, canonical: 'Litecoin' },
  { pattern: /\b(Chainlink|LINK)\b/i, canonical: 'Chainlink' },
  { pattern: /\b(Polkadot|DOT)\b/i, canonical: 'Polkadot' },
  { pattern: /\b(Avalanche|AVAX)\b/i, canonical: 'Avalanche' },
  { pattern: /\b(Pepe|PEPE)\b/i, canonical: 'Pepe' },
  { pattern: /\b(Sui|SUI)\b/i, canonical: 'Sui' },
  { pattern: /\b(Anthropic)\b/i, canonical: 'Anthropic' },
  { pattern: /\b(ByteDance)\b/i, canonical: 'ByteDance' },
  { pattern: /\b(Stripe)\b/i, canonical: 'Stripe' },
  { pattern: /\b(Reddit|RDDT)\b/i, canonical: 'Reddit' },
  { pattern: /\b(Uber)\b/i, canonical: 'Uber' },
  { pattern: /\b(Palantir|PLTR)\b/i, canonical: 'Palantir' },
  { pattern: /\b(CPI)\b/i, canonical: 'CPI' },
  { pattern: /\b(WHO)\b/i, canonical: 'WHO' },
  { pattern: /\b(UN|United Nations)\b/i, canonical: 'UN' },
  { pattern: /\b(Coinbase|COIN)\b/i, canonical: 'Coinbase' },
  { pattern: /\b(Robinhood|HOOD)\b/i, canonical: 'Robinhood' },
  { pattern: /\b(SEC)\b/i, canonical: 'SEC' },
  { pattern: /\b(OPEC)\b/i, canonical: 'OPEC' },
]

function extractEntities(text) {
  const found = []
  for (const { pattern, canonical } of KNOWN_ENTITIES) {
    if (pattern.test(text)) {
      found.push(canonical)
    }
  }

  // Extract unknown proper names — multi-word capitalized phrases
  const multiWordNames = text.matchAll(/\b([A-Z][a-z]+(?:\s+(?:[A-Z]\.?\s*)?[A-Z][a-z]+)+)\b/g)
  for (const m of multiWordNames) {
    const name = m[1].trim()
    const lc = name.toLowerCase()
    const skip = new Set(['prime minister', 'united states', 'united arab', 'james bond',
      'millennium prize', 'secretary general', 'democratic party', 'republican party',
      'vice president', 'world cup', 'super bowl', 'world series', 'stanley cup',
      'champions league', 'premier league', 'federal reserve'])
    if (skip.has(lc)) continue
    if (!found.some(e => e.toLowerCase() === lc)) {
      found.push(name)
    }
  }

  // "Will X ..." pattern
  const willMatch = text.match(/^Will\s+([A-Z][a-z]+(?:\s+[A-Z]\.?\s*)?(?:[A-Z][a-z]+)?)\s+/i)
  if (willMatch) {
    const name = willMatch[1].trim()
    if (name.split(/\s+/).length >= 2 && !found.some(e => e.toLowerCase() === name.toLowerCase())) {
      found.push(name)
    }
  }

  // Kalshi suffix pattern: "Question - CandidateName"
  const dashMatch = text.match(/\s+-\s+(.+)$/)
  if (dashMatch) {
    const candidate = dashMatch[1].trim()
    if (candidate.length >= 3 && !found.some(e => e.toLowerCase() === candidate.toLowerCase())) {
      found.push(candidate)
    }
  }

  // Single capitalized words (4+ chars, not common words)
  const singleCaps = text.matchAll(/\b([A-Z][a-z]{3,})\b/g)
  const commonSingles = new Set(['Will', 'What', 'Which', 'Before', 'After', 'During',
    'Between', 'Under', 'Over', 'Next', 'First', 'Last', 'Prime', 'Minister',
    'President', 'Governor', 'Chancellor', 'Secretary', 'General', 'Election',
    'Party', 'Democratic', 'Republican', 'House', 'Senate', 'Congress', 'Court',
    'January', 'February', 'March', 'April', 'June', 'July', 'August',
    'September', 'October', 'November', 'December', 'Actor', 'Film', 'Problem',
    'Prize', 'Winner', 'Champion', 'Championship'])
  for (const m of singleCaps) {
    if (!commonSingles.has(m[1]) && !found.some(e => e.toLowerCase() === m[1].toLowerCase())) {
      found.push(m[1])
    }
  }

  // ALL-CAPS proper nouns/titles (e.g. "SHREK", brand names, acronyms
  // that aren't common institution abbreviations) — the pattern above
  // requires lowercase letters after the capital, so "SHREK 5" was
  // extracting zero entities, silently disabling every disambiguating
  // entity check for that market.
  const allCaps = text.matchAll(/\b([A-Z]{3,})\b/g)
  const commonAcronyms = new Set(['THE', 'AND', 'FOR', 'NOT', 'BUT', 'ARE', 'WAS', 'HAS',
    'YES', 'WILL', 'NBA', 'NFL', 'MLB', 'NHL', 'MLS', 'UFC', 'CEO', 'CFO', 'IPO',
    'GDP', 'CPI', 'FED', 'AGI', 'USA', 'NATO', 'OPEC'])
  for (const m of allCaps) {
    if (!commonAcronyms.has(m[1]) && !found.some(e => e.toLowerCase() === m[1].toLowerCase())) {
      found.push(m[1])
    }
  }

  return found
}

// Distinguish "primary entity" (the subject being acted on) from context entities
// For "Will Trump nominate Barron Trump?" → primary = "Barron Trump", context = "Donald Trump"
function extractPrimaryEntity(text, allEntities) {
  // Kalshi suffix is always the primary subject
  const dashMatch = text.match(/\s+-\s+(.+)$/)
  if (dashMatch) {
    const candidate = dashMatch[1].trim()
    return candidate
  }

  // "nominate/appoint X" → X is the primary subject
  const nominateMatch = text.match(/\b(?:nominat\w*|appoint\w*)\s+([A-Z][a-z]+(?:\s+[A-Z]\.?\s*)?(?:[A-Z][a-z]+)?)\b/i)
  if (nominateMatch) {
    return nominateMatch[1].trim()
  }

  // "Will X be the next Y" → X is primary
  const nextMatch = text.match(/(?:Will|be)\s+([A-Z][a-z]+(?:\s+[A-Z]\.?\s*)?(?:[A-Z][a-z]+)?)\s+(?:be\s+)?(?:the\s+)?next\b/i)
  if (nextMatch) {
    return nextMatch[1].trim()
  }

  // "Will X win/run/reach/hit..." → X is primary
  const willActMatch = text.match(/^Will\s+([A-Z][a-z]+(?:\s+[A-Z]\.?\s*)?(?:[A-Z][a-z]+)?)\s+(?:win|run|enter|launch|reach|hit|pass|be\s|go\s|defeat|beat)/i)
  if (willActMatch) {
    return willActMatch[1].trim()
  }

  // If only one entity, that's the primary
  if (allEntities.length === 1) return allEntities[0]

  // Multiple entities with no clear primary — return null (ambiguous)
  return null
}

// ── Topic Detection ──────────────────────────────────

const TOPIC_RULES = [
  { pattern: /\b(vice\s+president\w*)\b.*\b(nominat\w*|nominee)\b/i, topic: 'vp_nomination' },
  { pattern: /\b(nominat\w*|nominee)\b.*\b(vice\s+president\w*)\b/i, topic: 'vp_nomination' },
  { pattern: /\bvp\s+(nominat\w*|nominee)\b/i, topic: 'vp_nomination' },
  { pattern: /\b(nominat\w*|nominee)\b/i, topic: 'nomination' },
  { pattern: /\b(primary|caucus)\b/i, topic: 'primary' },
  { pattern: /\b(president\w*|election|elected|electoral)\b.*\b(win|won|victory)\b/i, topic: 'election' },
  { pattern: /\b(win|won)\b.*\b(president\w*|election|electoral)\b/i, topic: 'election' },
  { pattern: /\b(popular vote)\b/i, topic: 'election' },
  { pattern: /\b(electoral college|electoral vote)\b/i, topic: 'election' },
  { pattern: /\b(impeach\w*)\b/i, topic: 'impeachment' },
  { pattern: /\b(resign|step down)\b/i, topic: 'resignation' },
  // Sports
  { pattern: /\bgame\s+\d\b/i, topic: 'sports_game' },
  { pattern: /\bregular\s+time\b/i, topic: 'sports_game' },
  { pattern: /\b(series|playoff series)\b/i, topic: 'sports_series' },
  { pattern: /\b(nba|nfl|mlb|nhl)\s+(champion\w*|finals)\b/i, topic: 'sports_championship' },
  { pattern: /\b(super bowl|world series|stanley cup)\b/i, topic: 'sports_championship' },
  { pattern: /\bwin\b.*\b(championship|title|cup|trophy|finals|premier league|champions league|la liga|serie a|bundesliga)\b/i, topic: 'sports_championship' },
  { pattern: /\b(championship|title|cup|trophy|finals)\b.*\bwin\b/i, topic: 'sports_championship' },
  { pattern: /\b(world cup|copa america|euros)\b/i, topic: 'sports_championship' },
  { pattern: /\b(mvp|most valuable)\b/i, topic: 'sports_award' },
  { pattern: /\b(relegate|relegation|promoted|promotion)\b/i, topic: 'sports_relegation' },
  { pattern: /\b(transfer|sign\w*)\b.*\b(player|club|team)\b/i, topic: 'sports_transfer' },
  { pattern: /\b(over|under)\b.*\b(wins|points|goals|touchdowns|yards)\b/i, topic: 'sports_over_under' },
  { pattern: /\b(wins|points|goals|touchdowns|yards)\b.*\b(over|under)\b/i, topic: 'sports_over_under' },
  // Crypto
  { pattern: /\b(bitcoin|btc|ethereum|eth|solana|dogecoin|xrp|crypto)\b.*\b(price|above|below|hit|reach|exceed)\b/i, topic: 'crypto_price' },
  { pattern: /\b(price|above|below|hit|reach|exceed)\b.*\b(bitcoin|btc|ethereum|eth|solana|dogecoin|xrp|crypto)\b/i, topic: 'crypto_price' },
  // Economics
  { pattern: /\b(fed|fomc|federal reserve)\b.*\b(rate|cut|hike|raise|lower|bps|basis)\b/i, topic: 'fed_rates' },
  { pattern: /\b(rate|cut|hike|raise|lower|bps|basis)\b.*\b(fed|fomc|federal reserve)\b/i, topic: 'fed_rates' },
  { pattern: /\b(inflation|cpi|consumer price)\b/i, topic: 'inflation' },
  { pattern: /\b(recession|gdp|economic\s+(growth|contraction))\b/i, topic: 'macro' },
  { pattern: /\b(tariff\w*|trade war|import duty)\b/i, topic: 'macro' },
  { pattern: /\b(unemployment|jobs report|nonfarm)\b/i, topic: 'macro' },
  // Stock price targets
  { pattern: /\b(stock|share|TSLA|AAPL|GOOG|MSFT|AMZN|NVDA|META)\b.*\b(price|above|below|hit|reach|exceed)\b/i, topic: 'price_target' },
  { pattern: /\b(market cap|valuation)\b/i, topic: 'price_target' },
  // Corporate events
  { pattern: /\b(IPO|go\s+public)\b/i, topic: 'ipo' },
  { pattern: /\b(acquir\w*|merger|merg\w*|buyout|takeover)\b/i, topic: 'acquisition' },
  { pattern: /\b(bankrupt\w*|default\w*)\b/i, topic: 'bankruptcy' },
  // Geopolitical
  { pattern: /\b(war|invasion|military|ceasefire|peace\s+deal)\b/i, topic: 'geopolitical' },
  { pattern: /\b(annex|territory|sovereignty)\b/i, topic: 'geopolitical' },
  { pattern: /\b(prime\s+minister|chancellor|head\s+of\s+state)\b/i, topic: 'election' },
  { pattern: /\b(succeed|successor)\b/i, topic: 'election' },
  // Science / Tech
  { pattern: /\b(orbit|mars|moon|launch|starship|rocket)\b/i, topic: 'space' },
  { pattern: /\b(AGI|artificial general intelligence)\b/i, topic: 'tech' },
  { pattern: /\b(robotaxi|autonomous|self.driving)\b/i, topic: 'tech' },
  // Climate
  { pattern: /\b(temperature|warming|degrees|climate|hurricane|wildfire)\b/i, topic: 'climate' },
  // Entertainment / Culture
  { pattern: /\b(james\s+bond|007)\b/i, topic: 'entertainment' },
  { pattern: /\b(oscar|academy\s+award|golden\s+globe|grammy|emmy|nobel)\b/i, topic: 'entertainment' },
  { pattern: /\b(pope|papacy|pontiff|cardinal)\b/i, topic: 'election' },
  { pattern: /\b(nato|secretary\s+general)\b/i, topic: 'election' },
  // Science prizes
  { pattern: /\b(millennium\s+prize|fields\s+medal|turing\s+award)\b/i, topic: 'tech' },
]

function detectTopic(text) {
  for (const { pattern, topic } of TOPIC_RULES) {
    if (pattern.test(text)) return topic
  }
  // Broad fallback checks
  if (/\b(president|senate|congress|governor|mayor|democrat|republican|vote|ballot)\b/i.test(text)) return 'election'
  if (/\b(nba|nfl|mlb|nhl|mls|ufc|soccer|football|basketball|baseball|hockey)\b/i.test(text)) return 'sports_championship'
  return 'generic_unknown'
}

// ── League/Sport Detection ────────────────────────────
// detectTopic buckets every sport into one 'sports_championship'
// topic — it has no concept of WHICH sport. That let "Milwaukee Bucks
// win the NBA Finals" match "2027 Pro Baseball Champion - Milwaukee"
// purely on the shared city name and the word "Champion", since the
// event-group matcher (which synthesizes a title from each event and
// scores those against each other first) had no signal to catch that
// one event title says "NBA" and the other says "Baseball".
function detectLeague(text) {
  if (/\bnba\b/i.test(text)) return 'nba'
  if (/\bnfl\b/i.test(text)) return 'nfl'
  if (/\b(mlb|baseball)\b/i.test(text)) return 'mlb'
  if (/\bnhl\b/i.test(text)) return 'nhl'
  if (/\b(premier\s+league|\bepl\b)\b/i.test(text)) return 'premier_league'
  if (/\bla\s+liga\b/i.test(text)) return 'la_liga'
  if (/\bserie\s+a\b/i.test(text)) return 'serie_a'
  if (/\bbundesliga\b/i.test(text)) return 'bundesliga'
  if (/\bligue\s+1\b/i.test(text)) return 'ligue_1'
  if (/\bchampions\s+league\b/i.test(text)) return 'champions_league'
  if (/\bmls\b/i.test(text)) return 'mls'
  if (/\bufc\b/i.test(text)) return 'ufc'
  if (/\bbasketball\b/i.test(text)) return 'nba'
  if (/\bhockey\b/i.test(text)) return 'nhl'
  return null
}

// ── Action Detection ─────────────────────────────────

const ACTION_RULES = [
  // Order matters — more specific patterns first
  { patterns: [/\brun\s+for\b/i, /\brun\s+in\s+the\b/i, /\brunning\s+for\b/i, /\benter\s+the\s+race\b/i, /\bseek\s+(the\s+)?(presidency|nomination|office)\b/i, /\bannounc\w*\b(?:\s+\w+){0,3}\s+(run|candidacy|campaign)\b/i, /\bwho\s+will\s+run\b/i, /\bcandidat\w*/i], action: 'run_for' },
  { patterns: [/\bendors\w*/i], action: 'endorse' },
  { patterns: [/\bnominat\w*/i, /\bnominee\b/i], action: 'be_nominee' },
  // Must come before 'win' — "MVP Finalists" and "Championship
  // Qualifiers" are a different, much higher-probability claim than
  // actually winning, but both previously fell to action:'unknown'
  // (no pattern matched "finalist"/"qualifier"), so the mismatch with
  // the other side's 'win' only drew a token 2-point penalty instead
  // of being recognized as a different claim entirely.
  { patterns: [/\bfinalists?\b/i, /\bqualifiers?\b/i, /\bqualify\b/i], action: 'finalist' },
  { patterns: [/\bwin\b/i, /\bwinner\b/i, /\bchampion\b/i, /\bwon\b/i, /\bvictory\b/i, /\bdefeat\b/i], action: 'win' },
  { patterns: [/\belect\w*/i, /\bvote\b/i], action: 'win' }, // "elected" = win variant
  { patterns: [/\b(hit|reach|exceed|surpass|pass)\b/i], action: 'reach' },
  { patterns: [/\b(above|over|more\s+than|higher\s+than|greater\s+than)\b/i], action: 'above' },
  { patterns: [/\b(below|under|less\s+than|lower\s+than|fewer\s+than)\b/i], action: 'below' },
  { patterns: [/\b(cut|decrease|lower|reduc)\w*\b/i], action: 'decrease' },
  { patterns: [/\b(hike|increase|raise)\w*\b/i], action: 'increase' },
  { patterns: [/\b(ban|prohibit|outlaw)\w*/i], action: 'ban' },
  { patterns: [/\b(resign|step\s+down|leave\s+office|quit)\b/i], action: 'resign' },
  { patterns: [/\bimpeach\w*/i], action: 'impeach' },
  { patterns: [/\b(launch|deliver|release|ship|deploy)\b/i], action: 'launch' },
  { patterns: [/\b(land\s+on|orbit|visit)\b/i], action: 'land' },
  { patterns: [/\b(acquir\w*|merger|merg\w*|buyout|takeover)\b/i], action: 'acquire' },
  { patterns: [/\bIPO\b/i, /\bgo\s+public\b/i], action: 'ipo' },
  { patterns: [/\b(bankrupt\w*|default\w*)\b/i], action: 'bankrupt' },
  { patterns: [/\b(relegate|relegation)\w*/i], action: 'relegate' },
  { patterns: [/\b(promot)\w*\b/i], action: 'promote' },
  { patterns: [/\b(transfer|sign|signing)\b/i], action: 'transfer' },
  { patterns: [/\b(happen|occur|take\s+place)\b/i], action: 'happen' },
]

function detectAction(text) {
  // Handle compound phrases first
  // "win the nomination/primary" = be_nominee, not win
  if (/\bwin\b.{0,30}\b(nominat|primary)\b/i.test(text)) return 'be_nominee'
  // "win the election/presidency" = win (election win)
  if (/\bwin\b.{0,30}\b(election|president)\b/i.test(text)) return 'win'

  for (const { patterns, action } of ACTION_RULES) {
    for (const p of patterns) {
      if (p.test(text)) return action
    }
  }
  return 'unknown'
}

// ── Numeric Target Extraction ────────────────────────

function extractNumericTarget(text) {
  // Dollar amounts: $100K, $1M, $50,000, $100000
  const dollarMatch = text.match(/\$\s*([\d,.]+)\s*([KMBkmb])?/i)
  if (dollarMatch) {
    let val = parseFloat(dollarMatch[1].replace(/,/g, ''))
    const suffix = (dollarMatch[2] || '').toUpperCase()
    if (suffix === 'K') val *= 1_000
    if (suffix === 'M') val *= 1_000_000
    if (suffix === 'B') val *= 1_000_000_000
    return val
  }

  // Percentage: 4%, 3.5 percent
  const pctMatch = text.match(/([\d.]+)\s*(%|percent)/i)
  if (pctMatch) return parseFloat(pctMatch[1])

  // BPS: 25 bps, 50 basis points
  const bpsMatch = text.match(/(\d+)\s*(bps|basis\s+points)/i)
  if (bpsMatch) return parseFloat(bpsMatch[1])

  // Large round numbers in context: "above 100000", "hit 150K" — but
  // NOT a number that's actually part of an index's own name ("S&P
  // 500", "Nasdaq 100", "Dow 30"). Without this exclusion, "500" gets
  // read off "S&P 500" appearing in either side's text (even just in
  // a rules/description blurb) as if it were an actual price target,
  // letting two markets that both merely *mention* the S&P 500 match
  // on a false "same target" bonus regardless of what they're about.
  if (/\b(s&p|nasdaq|dow(\s+jones)?)\s+\d{2,4}\b/i.test(text)) {
    const strippedText = text.replace(/\b(s&p|nasdaq|dow(\s+jones)?)\s+\d{2,4}\b/gi, '')
    return extractNumericTarget(strippedText)
  }
  const numMatch = text.match(/\b(\d{3,})\s*([KMBkmb])?\b/)
  if (numMatch) {
    const suffix = (numMatch[2] || '').toUpperCase()
    // A bare 4-digit number that looks like a year (e.g. "2027") isn't a
    // magnitude target — it's already captured by yearInText. Treating it
    // as one causes completely unrelated "before 2027" markets across
    // different topics to falsely match on "same target".
    if (!suffix && /^20[2-3]\d$/.test(numMatch[1])) return null
    let val = parseFloat(numMatch[1])
    if (suffix === 'K') val *= 1_000
    if (suffix === 'M') val *= 1_000_000
    if (suffix === 'B') val *= 1_000_000_000
    if (val >= 100) return val // Only meaningful targets
  }

  return null
}

// Small counts ("9 rate cuts", "0 dissenting votes", "4 launches") never
// clear extractNumericTarget's \d{3,} floor, which was built for
// magnitudes like prices — so two markets differing only in the count
// they're asking about ("9 Fed rate cuts" vs "0 rate cuts") got no
// numeric-mismatch signal at all. Scoped specifically to counting nouns
// to avoid misfiring on coincidental small numbers elsewhere in the text
// (e.g. "Top 3 song", "Group of 7").
// Normalizes a matched counting noun to a stable key ("cuts" and "rate
// cuts" both mean the same thing; "shutdowns" and "solutions" don't).
function normalizeCountNoun(noun) {
  const n = noun.toLowerCase().replace(/s$/, '')
  if (n === 'rate cut' || n === 'cut') return 'cut'
  if (n === 'rate hike' || n === 'hike') return 'hike'
  return n
}

function extractCountTarget(text) {
  const NOUN_GROUP = '(cuts?|hikes?|rate cuts?|rate hikes?|dissenting votes?|votes?|launches?|times?|meetings?|shutdowns?|solutions?)'
  // Explicit digits take priority — more reliable than inferring "zero"
  // from loose phrasing, and avoids a boilerplate "...resolves NO if
  // zero cuts occur" line buried in a market's rules text silently
  // overriding an explicit subtitle count like "- 2 cuts".
  const match = text.match(new RegExp(`\\b(\\d{1,3})\\s*(?:\\+|or more|or fewer|or less)?\\s*${NOUN_GROUP}\\b`, 'i'))
  if (match) return { value: parseInt(match[1], 10), noun: normalizeCountNoun(match[2]) }

  // "no rate cuts" / "zero dissenting votes" / "no Fed rate hikes" —
  // allow up to two words between "no/zero" and the counting noun so
  // phrasing like "no Fed rate cuts" (not just "no rate cuts") matches.
  const zeroMatch = text.match(new RegExp(`\\b(no|zero)\\b(?:\\s+\\w+){0,2}\\s+${NOUN_GROUP}\\b`, 'i'))
  if (zeroMatch) return { value: 0, noun: normalizeCountNoun(zeroMatch[2]) }
  return null
}

// ── Narrowing Qualifier Detection ────────────────────
// "Will Google have the best AI model" vs "best CODING model - Google"
// share an entity and a date but ask fundamentally different-scope
// questions — one about general AI capability, one specifically about
// coding. No existing signal (topic/action/scope) catches a narrowing
// adjective present on one side and absent on the other, so the
// shared-entity bonus went uncontested. This was the single most
// recurring false-positive pattern found auditing live matches.
const QUALIFIER_WORDS = [
  'coding', 'code', 'math', 'reasoning', 'image', 'video', 'audio',
  'agentic', 'multimodal', 'open-source', 'open source', 'chinese',
  'enterprise', 'benchmark',
]

function extractQualifiers(text) {
  const lower = text.toLowerCase()
  const found = new Set()
  for (const w of QUALIFIER_WORDS) {
    if (lower.includes(w)) found.add(w)
  }
  return found
}

// ── Polarity Detection ───────────────────────────────

function detectPolarity(text) {
  if (/\bnot\b/i.test(text) || /\bwon't\b/i.test(text) || /\bwill\s+not\b/i.test(text) ||
      /\bfail\s+to\b/i.test(text) || /\bnever\b/i.test(text)) {
    return 'negative'
  }
  return 'positive'
}

// ── Date Bucket ──────────────────────────────────────

function buildDateBucket(endDate) {
  if (!endDate) return null
  const d = new Date(endDate)
  if (isNaN(d.getTime())) return null
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// Extract year mentioned in question text
function extractYearFromText(text) {
  const match = text.match(/\b(20[2-3]\d)\b/)
  return match ? match[1] : null
}

// Extract month mentioned in question text
function extractMonthFromText(text) {
  const monthMap = {
    'january': '01', 'jan': '01', 'february': '02', 'feb': '02',
    'march': '03', 'mar': '03', 'april': '04', 'apr': '04',
    'may': '05', 'june': '06', 'jun': '06', 'july': '07', 'jul': '07',
    'august': '08', 'aug': '08', 'september': '09', 'sep': '09',
    'october': '10', 'oct': '10', 'november': '11', 'nov': '11',
    'december': '12', 'dec': '12',
  }
  const match = text.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\b/i)
  if (match) return monthMap[match[1].toLowerCase()] || null
  return null
}

// ── Election Stage Detection ──────────────────────────
// Prevents "win the general election" from matching "announce a
// candidacy", "win a state primary", or "be endorsed" for the same
// person — detectAction/detectTopic alone treat these as the same
// claim (shared entity + shared "election" topic + often even the
// same 'win' action, since "primary winner" and "announce a run"
// both slip past ACTION_RULES in ways that don't distinguish them).
// This is an independent, stricter signal: these are different claims
// about the same person, not different phrasings of the same claim.

function detectElectionStage(text) {
  if (/\bendors\w*/i.test(text)) return 'endorsement'
  if (/\b(primary|caucus)\b/i.test(text)) return 'primary_or_caucus'
  if (/\b(nominat\w*|nominee)\b/i.test(text)) return 'nomination'
  if (/\bannounc\w*\b(?:\s+\w+){0,3}\s+(run|candidacy|campaign)\b/i.test(text)) return 'announce_candidacy'
  if (/\bwho\s+will\s+run\b/i.test(text) || /\brun\s+for\s+president\b/i.test(text)) return 'announce_candidacy'
  if (/\b(general\s+election|presidential\s+election|win\s+the\s+presidency|us\s+presidential\s+election)\b/i.test(text)) return 'general_election'
  return null
}

// ── Scope Detection (tournament vs group vs match) ───
// Prevents "Win World Cup" from matching "Win Group B of World Cup"

function detectScope(text) {
  // Group stage: "Group A", "Group B", "group stage"
  if (/\bgroup\s+[A-Za-z]\b/i.test(text)) return 'group'
  if (/\bgroup\s+stage\b/i.test(text)) return 'group'
  // Knockout rounds
  if (/\bround\s+of\s+\d+\b/i.test(text)) return 'knockout'
  if (/\bquarterfinal\w*\b/i.test(text)) return 'knockout'
  if (/\bsemifinal\w*\b/i.test(text)) return 'knockout'
  if (/\bsemi-final\w*\b/i.test(text)) return 'knockout'
  if (/\b(third|3rd)\s+place\b/i.test(text)) return 'knockout'
  // Specific match: "vs", "match", "game"
  if (/\bvs\.?\b/i.test(text)) return 'match'
  if (/\bgame\s+\d\b/i.test(text)) return 'match'
  // Conference / division
  if (/\b(afc|nfc|eastern|western|atlantic|pacific|central|southeast|northwest|southwest)\s+(conference|division|champion\w*|winner|final\w*)\b/i.test(text)) return 'division'
  if (/\b(conference|division)\s+(champion\w*|winner|final\w*)\b/i.test(text)) return 'division'
  // Explicit "win the [tournament]" with no sub-qualifier = tournament scope
  if (/\bwin\b.*\b(world cup|championship|title|cup|trophy|super bowl|world series|stanley cup|premier league|champions league|finals)\b/i.test(text)) return 'tournament'
  if (/\b(world cup|championship|super bowl|world series|stanley cup)\b.*\b(winner|champion)\b/i.test(text)) return 'tournament'
  return null
}

// ── Keyword Extraction ───────────────────────────────

function extractKeywords(text) {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !STOPWORDS.has(w))
}

// ── Main Fingerprint Builder ─────────────────────────

export function buildFingerprint(market) {
  const q = market.question || ''
  const desc = market.description || ''
  const combined = `${q} ${desc}`

  const qEntities = extractEntities(q)
  const descEntities = desc ? extractEntities(desc) : []
  const seen = new Set(qEntities.map(e => e.toLowerCase()))
  const allEntities = [...qEntities]
  for (const e of descEntities) {
    if (!seen.has(e.toLowerCase())) {
      seen.add(e.toLowerCase())
      allEntities.push(e)
    }
  }

  const primaryEntity = extractPrimaryEntity(q, qEntities)
  const topic = detectTopic(combined)
  const league = detectLeague(combined)
  const action = detectAction(q)
  const scope = detectScope(q)
  const electionStage = detectElectionStage(q)
  const qualifiers = extractQualifiers(combined)
  const dateBucket = buildDateBucket(market.endDate)
  const yearInText = extractYearFromText(combined)
  const monthInText = extractMonthFromText(combined)
  const numericTarget = extractNumericTarget(combined)
  // Question text only, not combined with description — a market's
  // rules/description often restates the resolution criteria in ways
  // that incidentally contain "zero"/"no" phrasing unrelated to the
  // actual count being asked about (e.g. "...resolves NO if zero cuts
  // occur"), which would silently override an explicit count elsewhere.
  const countTarget = extractCountTarget(q)
  const polarity = detectPolarity(q)
  const qKeywords = extractKeywords(q)
  const descKeywords = desc ? extractKeywords(desc).slice(0, 10) : []
  const kwSet = new Set(qKeywords)
  for (const kw of descKeywords) kwSet.add(kw)
  const keywords = [...kwSet]

  return {
    entity: primaryEntity,
    allEntities,
    topic,
    league,
    action,
    scope,
    electionStage,
    qualifiers,
    dateBucket,
    yearInText,
    monthInText,
    numericTarget,
    countTarget,
    polarity,
    keywords,
    _question: q,
    _source: market.source || null,
  }
}

// ── Category (kept for UI display) ───────────────────

export function categorize(question) {
  const q = question.toLowerCase()
  if (/trump|biden|harris|vance|desantis|haley|ramaswamy|newsom|rfk|kennedy|buttigieg|walz|rubio|sanders|president|democrat|republican|senate|congress|governor|elect|vote|political|party|nomination|nominee|impeach|speaker|cabinet|scotus|supreme court|white house|doge\b.*government|government\b.*efficiency/.test(q)) return 'US Politics'
  if (/pope|nato|eu\b|ukraine|russia|china|iran|israel|regime|war\b|ceasefire|sanction|territory|annex|greenland|gaza|palestine|putin|zelensky|modi|trudeau|starmer|macron|scholz|merz|netanyahu|xi jinping|north korea|south korea|syria|lebanon|taiwan|un\b|united nations|opec/.test(q)) return 'World Politics'
  if (/bitcoin|btc|ethereum|eth\b|crypto|token|defi|nft|solana|dogecoin|ripple|xrp|stablecoin|blockchain|cardano|litecoin|chainlink|polkadot|avalanche|pepe coin|sui\b.*crypto/.test(q)) return 'Crypto'
  if (/fed\b|federal reserve|fomc|interest rate|rate cut|rate hike|gdp|inflation|recession|economy|cpi|jobs|unemployment|tariff|debt|default|treasury|bond|s&p|dow|nasdaq|stock market|nonfarm|trade war/.test(q)) return 'Economics'
  if (/spacex|starship|apple|google|openai|ai\b|artificial intelligence|tech|iphone|tesla|microsoft|meta\b|amazon|nvidia|robotaxi|autonomous|chatgpt|agi|anthropic|bytedance|tiktok ban/.test(q)) return 'Tech & AI'
  if (/nfl|nba|mlb|nhl|mls|ufc|world cup|champion|super bowl|sport|premier league|champions league|la liga|serie a|bundesliga|finals|playoff|mvp|lakers|celtics|warriors|knicks|76ers|bucks|heat|nuggets|suns|mavericks|thunder|timberwolves|cavaliers|chiefs|eagles|49ers|cowboys|ravens|bills|lions|dolphins|bengals|packers|steelers|yankees|dodgers|braves|astros|phillies|mets|oilers|panthers|maple leafs|arsenal|chelsea|liverpool|manchester|real madrid|barcelona|bayern|psg|juventus|dortmund|wimbledon|us open|french open|australian open|march madness|ncaa|stanley cup|world series|lebron|mahomes|messi|ronaldo|ohtani|haaland|mbappe|curry|jokic|doncic|giannis|mcdavid/.test(q)) return 'Sports'
  if (/mars|moon|orbit|nasa|rocket|launch|asteroid|satellite|cern|fusion|quantum|vaccine|pandemic|virus|disease|webb telescope/.test(q)) return 'Science & Space'
  if (/climate|temperature|weather|hurricane|carbon|warming|degrees|wildfire|drought|flood|sea level|emission/.test(q)) return 'Climate'
  if (/oscar|grammy|emmy|movie|film|album|music|concert|netflix|disney|tiktok|youtube|celebrity|kardashian|taylor swift|beyonce|james bond|007|nobel|golden globe/.test(q)) return 'Entertainment'
  if (/ipo|acquire|merger|bankrupt|valuation|startup|revenue|profit|market cap|stock|shares|ceo|company|palantir|coinbase|robinhood|stripe|uber|sec\b.*crypto|sec\b.*etf/.test(q)) return 'Business'
  return 'Other'
}
