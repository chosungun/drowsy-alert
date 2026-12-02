import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchIntent, hasKeyword, pickByName, looksLikeEcho, soundsLike } from '../src/lib/intent.js';
import { haversineKm, kakaoRouteUrl, kmText, nearestRestArea } from '../src/lib/restArea.js';
import { Escalator } from '../src/lib/escalation.js';
import { Coach } from '../src/lib/coach.js';
import { COACH, RADIO, REST, VOICE_CHAT } from '../src/config/alerts.js';

const AREAS = JSON.parse(readFileSync(new URL('../src/data/restAreas.json', import.meta.url), 'utf8')).areas;

test('대답 의도: 키워드 · 띄어쓰기 · 우선순위', () => {
  assert.equal(matchIntent('노래 틀어줘'), 'music');
  assert.equal(matchIntent('신나는 음악'), 'music');
  assert.equal(matchIntent('라디오 틀어 줘'), 'radio');
  assert.equal(matchIntent('에프엠 들을래'), 'radio');
  assert.equal(matchIntent('아무거나'), 'any');
  assert.equal(matchIntent('아니요 괜찮아요'), 'no');
  assert.equal(matchIntent('됐어'), 'no');
  assert.equal(matchIntent('네 좋아요'), 'yes');
  assert.equal(matchIntent('응'), 'yes');
  assert.equal(matchIntent('아니 노래 틀어 줘'), 'music'); // 고른 것이 우선
  assert.equal(matchIntent('그렇네'), null); // 한 글자 '네'는 단어 첫머리만
  assert.equal(matchIntent('음 글쎄'), null);
  assert.equal(matchIntent('노래', ['yes', 'no']), null); // L3는 네/아니만
  assert.equal(matchIntent(['음 글쎄', '음악 틀어'], ['music', 'radio', 'no', 'yes']), 'music'); // 다른 후보도 봄
  assert.ok(hasKeyword('세 개요', ['세 개']) && hasKeyword('3개', ['3']) && !hasKeyword('13개', ['3']));
});

const SONGS = [
  { name: 'Solid Yellow Line', aliases: ['솔리드', '옐로', '노란 선', '중앙선', 'solid', 'yellow'] },
  { name: 'The Night Breaks Up', aliases: ['나이트', '브레이크', '밤이', 'night', 'breaks'] },
];

test('곡·채널 고르기: 이름 · 한글 별칭 · 순서', () => {
  assert.equal(pickByName('솔리드 옐로우 라인 틀어 줘', SONGS), 0);
  assert.equal(pickByName('Solid Yellow Line', SONGS), 0);
  assert.equal(pickByName('나이트 브레이크 업', SONGS), 1);
  assert.equal(pickByName(['음', '더 나이트'], SONGS), 1); // 다른 후보도 봄
  assert.equal(pickByName('두 번째 거', SONGS), 1);
  assert.equal(pickByName('두 번째 거', SONGS, { ordinals: false }), -1);
  assert.equal(pickByName('아무거나', SONGS), -1);
  assert.equal(pickByName('음악 에프엠 틀어 줘', RADIO.stations), 0);
  assert.equal(pickByName('와이티엔', RADIO.stations), 2);
  assert.equal(pickByName('조이 포유', RADIO.stations), 3);
  assert.equal(pickByName('표준 FM', RADIO.stations), 1);
});

test('한국어 발음 영어 이름: 조금 다르게 받아 적어도 알아들음', () => {
  const st = RADIO.stations;
  assert.equal(pickByName('와이티앤 틀어줘', st), 2);
  assert.equal(pickByName('와이 티 엔', st), 2);
  assert.equal(pickByName('YTN', st), 2);
  assert.equal(pickByName('와이티이엔 틀어 줘', st), 2); // 한 글자 더 들어가도
  assert.equal(pickByName('쏠리드 엘로우 라인', SONGS), 0);
  assert.equal(pickByName('솔리트 옐로 라인', SONGS), 0);
  assert.equal(pickByName('더 나잇 브레익스 업', SONGS), 1);
  assert.equal(pickByName('나이트 브레이크섭', SONGS), 1);
  assert.equal(pickByName('노래 틀어 줘', SONGS, { ordinals: false }), -1);
  assert.equal(pickByName('라디오 틀어 줘', st, { ordinals: false }), -1);
  assert.equal(pickByName('괜찮아요', st, { ordinals: false }), -1);
  assert.ok(soundsLike('브레익', '브레이크') && !soundsLike('보이', '조이'));
});

test('말하는 중에 들은 말: Orbit 목소리(메아리)인지', () => {
  const ask = COACH.l2.ask;
  assert.ok(looksLikeEcho('노래나 라디오 틀어 드릴까요', ask));
  assert.ok(looksLikeEcho('방금 잠깐 졸았어요', ask));
  assert.ok(looksLikeEcho('노래나 라디오 털어 드릴까요', ask), '살짝 틀리게 받아 적어도');
  assert.ok(!looksLikeEcho('라디오', ask));
  assert.ok(!looksLikeEcho('노래 틀어 줘', ask));
  assert.ok(!looksLikeEcho('괜찮아요', COACH.l2.retry));
  const list = COACH.l2.askSong.replace('{list}', SONGS.map((x) => x.name).join(', '));
  assert.ok(looksLikeEcho('솔리드 옐로우 라인 더 나이트 브레이크 업', list, SONGS), '목록 읽는 소리');
  assert.ok(!looksLikeEcho('솔리드 옐로우', list, SONGS));
});

test('가까운 휴게소 + 카카오맵 길찾기 링크', () => {
  const near = nearestRestArea(REST.fakePosition, AREAS);
  assert.equal(near.name, '기흥휴게소');
  assert.ok(near.km > 3 && near.km < 8, `${near.km}`);
  assert.equal(nearestRestArea(null, AREAS), null);
  assert.equal(nearestRestArea(REST.fakePosition, []), null);
  assert.ok(Math.abs(haversineKm({ lat: 37, lng: 127 }, { lat: 38, lng: 127 }) - 111.2) < 0.5);
  assert.equal(kmText(5.46), '5.5');
  assert.equal(kmText(23.6), '24');
  const url = kakaoRouteUrl({ name: '현재 위치', lat: 37.2845, lng: 127.1053 }, { name: '기흥휴게소', lat: 37.2386, lng: 127.1027 });
  assert.equal(url, `https://map.kakao.com/link/from/${encodeURIComponent('현재 위치')},37.284500,127.105300/to/${encodeURIComponent('기흥휴게소')},37.238600,127.102700`);
  assert.match(kakaoRouteUrl(null, { name: 'A', lat: 1, lng: 2 }), /^https:\/\/map\.kakao\.com\/link\/to\/A,1\.000000,2\.000000$/);
});

test('L2 무응답: Orbit이 묻는 동안은 세지 않고, 대화가 대답 없이 끝나면 바로 L3', () => {
  const e = new Escalator({ l2Sec: 3, l3Sec: 6, recentMin: 10, noResponseSec: 10 }, 1.5);
  e.start(0, 0.8);
  assert.equal(e.tick(2000, 3.2).level, 2);
  for (let t = 2100; t <= 20000; t += 100) assert.equal(e.tick(t, 0, { hold: true }).level, 2); // 18초 묻는 중
  e.noResponse();
  const r = e.tick(20100, 0);
  assert.equal(r.level, 3);
  assert.match(r.reason, /무응답/);

  // 묻지 않는 동안에는 10초 규칙 그대로
  const f = new Escalator({ l2Sec: 3, l3Sec: 6, recentMin: 10, noResponseSec: 10 }, 1.5);
  f.start(0, 0.8);
  f.tick(2000, 3.2);
  for (let t = 2100; t < 12000; t += 100) assert.equal(f.tick(t, 0).level, 2);
  assert.equal(f.tick(12000, 0).reason, 'L2 무응답 10초');
});

/* ---------- Coach: 가짜 음성·인식·시계로 흐름 확인 ---------- */
const tickOnce = () => new Promise((r) => setImmediate(r));
const flush = async (n = 30) => { for (let i = 0; i < n; i++) await tickOnce(); };

function rig({ heard = [], listenSupported = true, open = () => true, random = () => 0, songs = SONGS, radioOk = true, slowSay = false } = {}) {
  const calls = { said: [], respond: [], noResponse: 0, music: 0, played: [], radio: [], opened: [], listens: 0, cut: 0 };
  let cutSay = null;
  let clock = 0;
  const subs = new Set();
  const monitor = {
    state: { running: false, drowsyLevel: 0 },
    subscribe: (f) => { subs.add(f); return () => subs.delete(f); },
    respond: (how) => calls.respond.push(how),
    noResponse: () => { calls.noResponse++; },
  };
  const set = (patch) => { monitor.state = { ...monitor.state, ...patch }; subs.forEach((f) => f()); };
  const coach = new Coach({
    monitor,
    alert: {
      // slowSay: 말이 길어서 듣기가 먼저 끝남 (끊기 전까지 40틱)
      say: async (t) => {
        calls.said.push(t);
        if (!slowSay) { await tickOnce(); return true; }
        let cut = false;
        cutSay = () => { cut = true; };
        for (let i = 0; i < 40 && !cut; i++) await tickOnce();
        return !cut;
      },
      setListening() {},
      quietVoice: () => { calls.cut++; cutSay?.(); },
    },
    music: {
      library: () => songs.map((s, i) => ({ index: i + 10, title: s.name, aliases: s.aliases, lib: true })), // index는 플레이어 안 번호
      play: (i) => calls.played.push(i),
      playRadio: async (st) => { calls.radio.push(st.id); return radioOk; },
      playEnergetic: () => { calls.music++; return 'beat'; },
      stop() {},
    },
    restAreas: AREAS,
    listen: () => {
      calls.listens++;
      const next = heard.shift() ?? { text: '', alts: [], error: 'no-speech' };
      return { promise: tickOnce().then(() => (typeof next === 'string' ? { text: next, alts: [], error: null } : next)), abort() {} };
    },
    listenSupported: () => listenSupported,
    warmUp: null,
    sleep: (ms) => new Promise((r) => setImmediate(() => { clock += ms; r(); })),
    now: () => clock,
    open: (u) => { calls.opened.push(u); return open(u); },
    random,
  });
  coach.getPosition = () => REST.fakePosition;
  set({ running: true });
  return { coach, calls, set, clock: () => clock };
}

test('L1: 팁 한마디 (질문 없음, 같은 팁 연속 X)', async () => {
  const { coach, calls, set } = rig();
  set({ drowsyLevel: 1 }); await flush();
  set({ drowsyLevel: 0 }); set({ drowsyLevel: 1 }); await flush();
  assert.equal(calls.said.length, 2);
  assert.ok(calls.said.every((t) => t.startsWith(COACH.l1.prefix)));
  assert.notEqual(calls.said[0], calls.said[1]);
  assert.equal(calls.listens, 0);
  assert.equal(coach.finish().tips, 2);
});

const ack = (t, name) => t.replace('{name}', name);
const fillList = (t, items) => t.replace('{list}', items.map((x) => x.name).join(', '));

test('L2: "노래 틀어 줘" → 어떤 노래? → "솔리드 옐로우" → 네, 재생할게요', async () => {
  const { coach, calls, set } = rig({ heard: ['노래 틀어 줘', '솔리드 옐로우'] });
  set({ drowsyLevel: 1 }); set({ drowsyLevel: 2 }); await flush();
  assert.ok(calls.said.includes(COACH.l2.ask));
  assert.ok(calls.said.includes(fillList(COACH.l2.askSong, SONGS)), calls.said.join(' / '));
  assert.ok(calls.said.includes(ack(COACH.l2.ackSong, 'Solid Yellow Line')));
  assert.deepEqual(calls.played, [10]);
  assert.match(calls.respond[0], /노래 선택 \(음성\)/);
  assert.equal(coach.getSnapshot().heard[0].intent, 'music');
  assert.equal(coach.getSnapshot().heard[1].intent, 'pick:0');
  const s = coach.finish();
  assert.deepEqual([s.offers, s.accepted.music, s.accepted.radio, s.declined, s.noResponse], [1, 1, 0, 0, 0]);
});

test('L2: 첫 대답에 곡 이름 → 두 번째 질문 없이 바로 재생', async () => {
  const { calls, set } = rig({ heard: ['나이트 브레이크 업 틀어 줘'] });
  set({ drowsyLevel: 2 }); await flush();
  assert.equal(calls.listens, 1);
  assert.ok(!calls.said.some((t) => t.startsWith('어떤 노래')));
  assert.ok(calls.said.includes(ack(COACH.l2.ackSong, 'The Night Breaks Up')));
  assert.deepEqual(calls.played, [11]);
});

test('L2: "라디오" → 어느 채널? → "음악 에프엠" → 네, 틀어 드릴게요', async () => {
  const { coach, calls, set } = rig({ heard: ['라디오 들을래', '음악 에프엠'] });
  set({ drowsyLevel: 2 }); await flush();
  assert.ok(calls.said.includes(fillList(COACH.l2.askRadio, RADIO.stations)));
  assert.ok(calls.said.includes(ack(COACH.l2.ackRadio, 'CBS 음악FM')));
  assert.deepEqual(calls.radio, ['cbs939']);
  assert.equal(coach.finish().accepted.radio, 1);
});

test('L2: "YTN 틀어 줘" → 바로 라디오 / 연결 실패 → 노래로', async () => {
  const { calls, set } = rig({ heard: ['와이티엔 틀어 줘'], radioOk: false });
  set({ drowsyLevel: 2 }); await flush();
  assert.equal(calls.listens, 1);
  assert.deepEqual(calls.radio, ['ytn']);
  assert.ok(calls.said.includes(COACH.l2.radioFail));
  assert.equal(calls.music, 1);
});

test('L2: 곡을 물었는데 "아무거나" / 대답 없음 → 골라서 재생', async () => {
  const a = rig({ heard: ['노래', '아무거나'], random: () => 0.9 });
  a.set({ drowsyLevel: 2 }); await flush();
  assert.ok(a.calls.said.includes(ack(COACH.l2.ackSong, 'The Night Breaks Up')));
  assert.deepEqual(a.calls.played, [11]);

  const b = rig({ heard: ['노래'] }); // 두 번째 질문에 두 번 다 무응답
  b.set({ drowsyLevel: 2 }); await flush(60);
  assert.ok(b.calls.said.includes(COACH.l2.retrySong));
  assert.ok(b.calls.said.includes(COACH.l2.ackPickForYou));
  assert.equal(b.calls.played.length, 1);
  assert.equal(b.calls.noResponse, 0, '노래는 이미 골랐으니 무응답 아님');
});

test('L2: 곡이 없으면 (public/music/ 비었음) → 자동 생성 비트', async () => {
  const { calls, set } = rig({ heard: ['네 좋아'], songs: [] });
  set({ drowsyLevel: 2 }); await flush();
  assert.ok(calls.said.includes(COACH.l2.ackBeat));
  assert.equal(calls.music, 1);
  assert.equal(calls.listens, 1);
});

test('L2: 두 번 다 못 들으면 다시 묻고 → 무응답 (monitor.noResponse → L3)', async () => {
  const { coach, calls, set } = rig({ heard: ['', { text: '음', alts: [], error: null }] });
  set({ drowsyLevel: 2 }); await flush();
  assert.equal(calls.listens, 1 + VOICE_CHAT.retries);
  assert.ok(calls.said.includes(COACH.l2.retry));
  assert.equal(calls.noResponse, 1);
  assert.equal(coach.getSnapshot().prompt, null);
  assert.equal(coach.finish().noResponse, 1);
});

test('L2: "휴게소 갈래" → (앱 내비 없으면) 카카오맵 길찾기 바로 열기', async () => {
  const { coach, calls, set } = rig({ heard: ['휴게소 갈래'] });
  coach.getPosition = () => REST.fakePosition;
  set({ drowsyLevel: 2 }); await flush();
  assert.equal(calls.opened.length, 1);
  assert.match(calls.opened[0], /,37\.235160,127\.104900$/);
  assert.ok(calls.said.includes('기흥휴게소로 카카오맵 길찾기를 열었어요. 조심해서 가세요.'), calls.said.join(' / ')); // 앱 내비가 없을 때
  assert.equal(coach.getSnapshot().rest.name, '기흥휴게소');
  assert.match(calls.respond[0], /휴게소 안내 \(음성\)/);
  assert.equal(calls.played.length + calls.radio.length, 0);
  const s = coach.finish();
  assert.deepEqual([s.offers, s.accepted.rest], [1, 1]);
  assert.equal(matchIntent('아니 휴게소 갈래'), 'rest');
});

test('휴게소를 고르면 앱 내비 목적지를 휴게소로 바꿈 (새 탭 안 엶)', async () => {
  const a = rig({ heard: ['휴게소 갈래'] });
  const dests = [];
  a.coach.setDestination = (area) => dests.push(area.name);
  a.set({ drowsyLevel: 2 }); await flush();
  assert.deepEqual(dests, ['기흥휴게소']);
  assert.equal(a.calls.opened.length, 0);
  assert.ok(a.calls.said.some((t) => t.includes('기흥휴게소로 경로를 바꿨어요')), a.calls.said.join(' / '));
  assert.equal(a.coach.getSnapshot().rest.rerouted, true);

  const b = rig({ heard: ['네 안내해 줘'] });
  b.coach.setDestination = (area) => dests.push(area.name);
  b.set({ drowsyLevel: 3 }); await flush();
  assert.deepEqual(dests, ['기흥휴게소', '기흥휴게소']);
  assert.ok(b.calls.said.includes('기흥휴게소로 경로를 바꿨어요. 조심해서 가세요.'));
  assert.equal(b.calls.opened.length, 0);
  b.set({ drowsyLevel: 0 }); await flush();
});

test('L2: 말하는 중 버튼 → 라디오 → 채널 버튼 / "괜찮아" → 닫기', async () => {
  const a = rig();
  a.set({ drowsyLevel: 2 });
  a.coach.answer('radio');
  let p = null;
  for (let i = 0; i < 30 && !p?.options.some((o) => o.intent === 'pick:3'); i++) { await tickOnce(); p = a.coach.getSnapshot().prompt; }
  assert.deepEqual(p.options.map((o) => o.label), [...RADIO.stations.map((st) => st.name), COACH.l2.anyLabel]);
  a.coach.answer('pick:3');
  await flush();
  assert.deepEqual(a.calls.radio, ['joy4u']);
  assert.match(a.calls.respond[0], /라디오 선택 \(버튼\)/);
  assert.equal(a.coach.finish().accepted.radio, 1);

  const b = rig({ heard: ['괜찮아요'] });
  b.set({ drowsyLevel: 2 }); await flush();
  assert.ok(b.calls.said.includes(COACH.l2.ackNo));
  assert.equal(b.calls.played.length + b.calls.radio.length + b.calls.music, 0);
  assert.equal(b.coach.finish().declined, 1);
});

test('말하는 중 끼어들기: "노래" → 말 끊고 → "와이티앤"… 아니 "솔리드" → 재생', async () => {
  const { coach, calls, set } = rig({ slowSay: true, heard: ['노래', '쏠리드 엘로우'] });
  set({ drowsyLevel: 2 }); await flush(200);
  assert.equal(calls.cut, 2, '두 질문 모두 말하는 중에 끊음');
  assert.ok(calls.said.includes(ack(COACH.l2.ackSong, 'Solid Yellow Line')));
  assert.deepEqual(calls.played, [10]);
  assert.ok(coach.getSnapshot().heard.every((h) => h.during));
});

test('말하는 중 들은 Orbit 목소리는 버리고 계속 들음', async () => {
  const { coach, calls, set } = rig({ slowSay: true, heard: ['노래나 라디오 틀어 드릴까요', '라디오', '와이티앤'] });
  set({ drowsyLevel: 2 }); await flush(200);
  const h = coach.getSnapshot().heard;
  assert.equal(h[0].echo, true);
  assert.equal(h[0].intent, null);
  assert.equal(h[1].intent, 'radio');
  assert.deepEqual(calls.radio, ['ytn']);
});

test('음성 인식 미지원 → 버튼만 (대답 없으면 listenSec씩 기다린 뒤 무응답)', async () => {
  const { coach, calls, set, clock } = rig({ listenSupported: false });
  set({ drowsyLevel: 2 });
  assert.equal(coach.getSnapshot().prompt.hint, COACH.buttonHint);
  await flush();
  assert.equal(calls.listens, 0);
  assert.equal(calls.noResponse, 1);
  assert.equal(clock(), VOICE_CHAT.listenSec * 1000 * (1 + VOICE_CHAT.retries));
});

test('L3: 경고 → 가장 가까운 휴게소 → "네" → 카카오맵 길찾기 (막히면 버튼)', async () => {
  const { coach, calls, set } = rig({ heard: ['네 안내해 줘'], open: () => false });
  set({ drowsyLevel: 3 }); await flush();
  assert.equal(calls.said[0], COACH.l3.warn);
  assert.match(calls.said[1], /가장 가까운 기흥휴게소까지 \d+(\.\d)?킬로미터예요/);
  assert.equal(calls.opened.length, 1);
  assert.match(calls.opened[0], /^https:\/\/map\.kakao\.com\/link\/from\/.+\/to\/.+,37\.235160,127\.104900$/);
  assert.ok(calls.said.includes(COACH.l3.blocked));
  assert.equal(coach.getSnapshot().rest.opened, false);
  set({ drowsyLevel: 0 }); await flush();
  assert.equal(coach.finish().accepted.rest, 1);
});

test('L3: "아니" → 경고는 계속, 1분 뒤 다시 물음', async () => {
  const { coach, calls, set } = rig({ heard: ['아니 괜찮아'] });
  set({ drowsyLevel: 3 }); await flush(80);
  assert.ok(calls.said.includes(COACH.l3.ackNo));
  const asks = calls.said.filter((t) => t.includes('안내할까요')).length;
  const warns = calls.said.filter((t) => t === COACH.l3.warn).length;
  assert.ok(asks >= 2, `다시 물음 ${asks}`);
  assert.ok(warns >= 1 + Math.floor(COACH.l3.reaskSec / COACH.l3.repeatSec) - 1, `경고 반복 ${warns}`);
  set({ drowsyLevel: 0 }); await flush();
  const s = coach.finish();
  assert.equal(s.declined, 1);
  assert.ok(s.offers >= 2);
});
