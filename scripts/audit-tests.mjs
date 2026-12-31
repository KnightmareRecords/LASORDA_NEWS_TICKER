import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

// Bundle the actual TS modules so these regressions run without a browser or remote services.
let loads = 0;
async function source(file, env = {}) {
  globalThis.__tickerAuditEnv = env;
  const result = await build({
    entryPoints: [file], bundle: true, write: false, platform: 'node', format: 'esm',
    plugins: [{ name: 'test-bindings', setup(builder) {
      builder.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'bindings', namespace: 'test' }));
      builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const env = globalThis.__tickerAuditEnv;' }));
    } }],
  });
  // Identical code would be served from Node's import cache with an earlier test's env, so make each load unique.
  return import(`data:text/javascript;base64,${Buffer.from(`${result.outputFiles[0].text}\n// load ${loads++}`).toString('base64')}`);
}

const { mixHeadlines } = await source('lib/mix.ts');
const { parseMediaRange } = await source('lib/media-range.ts');
const { createSceneWaiter, createJsonPoller } = await source('lib/ticker-runtime.ts');
const { parseScoreboard, groupScores } = await source('lib/scores.ts');
const { readJsonObject } = await source('lib/request-body.ts');

await test('malformed JSON bodies cannot crash field validators', async () => {
  for (const body of ['null', '[]', '12', '"text"', '{broken']) {
    assert.deepEqual(await readJsonObject(new Request('https://ticker.test', { method: 'POST', body })), {});
  }
  assert.deepEqual(await readJsonObject(new Request('https://ticker.test', { method: 'POST', body: '{"text":"hello"}' })), { text: 'hello' });
});

await test('all custom announcements survive empty, short, and long feeds', () => {
  for (const count of [0, 1, 3, 4, 8, 40]) {
    const feed = Array.from({ length: count }, (_, i) => `feed-${i}`);
    const result = mixHeadlines(feed, ['custom-a', 'custom-b', 'custom-c'], ['next']);
    assert.equal(result[0], 'next');
    for (const item of [...feed, 'custom-a', 'custom-b', 'custom-c']) assert.ok(result.includes(item));
  }
});

await test('skipped scene timer cannot erase a subsequent scene hook', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const waiter = createSceneWaiter();
  const hook = { current: null };
  const first = waiter.wait(30_000, hook);
  t.mock.timers.tick(3000);
  hook.current();
  await first;
  const second = waiter.wait(60_000, hook);
  const skipSecond = hook.current;
  t.mock.timers.tick(30_000);
  assert.equal(hook.current, skipSecond);
  hook.current();
  await second;
  assert.equal(hook.current, null);
  waiter.cancel();
});

await test('cycle cancellation settles pending waits and releases hooks', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const waiter = createSceneWaiter();
  const hook = { current: null };
  const pending = waiter.wait(30_000, hook);
  waiter.cancel();
  await pending;
  assert.equal(hook.current, null);
});

await test('polls deduplicate slow requests, abort, and allow recovery', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', (_url, { signal }) => {
    calls++;
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  });
  const poll = createJsonPoller(20);
  const first = poll('/scores');
  assert.equal(poll('/scores'), first);
  await assert.rejects(first, /aborted/);
  assert.equal(calls, 1);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ recovered: true }));
  assert.deepEqual(await poll('/scores'), { recovered: true });
});

await test('media byte ranges support suffix, open end, clamping, and invalid requests', () => {
  assert.deepEqual(parseMediaRange('bytes=0-9', 100), { offset: 0, length: 10 });
  assert.deepEqual(parseMediaRange('bytes=90-', 100), { offset: 90, length: 10 });
  assert.deepEqual(parseMediaRange('bytes=-10', 100), { offset: 90, length: 10 });
  assert.deepEqual(parseMediaRange('bytes=90-999', 100), { offset: 90, length: 10 });
  assert.deepEqual(parseMediaRange('bytes=-999', 100), { offset: 0, length: 100 });
  for (const value of ['bytes=100-', 'bytes=9-1', 'bytes=-0', 'bytes=-', 'bytes=0-1,3-4', 'bytes=9007199254740992-']) {
    assert.equal(parseMediaRange(value, 100), null, value);
  }
});

await test('malformed and incomplete scoreboards fail quietly', () => {
  for (const value of [null, {}, { events: null }, { events: [null, {}, { id: 'bad', date: 'bad' }] }]) {
    assert.deepEqual(parseScoreboard('NBA', value, Date.now()), []);
  }
});

await test('AI cache failure does not take down custom headlines or original news', async (t) => {
  const env = { DB: { prepare(sql) { return {
    bind() { return this; },
    first: async () => ({ feedUrl: 'https://example.com/audit-feed', feedLabel: 'NEWS', aiSummaries: 1 }),
    all: async () => {
      if (sql.includes('FROM ai_lines')) throw new Error('AI cache unavailable');
      return { results: [{ id: 1, text: 'Live card breaks', placement: 'rotation', team: null, tag: null }] };
    },
  }; } } };
  t.mock.method(globalThis, 'fetch', async () => new Response('<rss><channel><item><guid>audit</guid><title>Dodgers win 4-2</title></item></channel></rss>'));
  const { GET } = await source('app/api/headlines/route.ts', env);
  const response = await GET(new Request('https://ticker.test/api/headlines'));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.ok(data.headlines.some((item) => item.text === 'Live card breaks'));
  assert.ok(data.headlines.some((item) => item.text === 'Dodgers win 4-2'));
  assert.ok(data.ai.error);
});


await test('scores are grouped by sport, sports with live games first', () => {
  const side = { abbr: 'X', score: '1', team: null, logo: null, rank: null, winner: false };
  const game = (id, league, state, start) => ({ id, league, state, detail: '', away: side, home: side, start });
  const mixed = [
    game('a', 'NBA', 'final', 1), game('b', 'NHL', 'live', 2), game('c', 'NBA', 'live', 3),
    game('d', 'NFL', 'upcoming', 9), game('e', 'NHL', 'final', 4), game('f', 'NBA', 'upcoming', 8), game('g', 'NFL', 'final', 5),
  ];
  const order = groupScores(mixed).map((item) => `${item.league}:${item.id}`);
  // NBA and NHL have live games, so they lead (in the usual league order); NFL follows. No league appears twice.
  assert.deepEqual(order, ['NBA:c', 'NBA:a', 'NBA:f', 'NHL:b', 'NHL:e', 'NFL:g', 'NFL:d']);
  const many = Array.from({ length: 30 }, (_, index) => game(`n${index}`, 'NBA', 'final', index));
  assert.equal(groupScores([...many, game('h', 'NHL', 'final', 1)]).filter((item) => item.league === 'NBA').length, 15);
});

const { summarizeStory, startsWithTeam } = await source('lib/ai-summary.ts');

await test('AI lines never open with the team already shown on the panel', async () => {
  assert.equal(startsWithTeam('Cardinals trade Jacoby Brissett to Ravens', 'nfl-ari'), true);
  assert.equal(startsWithTeam('Arizona Cardinals trade QB', 'nfl-ari'), true);
  assert.equal(startsWithTeam('The Cardinals trade QB', 'nfl-ari'), true);
  assert.equal(startsWithTeam('UM star Toney has ankle sprain', 'ncaa-um'), true);
  assert.equal(startsWithTeam('Jacoby Brissett traded to Ravens', 'nfl-ari'), false);
  assert.equal(startsWithTeam('Cardinals trade QB', null), false);

  const story = 'The Arizona Cardinals are finalizing a trade that sends quarterback Jacoby Brissett to the Baltimore Ravens, sources said.';
  const fakeAi = (replies) => {
    const calls = [];
    return { calls, run: async (_model, input) => { calls.push(input.messages); return { response: replies[calls.length - 1] }; } };
  };
  // First line opens with the team -> one retry, reworded line airs.
  const good = fakeAi(['KIND: NEWS\nTEAM: Cardinals\nLINE: Cardinals trade Jacoby Brissett to Ravens', 'KIND: NEWS\nTEAM: Cardinals\nLINE: Jacoby Brissett traded to Ravens']);
  const first = await summarizeStory(good, story);
  assert.equal(good.calls.length, 2);
  assert.deepEqual(first, { status: 'ok', result: { line: 'Jacoby Brissett traded to Ravens', team: 'nfl-ari' } });

  // Retry invents a name (fails the safety check) -> the first, safe line airs; never a fragment.
  const bad = fakeAi(['KIND: NEWS\nTEAM: Cardinals\nLINE: Cardinals trade Jacoby Brissett to Ravens', 'KIND: NEWS\nTEAM: Cardinals\nLINE: Brissett dealt to Ravens for Lamar Jackson']);
  const second = await summarizeStory(bad, story);
  assert.equal(second.status === 'ok' && second.result.line, 'Cardinals trade Jacoby Brissett to Ravens');

  // A line that already avoids the team needs no second call.
  const once = fakeAi(['KIND: NEWS\nTEAM: Cardinals\nLINE: Jacoby Brissett headed to Ravens']);
  await summarizeStory(once, story);
  assert.equal(once.calls.length, 1);
});

await test('college stories get college teams; lines without a panel still say who', async () => {
  const fakeAi = (replies) => {
    const calls = [];
    return { calls, run: async (_model, input) => { calls.push(input.messages); return { response: replies[calls.length - 1] }; } };
  };
  // ESPN college story: the AI says "Hurricanes" -> Miami (UM), never Carolina's NHL team.
  const toney = "Notre Dame is preparing for multiple scenarios for Saturday's showdown with Miami following news of an ankle injury to Hurricanes star receiver Malachi Toney.";
  const college = await summarizeStory(fakeAi(['KIND: NEWS\nTEAM: Hurricanes\nLINE: Malachi Toney injured ankle']), toney, { college: true });
  assert.equal(college.status === 'ok' && college.result.team, 'ncaa-um');
  const hockey = await summarizeStory(fakeAi(['KIND: NEWS\nTEAM: Hurricanes\nLINE: Seth Jarvis scores twice in win over Rangers']), 'Seth Jarvis scored twice as the Carolina Hurricanes beat the New York Rangers.', {});
  assert.equal(hockey.status === 'ok' && hockey.result.team, 'nhl-car');

  // No panel for LIV Golf: a line without the subject is reworded once to name it.
  const liv = "LIV Golf confirmed it is winding down operations after the league couldn't get the necessary financial commitment and player support to proceed with LIV 2.0.";
  const fixed = fakeAi(['KIND: NEWS\nTEAM: LIV Golf\nLINE: Operations being wound down due to financial issues', 'KIND: NEWS\nTEAM: LIV Golf\nLINE: LIV Golf winding down operations']);
  const livOutcome = await summarizeStory(fixed, liv, {});
  assert.equal(fixed.calls.length, 2);
  assert.deepEqual(livOutcome, { status: 'ok', result: { line: 'LIV Golf winding down operations', team: null } });
  // Already names the subject: no second call.
  const fine = fakeAi(['KIND: NEWS\nTEAM: LIV Golf\nLINE: LIV Golf shutting down after financial trouble']);
  await summarizeStory(fine, liv, {});
  assert.equal(fine.calls.length, 1);
});

const { parseFeedList, joinFeedList, mixFeeds, sameStory, MAX_FEEDS } = await source('lib/feeds.ts');

await test('several feeds are mixed by turns, duplicates across sites air once', () => {
  // Old single-address setting still works; blank lines and repeats are dropped; capped.
  assert.deepEqual(parseFeedList('https://www.espn.com/espn/rss/news'), ['https://www.espn.com/espn/rss/news']);
  assert.deepEqual(parseFeedList(' https://a.com/rss \n\nhttps://b.com/rss\r\nhttps://a.com/rss '), ['https://a.com/rss', 'https://b.com/rss']);
  assert.equal(parseFeedList(Array.from({ length: 12 }, (_, i) => `https://f${i}.com/rss`).join('\n')).length, MAX_FEEDS);
  assert.equal(joinFeedList(['https://a.com/rss', '', 'https://b.com/rss']), 'https://a.com/rss\nhttps://b.com/rss');

  // The same story syndicated by two sites; different stories about the same player are kept.
  assert.equal(sameStory('An investigation regarding the Jalen Hurts situation has not begun', 'Investigation regarding Jalen Hurts situation has not begun, per report'), true);
  assert.equal(sameStory('Kyler Murray out Monday with hamstring injury', 'Vikings to start Carson Wentz against Bills'), false);
  assert.equal(sameStory('Kyler Murray out Monday with hamstring injury', 'Kyler Murray throws for 300 yards in win'), false);

  const nfl = [{ id: 'n1', title: 'Kyler Murray out Monday with hamstring injury' }, { id: 'n2', title: 'Rams sign K Joshua Karty to 53-man roster' }];
  const nba = [{ id: 'b1', title: 'Victor Wembanyama posts 52 points' }, { id: 'b2', title: 'Kyler Murray ruled out Monday with hamstring injury' }];
  const nhl = [{ id: 'h1', title: 'Samberg lifts Jets past Canadiens in overtime' }];
  // Takes turns between feeds; the second Murray story (other site) is dropped.
  assert.deepEqual(mixFeeds([nfl, nba, nhl], 12).map((item) => item.id), ['n1', 'b1', 'h1', 'n2']);
  // Per-feed limit applies before mixing.
  assert.deepEqual(mixFeeds([nfl, nba, nhl], 1).map((item) => item.id), ['n1', 'b1', 'h1']);
});

const { detectTeam } = await source('lib/teams.ts');

await test('a team named as the opponent never becomes the panel', () => {
  const key = (text, context) => detectTeam(text, context)?.key ?? null;
  assert.equal(key('Kyler Murray out for Monday vs. Bills, week-to-week with hamstring injury'), null);
  assert.equal(key('Samberg lifts Jets past Canadiens 5-4 with OT goal'), 'nhl-wpg');
  assert.equal(key('Bills beat Jets 30-10'), 'nfl-buf');
  assert.equal(key('Hurts makes appearance at Eagles facility'), 'nfl-phi');
  assert.equal(key('Miami star Toney out against Notre Dame', { college: true }), 'ncaa-um');
});

const { sportLabel, isCollegeSport } = await source('lib/sports.ts');

await test('stories without a team panel show their sport instead of NEWS', () => {
  assert.equal(sportLabel({ link: 'https://www.espn.com/golf/story/_/id/1/x' }, 'NEWS'), 'GOLF');
  assert.equal(sportLabel({ link: 'https://www.nbcsports.com/nfl/profootballtalk/rumor-mill/news/x' }, 'NEWS'), 'NFL');
  // Yahoo addresses have no section; the feed itself says the sport.
  assert.equal(sportLabel({ link: 'https://sports.yahoo.com/articles/x-123.html', feedUrl: 'https://sports.yahoo.com/college-football/rss/' }, 'NEWS'), 'COLLEGE FB');
  assert.equal(sportLabel({ link: 'https://sports.yahoo.com/articles/x.html', feedUrl: 'https://sports.yahoo.com/rss/', title: 'Lomachenko signs multi-year deal with Top Rank' }, 'NEWS'), 'BOXING');
  assert.equal(sportLabel({ title: 'LIV Golf to shut down after 5-year run' }, 'NEWS'), 'GOLF');
  assert.equal(sportLabel({ title: 'Liverpool facing huge transfer decision' }, 'NEWS'), 'SOCCER');
  assert.equal(sportLabel({ title: 'Something with no sport words' }, 'NEWS'), 'NEWS');
  assert.equal(isCollegeSport('COLLEGE FB'), true);
  assert.equal(isCollegeSport('NFL'), false);
});

const { panelColors, TEAMS_BY_KEY } = await source('lib/teams.ts');

await test('Lightning panel is flipped so its navy logo shows', () => {
  assert.deepEqual(panelColors(TEAMS_BY_KEY.get('nhl-tbl')), { background: '#FFFFFF', text: '#002868' });
});

const { teamFromPlayers, normalizePlayerName } = await source('lib/players.ts');

await test('a story naming only a player gets that player\'s team (last resort)', () => {
  const roster = { 'kyler murray': 'nfl-min', 'carson wentz': 'nfl-min', 'lebron james': 'nba-lal', 'ronald acuna': 'mlb-atl' };
  assert.equal(teamFromPlayers('Kyler Murray out for Monday vs. Bills, week-to-week with hamstring injury', roster), 'nfl-min');
  assert.equal(teamFromPlayers('Vikings QB Carson Wentz will start', roster), 'nfl-min');
  // A player named as the opponent doesn't count.
  assert.equal(teamFromPlayers('Rookie held to 12 points against LeBron James', roster), null);
  // Accents and suffixes are ignored.
  assert.equal(normalizePlayerName('Ronald Acuña Jr.'), 'ronald acuna');
  assert.equal(teamFromPlayers('Ronald Acuña Jr. homers twice', roster), 'mlb-atl');
  assert.equal(teamFromPlayers('Nobody we know signs a deal', roster), null);
  // The real generated roster loads and knows current players.
  assert.equal(teamFromPlayers('Kyler Murray out with hamstring injury'), 'nfl-min');
});

await test('UM only when the story is about Miami (Fla.): not Miami (OH), other schools or Miami as the opponent', () => {
  const college = { college: true };
  const key = (text, context = college) => detectTeam(text, context)?.key ?? null;
  // Miami (Ohio) and other schools that contain a major school's name are different schools.
  assert.equal(key('Miami (OH) RedHawks beat Ohio 27-20 to stay unbeaten in MAC play.'), null);
  assert.equal(key('Miami (Ohio) quarterback Dequan Finn threw for 300 yards.'), null);
  assert.equal(key('Washington State quarterback John Mateer threw three touchdowns.'), null);
  assert.equal(key('Oregon State fired its coach on Sunday.'), null);
  assert.equal(key('Texas State beat UTSA in overtime.'), null);
  // Miami named as the team that won (loss to / falling at / upset) is the opponent.
  assert.equal(key("USF's undefeated season ended with a 31-24 loss to Miami."), null);
  assert.equal(key('Memphis suffered its first loss, falling 31-24 at Miami.'), null);
  assert.equal(key('Northern Arizona upset Arizona 70-65.'), null);
  // A bare "Miami" needs a UM sign or another major program (2026-12-02: Puerto Rico Bowl was the RedHawks).
  assert.equal(key('Delaware and Miami will play in the inaugural Puerto Rico Bowl.'), null);
  assert.equal(key('Miami finished 8-4 and 6-2 in Mid-American Conference play; Delaware awaits in the bowl.'), null);
  assert.equal(key('Grant Moser commits to Miami.'), null);
  assert.equal(key('Grant Moser commits to Miami, picking the Hurricanes over Florida.'), 'ncaa-um');
  assert.equal(key('Miami moves up to sixth in the ACC title race.'), 'ncaa-um');
  assert.equal(key('Miami (FL) lands a four-star quarterback.'), 'ncaa-um');
  // Real Miami stories and majors with longer names still match.
  assert.equal(key("Miami star Malachi Toney has a high ankle sprain and will have surgery, sidelining the receiver for the game against Notre Dame."), 'ncaa-um');
  assert.equal(key('Miami beat Florida State 28-14 behind Carson Beck.'), 'ncaa-um');
  assert.equal(key('Ohio State quarterback Julian Sayin threw four touchdown passes.'), 'ncaa-osu');
  assert.equal(key('West Virginia beat Kansas State 24-17.'), 'ncaa-wvu');
  // Pro: Miami Dolphins stays Dolphins; the loss rule works there too.
  assert.equal(key('The Miami Dolphins placed quarterback Malik Willis on injured reserve.', {}), 'nfl-mia');
  assert.equal(key('Bills suffered a 24-10 loss to the Patriots.', {}), 'nfl-buf');
});

await test('break number goes back to One at 9 AM Pacific, summer and winter', async () => {
  const { currentBreak, latestReset } = await source('lib/break-number.ts');
  const at = (iso) => Date.parse(iso);
  // Winter (UTC-8): 9 AM is 17:00Z. Summer (UTC-7): 16:00Z.
  for (const [set, before, reset] of [
    ['2026-12-01T01:00:00Z', '2026-12-01T16:59:59.999Z', '2026-12-01T17:00:00Z'],
    ['2026-07-02T01:00:00Z', '2026-07-02T15:59:59.999Z', '2026-07-02T16:00:00Z'],
    // Clocks spring forward Mar 14 2027, fall back Nov 7 2027 (2 AM): picked the evening before.
    ['2027-03-14T04:00:00Z', '2027-03-14T15:59:59.999Z', '2027-03-14T16:00:00Z'],
    ['2027-11-07T04:00:00Z', '2027-11-07T16:59:59.999Z', '2027-11-07T17:00:00Z'],
    // Month and year ends.
    ['2027-01-01T04:00:00Z', '2027-01-01T16:59:59.999Z', '2027-01-01T17:00:00Z'],
    ['2028-03-01T04:00:00Z', '2028-03-01T16:59:59.999Z', '2028-03-01T17:00:00Z'],
  ]) {
    assert.equal(currentBreak(6, at(set), at(before)), 6, before);
    assert.equal(currentBreak(6, at(set), at(reset)), 1, reset);
    assert.equal(latestReset(at(reset)), at(reset));
    // A pick at or after 9 AM stays all day; Blank resets too.
    assert.equal(currentBreak(4, at(reset), at(reset) + 14 * 3_600_000), 4);
    assert.equal(currentBreak(0, at(set), at(before)), 0);
    assert.equal(currentBreak(0, at(set), at(reset)), 1);
  }
  // Every hour for two years: the reset is always 9 AM in Los Angeles, never in the future, at most 25 h ago.
  const la = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
  for (let now = at('2026-11-30T00:30:00Z'); now < at('2028-12-01T00:00:00Z'); now += 3_600_000) {
    const reset = latestReset(now);
    assert.equal(la.format(reset), '09:00');
    assert.ok(reset <= now && now - reset < 25 * 3_600_000);
  }
});

await test('AI hours are 2 PM to midnight Pacific, summer and winter', async () => {
  const { inAiHours } = await source('lib/ai-hours.ts');
  for (const [iso, want] of [
    ['2026-12-01T21:59:59.999Z', false], ['2026-12-01T22:00:00Z', true], ['2026-12-02T07:59:59.999Z', true], ['2026-12-02T08:00:00Z', false],
    ['2026-07-01T20:59:59.999Z', false], ['2026-07-01T21:00:00Z', true], ['2026-07-02T06:59:59.999Z', true], ['2026-07-02T07:00:00Z', false],
    // Clock-change days (Mar 14 and Nov 7, 2027).
    ['2027-03-14T20:59:59Z', false], ['2027-03-14T21:00:00Z', true], ['2027-11-07T21:59:59Z', false], ['2027-11-07T22:00:00Z', true],
  ]) assert.equal(inAiHours(Date.parse(iso)), want, iso);
});

await test('outside AI hours no AI call is made, and saved AI lines still air', async (t) => {
  for (const [now, calls] of [['2026-12-01T18:00:00Z', 0], ['2026-12-02T01:00:00Z', 1]]) {
    let asked = 0;
    let savedKey = null;
    const env = {
      AI: { run: async () => { asked++; return { response: 'KIND: NEWS\nTEAM: NONE\nLINE: Verstappen wins the Monaco race' }; } },
      DB: { prepare(sql) { let args = []; return {
        bind(...values) { args = values; return this; },
        first: async () => ({ feedUrl: `https://example.com/hours-${calls}`, feedLabel: 'NEWS', aiSummaries: 1 }),
        run: async () => ({}),
        all: async () => {
          if (!sql.includes('FROM ai_lines')) return { results: [] };
          savedKey = args.find((key) => key.includes(':saved#'));
          return { results: savedKey ? [{ storyKey: savedKey, status: 'ok', line: 'Saved line still airs', team: null }] : [] };
        },
      }; } },
    };
    const clock = t.mock.method(Date, 'now', () => Date.parse(now));
    const web = t.mock.method(globalThis, 'fetch', async () => new Response('<rss><channel><item><guid>saved</guid><title>Golfer wins the open by two strokes</title></item><item><guid>new</guid><title>Verstappen wins the Monaco race on Sunday</title></item></channel></rss>'));
    const { GET } = await source('app/api/headlines/route.ts', env);
    const data = await (await GET(new Request('https://ticker.test/api/headlines'))).json();
    clock.mock.restore(); web.mock.restore();
    assert.equal(asked, calls, now);
    assert.equal(data.ai.resting, calls === 0);
    const texts = data.headlines.map((item) => item.text);
    assert.ok(texts.includes('Saved line still airs'), now);
    assert.ok(texts.includes(calls ? 'Verstappen wins the Monaco race' : 'Verstappen wins the Monaco race on Sunday'), now);
  }
});

await test('countdown runs to 4 PM Pacific, summer, winter and clock-change days', async () => {
  const { countdownState, secondsToStart } = await source('lib/countdown.ts');
  const show = (iso) => { const { phase, clock } = countdownState(secondsToStart(Date.parse(iso))); return clock || phase; };
  // Each show time in UTC: winter, summer, spring-forward day, fall-back day, New Year's Eve.
  for (const start of ['2026-12-31T00:00:00Z', '2027-07-01T23:00:00Z', '2027-03-14T23:00:00Z', '2027-11-08T00:00:00Z', '2027-01-01T00:00:00Z']) {
    const at = (seconds) => show(new Date(Date.parse(start) + seconds * 1000).toISOString());
    assert.equal(at(-7 * 3600 - 1), 'off', start);
    assert.equal(at(-7 * 3600), '7:00:00', start);
    assert.equal(at(-3600), '1:00:00', start);
    assert.equal(at(-3599), '59:59', start);
    assert.equal(at(-0.5), '00:01', start);
    assert.equal(at(0), 'live', start);
    assert.equal(at(299.9), 'live', start);
    assert.equal(at(300), 'off', start);
    assert.equal(at(8 * 3600), 'off', start);
  }
  // Other start times: evening, just before midnight (live runs past it), just after, and early on clock-change days.
  for (const [start, minutes] of [
    ['2026-12-31T02:30:00Z', 18 * 60 + 30], ['2027-01-01T07:58:00Z', 23 * 60 + 58], ['2027-01-01T08:00:00Z', 0], ['2027-07-02T07:01:00Z', 1],
    ['2027-03-14T11:00:00Z', 4 * 60], ['2027-11-07T12:00:00Z', 4 * 60],
  ]) {
    const at = (seconds) => { const { phase, clock } = countdownState(secondsToStart(Date.parse(start) + seconds * 1000, minutes)); return clock || phase; };
    for (const [seconds, want] of [[-7 * 3600 - 1, 'off'], [-7 * 3600, '7:00:00'], [-1, '00:01'], [0, 'live'], [299, 'live'], [300, 'off']]) assert.equal(at(seconds), want, `${start} ${seconds}`);
  }
  const { minutesToField, fieldToMinutes, minutesToLabel, appearsLabel } = await source('lib/countdown.ts');
  for (let minutes = 0; minutes < 1440; minutes++) assert.equal(fieldToMinutes(minutesToField(minutes)), minutes);
  assert.equal(fieldToMinutes(''), null);
  assert.deepEqual([0, 720, 960, 1110].map(minutesToLabel), ['12:00 AM', '12:00 PM', '4:00 PM', '6:30 PM']);
  assert.deepEqual([960, 60].map(appearsLabel), ['9:00 AM', '6:00 PM']);
});

await test('countdown settings need the key, reject bad values, and never fail on air', async () => {
  const writes = [];
  let row = null;
  const DB = { prepare: (sql) => ({ args: [], bind(...args) { this.args = args; return this; }, async run() { writes.push([sql, this.args]); }, async first() { if (!row) throw new Error('database down'); return row; } }) };
  const { GET, POST } = await source('app/api/countdown/route.ts', { DB, ADMIN_TOKEN: 'secret' });
  const down = await GET();
  assert.equal(down.status, 200);
  assert.equal((await down.json()).enabled, null);
  const post = (body, key = 'secret') => POST(new Request('https://ticker.test/api/countdown', { method: 'POST', headers: { 'X-Admin-Key': key }, body: JSON.stringify(body) }));
  const own = { accentColor: '#ff0000', backgroundColor: '#000000', textColor: '#00ff00' };
  assert.equal((await post({ enabled: true }, 'wrong')).status, 401);
  for (const bad of [{}, { enabled: 'yes' }, { text: 'x'.repeat(33) }, { startMinutes: 1440 }, { startMinutes: -1 }, { startMinutes: 1.5 }, { startMinutes: '960' }, { ownColors: { ...own, textColor: 'red' } }, { ownColors: 'blue' }, { opacity: 101 }, { opacity: -1 }, { opacity: '50' }, { width: 199 }, { width: 1921 }, { height: 39 }, { height: 601 }, { height: 99.5 }, { width: '600' }, { position: 'left' }, { text: 'ok', startMinutes: null }]) {
    assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal(writes.length, 0);

  const ticker = { accentColor: '#16b8fe', backgroundColor: '#0a0e16', textColor: '#ffffff' };
  row = { enabled: 1, text: 'Hi', startMinutes: 1110, opacity: 0, ownColors: null, ...ticker };
  // Only what is sent gets written.
  await post({ enabled: false });
  assert.deepEqual(writes.at(-1), ['UPDATE ticker_settings SET countdown_enabled = ? WHERE id = 1', [0]]);
  await post({ text: '  ', startMinutes: 0, ownColors: own });
  assert.deepEqual(writes.at(-1)[1], ['Auctions start in', 0, JSON.stringify(own)]);
  await post({ opacity: 0 });
  assert.deepEqual(writes.at(-1), ['UPDATE ticker_settings SET countdown_opacity = ? WHERE id = 1', [0]]);
  assert.equal((await (await GET()).json()).opacity, 0);
  await post({ width: 1080, height: 60, position: 'top' });
  assert.deepEqual(writes.at(-1), ['UPDATE ticker_settings SET countdown_width = ?, countdown_height = ?, countdown_position = ? WHERE id = 1', [1080, 60, 'top']]);
  await post({ ownColors: null });
  assert.deepEqual(writes.at(-1)[1], [null]);
  // Own colors win; without them, or if they are damaged, the ticker's colors are used.
  for (const [stored, want] of [[null, ticker], ['{broken', ticker], [JSON.stringify(own), own]]) {
    row.ownColors = stored;
    const data = await (await GET()).json();
    assert.deepEqual([data.accentColor, data.backgroundColor, data.textColor, data.startMinutes], [want.accentColor, want.backgroundColor, want.textColor, 1110]);
  }
});

await test('countdown words and clock fit every box size, side by side in long thin ones', async () => {
  const { layoutCountdown, WIDTH_RANGE, HEIGHT_RANGE } = await source('lib/countdown-layout.ts');
  const clockEm = 3.4;
  for (let width = WIDTH_RANGE.min; width <= WIDTH_RANGE.max; width += 20) {
    for (let height = HEIGHT_RANGE.min; height <= HEIGHT_RANGE.max; height += 10) {
      for (const labelEm of [1, 8, 16, 28]) {
        const { inline, label, clock, live, gap, border } = layoutCountdown(width, height, labelEm, 4.8);
        const [w, h] = [width - 2 * border, height - 2 * border];
        const [usedW, usedH] = inline ? [label * labelEm + gap + clock * clockEm, clock] : [Math.max(label * labelEm, clock * clockEm), label + gap + clock];
        assert.ok(usedW <= w && usedH <= h && live * 4.8 <= w && live <= h && label > 0, `${width}x${height} ${labelEm}`);
      }
    }
  }
  assert.equal(layoutCountdown(600, 150, 8, 4.8).inline, false);
  assert.equal(layoutCountdown(1080, 60, 8, 4.8).inline, true);
  assert.equal(layoutCountdown(300, 300, 8, 4.8).inline, false);
});

await test('ticker size: untouched settings keep the old look; text always fits the bar', async () => {
  const { barStyle, barHeightOf, maxTextFor, textForHeight, previewSourceHeight, BAR_HEIGHT } = await source('lib/ticker-size.ts');
  for (const fontSize of [18, 25, 36]) {
    const size = { fontSize, barHeight: 0, barWidth: 0, barPosition: 'top' };
    assert.deepEqual(barStyle(size), { '--ticker-size': `${fontSize}px`, '--bar-h': 'calc(var(--ticker-size, 25px) * 1.68)', '--bar-w': '100vw', '--bar-top': '0px', '--grow': '1' });
    assert.equal(previewSourceHeight(size), 110);
  }
  assert.equal(barHeightOf({ fontSize: 25, barHeight: 0 }), 42);
  for (let height = BAR_HEIGHT.min; height <= BAR_HEIGHT.max; height++) {
    assert.ok(textForHeight(height) <= maxTextFor(height) && maxTextFor(height) * 1.35 <= height, String(height));
    // Bar plus break tab always fits the 300-tall source.
    assert.ok(height * 1.83 <= 300);
    // Oversized saved text is held to what fits.
    assert.equal(barStyle({ fontSize: 96, barHeight: height, barWidth: 0, barPosition: 'top' })['--ticker-size'], `${maxTextFor(height)}px`);
  }
});

await test('saving ticker settings keeps the size when an older page leaves it out', async () => {
  const writes = [];
  const DB = { prepare: (sql) => ({ args: [], bind(...args) { this.args = args; return this; }, async run() { writes.push([sql, this.args]); }, async first() { return { fontSize: 36, barHeight: 100, aiSummaries: 1, scoresEnabled: 0 }; } }) };
  const { PATCH } = await source('app/api/settings/route.ts', { DB, ADMIN_TOKEN: 'secret' });
  const save = async (body) => { writes.length = 0; return PATCH(new Request('https://ticker.test/api/settings', { method: 'PATCH', headers: { 'X-Admin-Key': 'secret' }, body: JSON.stringify({ feedUrl: 'https://example.com/rss', ...body }) })); };
  const answer = await (await save({ fontSize: 60 })).json();
  assert.equal(writes.length, 1);
  assert.ok(writes[0][1].includes(60));
  assert.deepEqual([answer.barHeight, answer.aiSummaries, answer.scoresEnabled], [100, true, false]);
  await save({ barHeight: 0, barWidth: 900, barPosition: 'bottom' });
  assert.deepEqual(writes[1], ['UPDATE ticker_settings SET bar_height = ?, bar_width = ?, bar_position = ? WHERE id = 1', [0, 900, 'bottom']]);
  await save({ barHeight: 161, barWidth: 599, barPosition: 'left; DROP' });
  assert.equal(writes.length, 1);
});
