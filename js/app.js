// 画面の表示と操作
'use strict';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const fmtDate = s => { const d = parseYmd(s); return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`; };
const fmtDateLong = s => { const d = parseYmd(s); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日(${WD[d.getDay()]})`; };
const fmtPct = v => v === null || v === undefined ? '—' : v.toFixed(1);
const SHORT = { none: 'なし', uto: 'うと', suya: 'すや', gus: 'ぐっ', '': '?' };
const tchip = (t, suffix = '') => `<span class="tchip ${t ? 't-' + t : 't-empty'}">${TYPE_LABEL[t || '']}${suffix}</span>`;
const pctDot = k => `<i class="t-${k}"></i>`;
const avgBar = pct => `<div class="avgbar" aria-hidden="true">${KINDS.map(k => `<span class="t-${k}" style="width:${pct(k)}%"></span>`).join('')}</div>`;

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('show'), 2200);
}

// ダイアログ・シートを開く。showModal() の既定は最初の入力欄へフォーカスを移すが、iOS では select なら選択画面が、
// input ならキーボードが勝手に開く。見出し(target)にフォーカスを置いて、それを避ける。
// 開く前に入力欄からフォーカスを外すのは、閉じたときにブラウザがそこへ戻して同じことが起きないようにするため
function showDialog(dlg, target) {
  const a = document.activeElement;
  if (a && a.matches('input, select, textarea')) a.blur();
  target.tabIndex = -1;
  target.autofocus = true;
  dlg.showModal();
  target.focus({ preventScroll: true });
}

// 確認ダイアログ(ブラウザ標準の confirm は使わない)
function ask(msg, { ok = 'OK', danger = false, extra = '', cancel = 'やめる' } = {}) {
  const dlg = $('#modal');
  $('#modalMsg').textContent = msg;
  $('#modalExtra').innerHTML = extra;
  $('#modalOk').textContent = ok;
  $('#modalOk').className = 'btn' + (danger ? ' danger' : '');
  $('#modalCancel').textContent = cancel;
  $('#modalCancel').classList.toggle('hidden', cancel === null);
  // 確認の入力欄で Enter を押しても閉じない(既定ボタンが「やめる」なので、何も起きずに閉じて迷うのを防ぐ)。
  // 安全のため Enter で削除は実行しない。押すべきボタンを案内する
  const inp = $('#modalExtra input');
  if (inp) inp.onkeydown = e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    let hint = $('#modalExtra .hint');
    if (!hint) { hint = document.createElement('p'); hint.className = 'hint small muted'; $('#modalExtra').append(hint); }
    hint.textContent = `入力したら「${ok}」ボタンを押してください`;
  };
  // ボタンの押下で直接答えを返す(閉じたイベントは遅れて届くことがあり、続けて開いた別の確認と混ざるため)。
  // Esc キーなどボタン以外で閉じたときだけ、閉じたイベントで「やめる」として返す
  return new Promise(res => {
    let done = false;
    const finish = v => {
      if (done) return;
      done = true;
      dlg.onclose = null; $('#modalOk').onclick = null; $('#modalCancel').onclick = null;
      if (dlg.open) dlg.close();
      res(v);
    };
    $('#modalOk').onclick = e => { e.preventDefault(); finish(inp ? inp.value : true); };
    $('#modalCancel').onclick = e => { e.preventDefault(); finish(false); };
    dlg.onclose = () => finish(false);
    dlg.returnValue = '';
    showDialog(dlg, $('#modalMsg'));
  });
}

// ファイルを渡す。iPhone では、共有シートで保存できるとき(canShare が files を受け付ける)はそれを使い、そうでなければ通常のダウンロード。
// 返り値: 'shared' | 'downloaded' | 'cancelled'(共有シートを閉じた)。タップの直後に呼ぶこと(共有は await の後だと拒否される)
async function deliverFile(name, text, type) {
  try {
    if (installOS() === 'ios' && navigator.share && navigator.canShare) {
      const file = new File([text], name, { type });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return 'shared'; }
        catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; /* 共有できなければダウンロードにする */ }
      }
    }
  } catch (e) { /* 共有を使えない環境では、下のダウンロード */ }
  download(name, text, type);
  return 'downloaded';
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function applyTheme() {
  const t = Store.get().settings.theme;
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  $$('[data-theme-set]').forEach(b => b.setAttribute('aria-pressed', b.dataset.themeSet === t ? 'true' : 'false'));
  // ブラウザの上の帯の色(theme-color)も、テーマを固定したときはそれに合わせる
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) {
    const light = m.media.includes('light');
    m.content = t === 'light' ? '#f3f4f9' : t === 'dark' ? '#11131c' : light ? '#f3f4f9' : '#11131c';
  }
}

// ---------- ルーティング(#画面名/ID?キー=値) ----------
const APP_NAME = '睡眠タイプ予報';
const FOR_GAME = 'ポケモンスリープ';
const FULL_NAME = `${APP_NAME} for ${FOR_GAME}`;
// 公式イベントの typeFree(どのタイプのポケモンも出る)の呼び名と3色リングバッジ(アプリアイコンの🌙抜き)。内部のデータ名は typeFree のまま
const YAMI = '全タイプ';
const YAMI_NOTE = 'どのタイプのポケモンも出る';
function allTypeSvg(size = 15.5, cls = 'alltype-ic') {
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">` +
    '<circle cx="12" cy="12" r="11.6" fill="#1a1d2e"/>' +
    '<g fill="none" stroke-width="3.9">' +
    '<circle cx="12" cy="12" r="7.8" stroke="#ffeb6e" stroke-dasharray="13.8 35.2" transform="rotate(-86 12 12)"/>' +
    '<circle cx="12" cy="12" r="7.8" stroke="#85fbff" stroke-dasharray="13.8 35.2" transform="rotate(34 12 12)"/>' +
    '<circle cx="12" cy="12" r="7.8" stroke="#479eff" stroke-dasharray="13.8 35.2" transform="rotate(154 12 12)"/>' +
    '</g></svg>';
}
const WC_SIDE_CAL_SVG = '<svg class="wk-empty-ic" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
const NEED_SCHED_SVG = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
const TITLES = { home: APP_NAME, bedding: '今夜の寝具', input: '入力', bulk: '入力', calendar: 'カレンダー', stats: '統計', data: 'データ管理', about: 'このアプリについて', events: 'イベント' };
let cleanup = null;

// 右上の「⋯」メニュー(編成ナビと同じ形・動き。外側タップまたは Esc で閉じる。表示の色は閉じずに即切り替え)
function isAppMenuOpen() {
  const m = $('#appMenu');
  return !!(m && !m.classList.contains('hidden'));
}
function openAppMenu(on) {
  const m = $('#appMenu'), b = $('#btnMenu');
  if (!m || !b) return;
  m.classList.toggle('hidden', !on);
  b.setAttribute('aria-expanded', on ? 'true' : 'false');
  if (on) { const first = $('button', m); if (first) first.focus(); }
}
function initAppMenu() {
  const btn = $('#btnMenu'), menu = $('#appMenu');
  if (!btn || !menu) return;
  btn.addEventListener('click', ev => { ev.stopPropagation(); openAppMenu(!isAppMenuOpen()); });
  menu.addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.themeSet) {
      Store.setSetting('theme', b.dataset.themeSet);
      applyTheme();
    } else if (b.dataset.menuGo) {
      const dest = '#' + b.dataset.menuGo;
      openAppMenu(false);
      if (location.hash === dest) route(); else location.hash = dest;
    } else if (b.id === 'menuDropCount') {
      openAppMenu(false);
      openDropCountDialog();
    }
  });
  document.addEventListener('click', ev => { if (isAppMenuOpen() && !ev.target.closest('#appMenu')) openAppMenu(false); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && isAppMenuOpen()) { openAppMenu(false); btn.focus(); } });
}

function route() {
  const [path, qs] = (location.hash.slice(1) || 'home').split('?');
  const [name, id] = path.split('/');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  openAppMenu(false);
  if (scheduleModalClose) scheduleModalClose();
  if (cleanup) { cleanup(); cleanup = null; }
  // 旧 #menu はホームを出す
  if (name === 'menu') history.replaceState(null, '', '#home');
  // 旧 #targets / #schedule URL はカレンダーを開いて週間スケジュールモーダルを出す
  if (name === 'schedule' || name === 'targets') {
    const ws = q.w && isYmd(q.w) ? mondayOf(q.w) : null;
    history.replaceState(null, '', '#calendar');
    route();
    openScheduleModal(ws || mondayOf(tonightYmd()), () => route());
    return;
  }
  const view = VIEWS[name] ? name : 'home';
  $('#pageTitle').textContent = TITLES[view];
  $('.topbar .byline').hidden = view !== 'home'; // 「for ポケモンスリープ」はアプリ名の横にだけ
  document.title = view === 'home' ? FULL_NAME : `${TITLES[view]} | ${FULL_NAME}`;
  $$('.tabbar a').forEach(a => a.toggleAttribute('aria-current', false));
  const tab = $(`.tabbar a[data-tab="${view}"]`);
  if (tab) tab.setAttribute('aria-current', 'page');
  const showFab = view === 'calendar';   // ＋ボタンはカレンダーだけ(ホームには出さない)
  $('#fab').hidden = !showFab;
  document.body.classList.toggle('has-fab', showFab);
  const root = $('#view');
  root.innerHTML = '';
  cleanup = VIEWS[view](root, id, q) || null;
  window.scrollTo(0, 0);
}

// ---------- 平均の表示部品 ----------
function avgBlock(st, label) {
  if (!st.n) return `<div class="small muted">${label}:記録なし</div>`;
  return `<div class="stack">
    <div class="row"><b>${label}</b><span class="small muted">${st.n}件</span>${st.isReference ? '<span class="ref">参考値(30件未満)</span>' : ''}</div>
    ${avgBar(k => st[k].mean)}
    <div class="avgtbl">
      <span></span>${KINDS.map(k => `<span class="h pct-label">${pctDot(k)}${TYPE_LABEL[k]}</span>`).join('')}
      <span class="h">平均</span>${KINDS.map(k => `<span class="num">${fmtPct(st[k].mean)}%</span>`).join('')}
    </div></div>`;
}

// 3つの期間(直近30回・直近100回・全期間)の傾向を Calc.tendencyAt で求める。
// 記録が少なくて前の期間と中身が同じになるものは same にその期間を入れる(重ねて表示しないため)
const TREND_SHORT = { r30: '直近30回', r100: '直近100回', all: '全期間' };
const TREND_SUB = { r30: 'ゲームの平均', r100: '', all: '本来の姿' };
function trendPeriods(refDate) {
  const out = [];
  for (const p of Object.keys(TREND_PERIODS)) {
    const tr = Calc.tendencyAt(refDate, p);
    const key = JSON.stringify([tr.n, tr.counts, KINDS.map(k => tr.stats[k] && tr.stats[k].mean)]);
    const prev = out.find(x => x.key === key);
    out.push({ p, tr, key, same: prev ? (prev.same || prev.p) : null });
  }
  return out;
}
// ホームの平均カード:次の2行だけを出す
// (1) 直近30回(ゲーム内平均)
// (2) 31回目(窓から抜けた日):直近30回に入っていない「もう抜けた日」。
//     日付は DropCount.expired(refDate) で、カレンダーの赤枠と同じ日
function avgRows(refDate) {
  const r30 = Calc.tendencyAt(refDate, 'r30'), st = r30.stats;
  const dropDay = DropCount.expired(refDate);
  const dropRecs = dropDay ? Store.records().filter(r => r.date === dropDay) : [];
  const legend = (r30.n || dropRecs.length)
    ? `<div class="avg3 avg3-legend small" aria-hidden="true">${KINDS.map(k => `<span class="pct-label">${pctDot(k)}${TYPE_LABEL[k]}</span>`).join('')}</div>`
    : '';
  const r30Html = r30.n
    ? `<div class="stack avg3-row">
        <div class="row avg3-head"><b>直近30回</b><span class="small muted">ゲーム内平均</span><span class="small muted">${r30.n}件</span><span class="ref">${r30.level}</span></div>
        ${avgBar(k => st[k].mean)}
        <div class="avg3 num" aria-label="直近30回の平均 ${KINDS.map(k => `${TYPE_LABEL[k]} ${fmtPct(st[k].mean)}%`).join('、')}">${KINDS.map(k => `<span>${fmtPct(st[k].mean)}%</span>`).join('')}</div>
      </div>`
    : '<div class="row avg3-head"><b>直近30回</b><span class="small muted">ゲーム内平均</span><span class="small muted">記録なし</span></div>';
  let dropHtml;
  if (!dropDay) {
    dropHtml = '<div class="row avg3-head"><b>31回目(窓から抜けた日)</b><span class="small muted">まだありません</span></div>';
  } else if (!dropRecs.length) {
    dropHtml = `<div class="row avg3-head"><b>31回目(窓から抜けた日)</b><span class="small muted num">${fmtDate(dropDay)}</span><span class="small muted">記録なし</span></div>`;
  } else {
    dropHtml = dropRecs.map((r, idx) => `<div class="stack avg3-row">
        <div class="row avg3-head">${idx === 0 ? '<b>31回目(窓から抜けた日)</b>' : ''}<span class="small muted num">${fmtDate(dropDay)}${dropRecs.length > 1 ? `(${idx + 1}件目)` : ''}</span>${tchip(r.type)}</div>
        ${avgBar(k => r[PCT_KEY[k]])}
        <div class="avg3 num" aria-label="${fmtDate(dropDay)}${dropRecs.length > 1 ? `${idx + 1}件目` : ''} ${TYPE_LABEL[r.type || '']} ${KINDS.map(k => `${TYPE_LABEL[k]} ${r[PCT_KEY[k]]}%`).join('、')}">${KINDS.map(k => `<span>${r[PCT_KEY[k]]}%</span>`).join('')}</div>
      </div>`).join('');
  }
  return `${legend}${r30Html}<hr class="avg-sep">${dropHtml}`;
}

// 統計:3つの期間の比較表。直近30回との差が COMPARE_DIFF_PT ポイントを超える数字に印(*)
function compareTable(refDate) {
  const ps = trendPeriods(refDate), base = ps[0].tr;
  if (!base.n) return '<p class="small muted">記録がありません。</p>';
  let marked = false;
  const cell = (tr, i, v, b) => {
    if (v == null) return '<td class="num">—</td>';
    const dif = i > 0 && b != null && Math.abs(v - b) > COMPARE_DIFF_PT;
    if (dif) marked = true;
    return `<td class="num${dif ? ' dif' : ''}">${fmtPct(v)}${dif ? '*' : ''}</td>`;
  };
  const line = (label, get) => `<tr><td>${label}</td>${ps.map(({ tr }, i) => cell(tr, i, get(tr), get(base))).join('')}</tr>`;
  const sec = t => `<tr class="sec"><td colspan="4">${t}</td></tr>`;
  const body = `
    <tr><th></th>${ps.map(({ p }) => `<th>${TREND_SHORT[p]}${TREND_SUB[p] ? `<br><small>${TREND_SUB[p]}</small>` : ''}</th>`).join('')}</tr>
    <tr><td>件数</td>${ps.map(({ tr }) => `<td class="num">${tr.n}</td>`).join('')}</tr>
    <tr><td>信頼度</td>${ps.map(({ tr }) => `<td>${tr.typed ? `<span class="ref">${tr.level}</span>` : '—'}</td>`).join('')}</tr>
    ${sec('割合の平均(%)')}
    ${KINDS.map(k => line(`${pctDot(k)}${TYPE_LABEL[k]}`, tr => tr.stats[k] && tr.stats[k].mean)).join('')}
    ${sec('ばらつき(標準偏差)')}
    ${KINDS.map(k => line(`${pctDot(k)}${TYPE_LABEL[k]}`, tr => tr.stats[k] && tr.stats[k].sd)).join('')}
    ${sec('タイプの出やすさ(何%の夜に出たか)')}
    ${['uto', 'suya', 'gus', 'none'].map(k => line(TYPE_LABEL[k], tr => tr.typed ? tr.rate[k] : null)).join('')}`;
  return `<div class="tbl-wrap"><table class="cmp">${body}</table></div>
    ${marked ? `<p class="small muted">* 直近30回と${COMPARE_DIFF_PT}ポイントより大きく違う数字。</p>` : ''}
    ${ps.some(x => x.same) ? `<p class="small muted">${ps.filter(x => x.same).map(x => `${TREND_SHORT[x.p]}は${TREND_SHORT[x.same]}と同じ記録です`).join('。')}(記録がまだ少ないため)。</p>` : ''}`;
}

// 狙い週の窓(推定):次の狙いの直前30回に、今の記録のどれが残り、どれが抜けるか。平均の見込みを今日と比べる
// compact: ホーム用。窓の期間・残る件数・帯・見込みの一文だけ(抜ける記録の一覧と注記は統計・狙い設定の画面に出す)
function windowCard(today, compact = false) {
  const x = Calc.upcomingTargets(today)[0];
  if (!x) return '';
  const k = x.k, w = Calc.windowAt(x.start, today);
  const A = Calc.projectAverage(x.start, 'A', k, today), B = Calc.projectAverage(x.start, 'B', k, today);
  const now = Calc.stats(w.cur), imp = Calc.abandonImpact(x.start, today);
  const c = B.counter;
  // 「普段どおり寝る」(kind: usual)のときは、意識しても狙うタイプの平均がどれだけしか下がらないかを伝える
  const usual = Calc.planFor(today).kind === 'usual';
  const gain = A.n && B.n ? A[k].mean - B[k].mean : 0;
  const sign = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
  const bar = (label, st) => st && st.n ? `<div class="stack avg3-row"><div class="row avg3-head"><b class="small">${label}</b><span class="small muted">${st.n}件${st.future ? `(うち見込み${st.future})` : ''}</span></div>
    ${avgBar(k => st[k].mean)}
    <div class="avg3 num small">${KINDS.map(t => `<span${t === k ? ' class="aimv"' : ''}>${fmtPct(st[t].mean)}%</span>`).join('')}</div></div>` : '';
  const drops = w.drop.slice().reverse();
  return `<section class="card wincard">
    <h2 class="small-h">狙い週の窓(推定)</h2>
    <p class="small"><b>${x.week ? `${Calc.fmtMd(x.start)}週` : Calc.fmtMd(x.start)}(${TYPE_LABEL[k]}狙い)</b>の直前30回 = ${Calc.fmtMd(w.from)}〜${Calc.fmtMd(w.to)}。
      今の記録で残るのは${w.stay.length}件、これから入る夜は約${w.future}件。</p>
    ${compact ? '' : drops.length ? `<details class="small"><summary>窓から抜ける記録 ${drops.length}件${imp ? `(抜ける分の影響:${KINDS.map(t => `${TYPE_LABEL[t]} ${sign(imp[t])}pt`).join(' / ')})` : ''}</summary>
      <div class="row drops">${drops.map(r => `<span class="drop">${Calc.fmtMd(r.date)} ${r.type ? `<span class="tl t-${r.type}">${SHORT[r.type]}</span>` : ''}<span class="num muted">${r.utoPct}/${r.suyaPct}/${r.gusPct}</span></span>`).join('')}</div></details>`
      : `<p class="small muted">${w.cur.length < RANGE_N && !drops.length ? 'まだ30件たまっていないので、狙い週までに抜ける記録はありません。' : '抜ける記録はありません。'}</p>`}
    <div class="avg3 avg3-legend small" aria-hidden="true">${KINDS.map(t => `<span class="pct-label">${pctDot(t)}${TYPE_LABEL[t]}</span>`).join('')}</div>
    ${compact ? '' : bar('今日の直近30回', now)}
    ${bar('狙い週時点 普段通り', A)}
    ${c ? bar(`狙い週時点 ${TYPE_LABEL[c]}を意識`, B) : ''}
    ${w.future && c && usual ? `<p class="small">${gain < 0.5 ? '意識してもほとんど変わりません。' : `意識しても、下がるのは約${gain.toFixed(1)}ptだけです。`}普段通りで大丈夫です。</p>`
      : w.future && c ? `<p class="small">残り約${w.future}夜で${TYPE_LABEL[c]}を意識すれば、${TYPE_LABEL[k]}の平均は約${B[k].mean.toFixed(1)}%まで${B[k].mean <= now[k]?.mean ? '下がる' : 'になる'}見込みです。</p>` : ''}
    ${compact ? `<p class="small muted">推定です。窓から抜ける記録は<a href="#stats">詳しい統計</a>で見られます。</p>`
      : `<p class="small muted">ゲームの内部の判定は非公開のため、すべて推定です。これからの夜は、「普段通り」=あなたの全期間の平均、「${TYPE_LABEL[c] || '反対側'}を意識」=そこから${TYPE_LABEL[c] || '反対側'}へ${PREP_SHIFT_PT}ポイント寄せた値として計算しています。</p>`}
  </section>`;
}

// ホーム:直近30回の睡眠タイプ。上の段=1回ごとの判定(表示タイプ)の色帯、下の段=1回ごとの割合の積み上げ棒(下から ぐっすり・すやすや・うとうと)。
// 「平均」カードの直近30回と同じ記録(Calc.recentRecords)を、古い順に左から並べる。分割睡眠は1回ずつ
// embedded=true:記録の詳細シートの中に入れる形(カードの枠なし・見出しはシートの小見出しの大きさ)
function typeHistoryCard(today, embedded = false) {
  const rs = Calc.recentRecords(today), n = rs.length;
  if (!n) return '';
  const cnt = { uto: 0, suya: 0, gus: 0, none: 0 };
  for (const r of rs) if (r.type in cnt) cnt[r.type]++;
  const label = `直近${n}回の睡眠タイプ`;
  const dates = n === 1 ? [rs[0].date] : n === 2 ? [rs[0].date, rs[1].date] : [rs[0].date, rs[(n - 1) >> 1].date, rs[n - 1].date];
  const aria = `${label}(古い順)。うとうと${cnt.uto}回、すやすや${cnt.suya}回、ぐっすり${cnt.gus}回、とくちょうなし${cnt.none}回。${Calc.fmtMd(rs[0].date)}から${Calc.fmtMd(rs[n - 1].date)}までの記録`;
  return `<section class="${embedded ? 'hist30 hist-embed' : 'card hist30'}" role="img" aria-label="${esc(aria)}">
    ${embedded ? `<h3>${label}</h3>` : `<h2>${label}</h2>`}
    <div class="hist-lab small muted" aria-hidden="true">判定</div>
    <div class="hist-strip" aria-hidden="true">${rs.map(r => `<i class="${r.type ? 't-' + r.type : 't-empty'}"></i>`).join('')}</div>
    <div class="hist-lab small muted" aria-hidden="true">各回の割合</div>
    <div class="hist-bars" aria-hidden="true">${rs.map(r => `<div><i class="t-uto" style="flex:${r.utoPct}"></i><i class="t-suya" style="flex:${r.suyaPct}"></i><i class="t-gus" style="flex:${r.gusPct}"></i></div>`).join('')}</div>
    <div class="hist-ax small muted num" aria-hidden="true">${dates.map(d => `<span>${Calc.fmtMd(d)}</span>`).join('')}</div>
  </section>`;
}

// 予報の見出し(今夜・来週で共通)
function forecastHead(when, f) {
  const name = TYPE_LABEL[f.top];
  if (f.strength === 'none') return `<p class="likely-big">${when}は<b>とくちょうなし</b>になりそう</p>`;
  return `<p class="likely-big">${when}は${f.strength === 'strong' ? `<b>${name}</b>が出やすそう` : `<b>やや${name}寄り</b>`}</p>`;
}
// 予報カードに残す的中率の一行
const forecastHit = () => `<p class="small muted">過去の記録では、寝る前の予報の的中率は約${FORECAST_HIT_PCT}%(4択)。詳しくは下の「予報について」</p>`;
// 今夜・来週の予報の説明をまとめた折りたたみ(初めは閉じる。開閉は保存)
function forecastAbout() {
  if (!Store.records().length) return '';
  return `<details class="card fold" data-fold="forecastAbout" ${foldOpen('forecastAbout') ? 'open' : ''}><summary><h2 class="small-h">予報について</h2></summary>
    <ul class="small about-list">
      <li><b>考え方</b>:タイプは、その夜の割合が直近30回の中で目立って多いものになる(推定)。普通に寝たときの割合を「普段の寝方」(直近100回の平均。集計外を除き、100件に満たなければ全期間)とみなし、基準と比べます。差がプラスのタイプほど、普通に寝たときに基準を上回りやすく、出やすいと考えます。</li>
      <li><b>基準</b>:今夜は直近30回の平均。来週は、来週月曜の前日までの直近30回の見込み平均。</li>
      <li><b>言い方</b>:一番大きいプラスの差が${FORECAST_STRONG_PT}ポイント以上で「出やすい」、${FORECAST_WEAK_PT}〜${FORECAST_STRONG_PT}ポイント未満で「やや◯◯寄り」、${FORECAST_WEAK_PT}ポイント未満なら「とくちょうなし」(しきい値は仮)。</li>
      <li><b>的中率</b>:開発者の記録で、その夜より前の記録だけで予報を作って試すと、ゲームのタイプと合ったのは約${FORECAST_HIT_PCT}%(4択・35夜。来週の予報も同じくらい)。夜の数が少なく、当てずっぽうより確かに良いとまでは言えません。</li>
      <li><b>来週の見込みの埋め方</b>:今週まだ記録していない夜を、A「普段通り寝る」=あなたの全期間の平均、B「来週の狙いに備える」=そこから狙うタイプを${PREP_SHIFT_PT}ポイント控えめにし、反対側へ寄せた仮の値で埋めて試算します。狙い週の窓カードの「普段通り」「◯◯を意識」も同じ埋め方です。</li>
      <li><b>確定 N/30回</b>:来週の基準の30回のうち、実際の記録で埋まっている回数。残りがなければ「確定」、残り1夜以下なら「ほぼ確定」、それ以外は「まだ見込み」。記録が増えるほど確定に近づきます。</li>
      <li>ゲームの内部の判定は非公開のため、すべて推定です。</li>
    </ul></details>`;
}

// ホーム:今夜の睡眠タイプ予報(推定)。直近30回の平均(ゲームの基準)と直近100回の平均(普段の寝方)の差で見る
function likelyCard(today, plan) {
  const lt = Calc.likelyTonight(today);
  if (!Store.records().length) return '';
  const sign = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
  const uLabel = lt.partial ? `全期間(${lt.n}件)` : '直近100回';
  let body;
  if (!lt.enough) body = `<p class="small muted">記録が${TREND_MIN_N}件たまると表示します(今${lt.n || 0}件)。</p>`;
  else {
    const head = forecastHead('今夜', lt);
    const aim = plan && plan.aim && (plan.kind === 'aim' || plan.kind === 'prep' || plan.kind === 'usual') ? plan.aim : null;
    body = `${head}
    <div class="tbl-wrap"><table class="likely-tbl">
      <tr><th></th><th>直近30回<br><small>ゲームの基準</small></th><th>${uLabel}<br><small>普段の寝方</small></th><th>差</th></tr>
      ${KINDS.map(k => `<tr${k === lt.top ? ' class="top"' : ''}><td><span class="pct-label">${pctDot(k)}${TYPE_LABEL[k]}</span></td>
        <td class="num">${fmtPct(lt.base[k].mean)}%</td><td class="num">${fmtPct(lt.usual[k].mean)}%</td><td class="num">${sign(lt.diffs[k])}</td></tr>`).join('')}
    </table></div>
    ${aim ? `<p class="small">狙う${TYPE_LABEL[aim]}は${lt.diffs[aim] >= FORECAST_STRONG_PT ? '出やすい側' : lt.diffs[aim] >= FORECAST_WEAK_PT ? 'やや出やすい側' : '出にくい側'}です(差 ${sign(lt.diffs[aim])})。</p>` : ''}
    ${lt.partial ? `<div class="row"><span class="small muted">普段の寝方は${lt.n}件から算出</span><span class="ref">${lt.level}</span></div>` : ''}`;
  }
  return `<section class="card likely">
    <h2 class="small-h">🌙 今夜の睡眠タイプ予報</h2>
    ${body}
    ${lt.enough ? forecastHit() : ''}
  </section>`;
}

// ホーム:来週の睡眠タイプ予報(推定)。来週月曜の前日までの直近30回の見込み平均と、普段の寝方(直近100回)を比べる。
// A/B の切り替えと B の狙うタイプは、ホームを開いているあいだだけ覚える(保存しない)
let nextMode = 'A', nextAim = null;
function nextWeekCard(today, plan) {
  if (!Store.records().length) return '';
  const S0 = Calc.nextWeekForecast(today).S;
  const wt = Store.get().weekTargets.find(t => t.weekStart === S0 && KINDS.includes(t.target));
  const aim = nextAim || (wt && wt.target) || (KINDS.includes(plan.aim) ? plan.aim : 'uto');
  const f = Calc.nextWeekForecast(today, nextMode, aim);
  const sign = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
  const seg = `<div class="seg nw-seg" role="group" aria-label="今週の残りの夜の過ごし方">
      <button type="button" data-nm="A" aria-pressed="${nextMode === 'A'}">普段通り寝る</button>
      <button type="button" data-nm="B" aria-pressed="${nextMode === 'B'}">来週の狙いに備える</button></div>
    ${nextMode === 'B' ? `<div class="row nw-aim"><span class="small muted">来週狙う</span>${KINDS.map(k => `<button type="button" class="btn ghost small${k === aim ? ' on' : ''}" data-na="${k}" aria-pressed="${k === aim}">${TYPE_LABEL[k]}</button>`).join('')}</div>
      <p class="small muted">今週の残りの夜は、${TYPE_LABEL[aim]}を控えめにして${TYPE_LABEL[f.proj.counter] || '反対側'}を意識する(${PREP_SHIFT_PT}ポイント寄せる)とみなします。</p>` : ''}`;
  let body;
  if (!f.enough) body = `<p class="small muted">記録が${TREND_MIN_N}件たまると表示します(今${f.n || 0}件)。</p>`;
  else {
    const uLabel = f.partial ? `全期間(${f.n}件)` : '直近100回';
    const left = f.total - f.fixed;
    const status = !left ? '確定' : f.nights <= 1 ? 'ほぼ確定' : 'まだ見込み';
    body = `${forecastHead('来週', f)}
    <p class="small">来週(${Calc.fmtMd(f.S)}〜${Calc.fmtMd(f.end)})の基準 = ${Calc.fmtMd(f.w.from)}〜${Calc.fmtMd(f.w.to)}の${f.total}回</p>
    <div class="row"><span class="small"><b>確定 ${f.fixed}/${f.total}回</b>${left ? `(残り${f.nights}夜は見込み)` : ''}</span><span class="ref">${status}</span></div>
    ${avgBar(k => f.proj[k].mean)}
    <div class="tbl-wrap"><table class="likely-tbl">
      <tr><th></th><th>来週の基準<br><small>30回の見込み</small></th><th>${uLabel}<br><small>普段の寝方</small></th><th>差</th></tr>
      ${KINDS.map(k => `<tr${k === f.top ? ' class="top"' : ''}><td><span class="pct-label">${pctDot(k)}${TYPE_LABEL[k]}</span></td>
        <td class="num">${fmtPct(f.proj[k].mean)}%</td><td class="num">${fmtPct(f.usual[k].mean)}%</td><td class="num">${sign(f.diffs[k])}</td></tr>`).join('')}
    </table></div>
    ${f.partial ? `<div class="row"><span class="small muted">普段の寝方は${f.n}件から算出</span><span class="ref">${f.level}</span></div>` : ''}`;
  }
  return `<section class="card likely" id="nextWeek">
    <h2 class="small-h">🗓 来週の睡眠タイプ予報</h2>
    ${seg}
    ${body}
    ${f.enough ? forecastHit() : ''}
  </section>`;
}
function bindNextWeek(root, today, plan) {
  const card = $('#nextWeek', root); if (!card) return;
  const redo = () => { card.outerHTML = nextWeekCard(today, plan); bindNextWeek(root, today, plan); };
  $$('button[data-nm]', card).forEach(b => b.onclick = () => { nextMode = b.dataset.nm; redo(); });
  $$('button[data-na]', card).forEach(b => b.onclick = () => { nextAim = b.dataset.na; redo(); });
}

// ================= ホーム =================
// ホーム画面に追加したアプリ(standalone)として開いているか。iOS は navigator.standalone も見る
// ブラウザ版とアプリ版は localStorage が別なので、記録も別々に保存される
const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
// 「ブラウザ版です」の案内を閉じたか。保存できない環境では、その画面のあいだだけ閉じる
const BROWSER_NOTE_KEY = 'sleep-type-tool-browser-note-closed';
let browserNoteClosed = false;
const browserNoteHidden = () => { if (browserNoteClosed) return true; try { return localStorage.getItem(BROWSER_NOTE_KEY) === '1'; } catch (e) { return false; } };

// ---- 「ホーム画面に追加」の案内ポップアップ(スマホのブラウザ版だけ。画面の下に出す。どの画面でも1回だけ)
//  出す条件: ホーム画面のアプリで開いていない / スマホ(iPhone・Android) / 開いた日が2日以上(日付で数える。同じ日に何回開いても1回)
//           / 「もう表示しない」を押していない / 「あとで」から14日たっている
//  保存は端末の localStorage だけ(INSTALL_KEY)。バックアップのJSONには入れない
const INSTALL_KEY = 'sleep-type-tool-install';
const INSTALL_LATER_MS = 14 * 86400000;
let installEvt = null, installPopupActive = false, installSetBtn = null, installClose = () => {};
// Android の Chrome は、追加できる状態になると beforeinstallprompt を送ってくる。取っておいて「追加する」で使う
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (installSetBtn) installSetBtn(); });
window.addEventListener('appinstalled', () => { installSave({ never: true }); installClose(); });
const installLoad = () => {
  try {
    const o = JSON.parse(localStorage.getItem(INSTALL_KEY) || '{}') || {};
    return { days: Array.isArray(o.days) ? o.days.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(-2) : [], laterAt: Number.isFinite(o.laterAt) ? o.laterAt : 0, never: o.never === true };
  } catch (e) { return { days: [], laterAt: 0, never: false }; }
};
function installSave(patch) { try { localStorage.setItem(INSTALL_KEY, JSON.stringify({ ...installLoad(), ...patch })); } catch (e) { /* 保存できなければ出さない(数えられないため) */ } }
const installOS = () => {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  return /Android/.test(ua) ? 'android' : '';
};
// 今日の訪問を数えて、案内を出す条件がそろっているか
function installEligible() {
  if (isStandalone() || !installOS()) return false;
  const t = ymd(new Date());
  const st0 = installLoad();
  if (!st0.days.includes(t)) installSave({ days: [...st0.days, t].slice(-2) });
  const st = installLoad();
  return !st.never && st.days.length >= 2 && Date.now() - st.laterAt >= INSTALL_LATER_MS;
}
function showInstallPopup() {
  if (!installPopupActive || document.getElementById('installPop')) return;
  const os = installOS();
  const hasRecs = Store.records().length > 0;
  const pop = document.createElement('section');
  pop.id = 'installPop'; pop.className = 'install-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'ホーム画面に追加');
  const steps = os === 'ios'
    ? '<ol><li>画面の下(または上)の共有ボタン <span class="ip-ic" aria-hidden="true">⎙</span>(□に↑)をタップ</li><li>メニューを少し上へ送り、「ホーム画面に追加」をタップ</li><li>右上の「追加」をタップ</li></ol><p class="small muted">Safari で開いているときの手順です。他のブラウザなら、Safari で開き直してください。</p>'
    : '<div class="ip-android"></div>';
  pop.innerHTML = `<p class="ip-title">ホーム画面に追加すると、アプリのようにすぐ開けます</p>
    ${steps}
    ${os === 'ios' ? (hasRecs
      ? '<p class="ip-warn">⚠ いまの記録は、追加したアプリには引き継がれません。先に <a href="#data" id="ipData">データ管理</a> で JSON を書き出し、追加したアプリの「データ管理」で読み込んでください。</p>'
      : '<p class="small">追加したアプリとブラウザ版では、記録が別々に保存されます。普段使うほうを1つに決めてください(引き継ぐときは <a href="#data" id="ipData">データ管理</a> の JSON を使います)。</p>') : ''}
    <div class="ip-btns"><button type="button" class="btn ghost small" id="ipLater">あとで</button><button type="button" class="btn ghost small" id="ipNever">もう表示しない</button></div>`;
  document.body.append(pop);
  const close = () => { installPopupActive = false; installSetBtn = null; installClose = () => {}; pop.remove(); document.removeEventListener('keydown', onKey); };
  const later = () => { installSave({ laterAt: Date.now() }); close(); };
  const onKey = e => { if (e.key === 'Escape') later(); };
  document.addEventListener('keydown', onKey);
  installClose = close;
  pop.querySelector('#ipLater').onclick = later;
  pop.querySelector('#ipNever').onclick = () => { installSave({ never: true }); close(); };
  const dl = pop.querySelector('#ipData');
  if (dl) dl.onclick = () => close();   // 書き出しに行く。記録はしない(また次の訪問で出る)
  if (os === 'android') {
    const box = pop.querySelector('.ip-android');
    installSetBtn = () => {
      if (installEvt) {
        box.innerHTML = '<button type="button" class="btn" id="ipAdd">追加する</button>';
        box.querySelector('#ipAdd').onclick = async () => {
          const ev = installEvt; installEvt = null;
          try { ev.prompt(); const r = await ev.userChoice; if (r && r.outcome === 'accepted') { installSave({ never: true }); close(); } else later(); }
          catch (e) { later(); }
        };
      } else {
        box.innerHTML = '<ol><li>画面の右上の︙メニューをタップ</li><li>「ホーム画面に追加」または「アプリをインストール」をタップ</li></ol>';
      }
    };
    installSetBtn();   // イベントがまだ・来ないブラウザでは手順の案内。あとからイベントが来たらボタンに替わる
  }
}

// ---- ホーム:今夜の必要時間(時刻は Store とは別の localStorage キーに保存。狙いの切り替えは週間スケジュールを書き換えない)
const NEED_TIME_KEY = 'sleep-type-tool-need-time';
function loadNeedTimes() {
  try {
    const o = JSON.parse(localStorage.getItem(NEED_TIME_KEY) || 'null');
    if (o && typeof o === 'object') {
      const bed = normHm(o.bed), wake = normHm(o.wake);
      if (bed && wake) return { bed, wake };
    }
  } catch (e) { /* 読めなければ初期値 */ }
  const recs = Store.records();
  for (let i = recs.length - 1; i >= 0; i--) {
    const bed = normHm(recs[i].bedTime), wake = normHm(recs[i].wakeTime);
    if (bed && wake) return { bed, wake };
  }
  const last = recs[recs.length - 1];
  return {
    bed: (last && normHm(last.bedTime)) || '23:00',
    wake: (last && normHm(last.wakeTime)) || '07:00',
  };
}
function saveNeedTimes(bed, wake) {
  const b = normHm(bed), w = normHm(wake);
  if (!b || !w) return;
  try { localStorage.setItem(NEED_TIME_KEY, JSON.stringify({ bed: b, wake: w })); } catch (e) { /* 保存できなくても計算は続ける */ }
}
const fmtMinJa = m => { const h = Math.floor(m / 60), mi = m % 60; return h > 0 ? (mi > 0 ? `${h}時間${mi}分` : `${h}時間`) : `${mi}分`; };

function needHeroHtml(aim, bed, wake, today) {
  const prior = Calc.recentRecords(today);
  const sleepMin = Calc.spanMin(bed, wake);
  const nf = sleepMin > 0 ? Calc.needFor(aim, sleepMin, prior) : null;
  if (!nf) {
    return `<p class="small muted">${prior.length < 10 ? '記録が10件たまると出ます' : '今の記録では目安を出せません'}</p>`;
  }
  return `<div class="need-main">
      <span class="need-kind"><i class="t-${aim}"></i>${TYPE_LABEL[aim]}</span>
      <span class="need-time">${fmtMinJa(nf.min)}<small>以上</small></span>
      <span class="need-pct">(${nf.pct}%)</span>
    </div>
    <div class="need-bar-wrap">
      <div class="need-bar" aria-hidden="true"><span class="t-${aim}" style="width:${nf.pct}%"></span></div>
      <div class="need-bar-meta"><span>必要 ${nf.pct}%</span><span>睡眠 ${fmtMinJa(sleepMin)}</span></div>
    </div>
    ${aim === 'suya' ? `<div class="need-rest">${['uto', 'gus'].map(k => `<div><span class="need-rest-k">${TYPE_LABEL[k]}</span> <b>${fmtMinJa(nf.rest[k])}</b> まで</div>`).join('')}<small class="muted">残りを直近30回の平均の比で分けたときの上限</small></div>` : ''}`;
}

function needCardHtml(today, aim, bed, wake) {
  return `<section class="card need-card" id="needCard">
    <div class="need-head"><div class="need-head-l"><h2>今夜の必要時間</h2><span class="ref">目安</span></div></div>
    <div class="need-aims" role="group" aria-label="今夜狙うタイプ">
      ${KINDS.map(k => `<button type="button" class="need-aim k-${k}" data-need-aim="${k}" aria-pressed="${aim === k}">${TYPE_LABEL[k]}</button>`).join('')}
    </div>
    <div class="need-hero" id="needHero">${needHeroHtml(aim, bed, wake, today)}</div>
    <div class="need-times">
      <label class="need-tbox">寝る時刻<input type="time" id="needBed" value="${esc(bed)}"></label>
      <span class="need-tilde" aria-hidden="true">〜</span>
      <label class="need-tbox">起きる時刻<input type="time" id="needWake" value="${esc(wake)}"></label>
    </div>
    <button type="button" class="need-sched-btn" id="openSched">${NEED_SCHED_SVG}<span>週間スケジュールを見る・変える</span></button>
  </section>`;
}

function viewHome(root) {
  // 「今夜」の日付。早朝(NIGHT_START_HOUR 時より前)は前日の夜として扱う。入力の初期日付と同じ規則
  const today = tonightYmd();
  const s = Store.get().settings;
  const plan = Calc.planFor(today);
  const missing = Calc.missingDays(today);
  const recs = Store.records();
  const lastExp = Store.get().lastExportAt;
  const expDays = lastExp ? daysBetween(ymd(new Date(lastExp)), today) : null;
  const needBackup = recs.length > 0 && (lastExp === null || expDays >= s.backupRemindDays);
  const tg0 = Store.targetOf(today);
  let curAim = tg0 && KINDS.includes(tg0.target) ? tg0.target : 'gus';
  let { bed: curBed, wake: curWake } = loadNeedTimes();

  const standalone = isStandalone();
  root.innerHTML = `
  ${!standalone && !browserNoteHidden() && !installPopupActive ? `<section class="note-bar small" id="browserNote">
    <p>ここはブラウザ版です。ホーム画面に追加したアプリとは記録が別々に保存されます。普段使うほうを1つに決めてください(追加の手順は<a href="#about">このアプリについて</a>)。</p>
    <button type="button" class="note-x" id="browserNoteX" aria-label="この案内を閉じる">✕</button></section>` : ''}
  ${(() => { const rc = Store.recovery(); return rc.blocked ? '<section class="msg err">保存データを読み込めず、元のデータを退避できなかったため、保存を止めています。ブラウザの保存領域を空けてから、ページを開き直してください。</section>'
    : rc.list.length ? '<section class="msg warn">保存データの一部を読み込めなかったため、元の内容を退避してあります。<a href="#data">データ管理</a>で書き出せます。</section>' : ''; })()}
  ${standalone && !recs.length ? `<section class="msg ok">記録を引き継ぐには、ブラウザ版の「データ管理」で JSON を書き出し、ここの<a href="#data">データ管理</a>から読み込んでください。</section>` : ''}
  ${needCardHtml(today, curAim, curBed, curWake)}
  ${typeHistoryCard(today)}
  <section class="card" id="homeAvgCard">
    <h2>平均</h2>
    <div class="stack" id="homeAvgBody">${avgRows(today)}</div>
    <div><a class="stat-more-link" href="#stats">詳しい統計 ›</a></div>
  </section>
  ${missing.length ? `<section class="card"><h2>未入力の日</h2><p class="small muted">直近14日で記録がない日</p>
    <div class="row">${missing.map(d => `<a class="btn ghost miss-btn" href="#input?date=${d}">${fmtDate(d)}</a>`).join('')}</div></section>` : ''}
  ${likelyCard(today, plan)}
  ${nextWeekCard(today, plan)}
  ${plan.kind === 'prep' || plan.kind === 'usual' ? windowCard(today, true) : ''}
  ${forecastAbout()}
  <div class="grid2">
    <a class="btn" href="#input">記録を入力</a>
    <a class="btn ghost" href="#calendar">カレンダー</a>
  </div>
  ${needBackup ? `<section class="msg warn">${lastExp ? `最後のバックアップから${expDays}日たちました。` : 'まだバックアップを書き出していません。'}ブラウザのデータを消すと記録も消えます。<a href="#data">データ管理で書き出す</a></section>` : ''}`;

  const needCard = $('#needCard', root);
  if (needCard) {
    const updateHero = () => { const h = $('#needHero', needCard); if (h) h.innerHTML = needHeroHtml(curAim, curBed, curWake, today); };
    $$('[data-need-aim]', needCard).forEach(b => b.onclick = () => {
      curAim = b.dataset.needAim;
      $$('[data-need-aim]', needCard).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.needAim === curAim)));
      updateHero();
    });
    const bedEl = $('#needBed', needCard), wakeEl = $('#needWake', needCard);
    const onTime = () => {
      const nb = normHm(bedEl.value), nw = normHm(wakeEl.value);
      if (!nb || !nw) return;
      curBed = nb; curWake = nw;
      saveNeedTimes(curBed, curWake);
      updateHero();
    };
    if (bedEl) { bedEl.addEventListener('input', onTime); bedEl.addEventListener('change', onTime); }
    if (wakeEl) { wakeEl.addEventListener('input', onTime); wakeEl.addEventListener('change', onTime); }
  }
  bindNextWeek(root, today, plan);
  const openSchedBtn = $('#openSched', root);
  if (openSchedBtn) openSchedBtn.onclick = () => openScheduleModal(mondayOf(today), () => viewHome(root));
  $$('details[data-fold]', root).forEach(el => el.addEventListener('toggle', () => setFoldOpen(el.dataset.fold, el.open)));
  const nx = $('#browserNoteX', root);
  if (nx) nx.onclick = () => {
    browserNoteClosed = true;
    try { localStorage.setItem(BROWSER_NOTE_KEY, '1'); } catch (e) { /* 保存できなくても閉じる */ }
    $('#browserNote', root).remove();
  };
}

// 時刻の入力欄を、入力を終えたときに「HH:MM」へ直す。24〜27時台は 0〜3時台にして、その旨を hint に出す。読めなければ強調
function fixTimeInput(el, hint) {
  const raw = el.value.trim();
  if (!raw) { el.classList.remove('bad'); return; }
  const n = normHm(raw);
  el.classList.toggle('bad', !n);
  if (!n) { if (hint) hint.textContent = `「${raw}」は時刻として読めません。23:30 や 2330 のように入れてください(24〜27時台も可)。`; return; }
  if (hint && isLateHm(raw)) hint.textContent = `${raw} は ${n}(その夜の深夜)として保存します。日付はそのままです。`;
  el.value = n;
}

// 読み取りの詳細(折りたたみ)。実機で読めなかったとき、この部分のスクショを送ってもらえば原因を調べられる
function debugDetails(res) {
  const el = document.createElement('details');
  el.className = 'ocr-debug';
  const dbg = res.debug;
  if (!dbg) return el;
  const L = dbg.loc;
  const band = (b, extra = '') => b ? `y ${b.a}〜${b.b}${extra}` : '見つからず';
  const rows = [
    ['画像サイズ', dbg.size],
    ['割合バー', L && band(L.bar)],
    ['見出し帯', L && band(L.header)],
    ['タイプ帯', L && band(L.pill, L.pill ? `(${TYPE_LABEL[L.pill.cls]})` : '')],
    ['日付帯', L && band(L.dateBand, L.dateBand ? ` / 文字 ${L.dateBand.ta ?? '—'}〜${L.dateBand.tb ?? '—'} / 右端 x ${L.dateBand.xr}` : '')],
    ['色帯の比率', res.bar ? res.bar.join(' / ') : '—'],
    ['読み取り結果', res.error ? res.error : `${res.date ?? '日付?'} ${res.bedTime ?? '?'}〜${res.wakeTime ?? '?'} ${res.sleepMin != null ? minToHm(res.sleepMin) : '?'} ${res.rate ? res.rate.map(v => v ?? '?').join('/') : ''} ${res.type ? TYPE_LABEL[res.type] : 'タイプ?'}`],
    ['処理時間', res.ms != null ? `${res.ms}ms` : '—'],
    ['端末', navigator.userAgent],
  ];
  el.innerHTML = `<summary>読み取りの詳細</summary>
    <p class="small muted">うまく読めなかったときは、ここを開いた画面のスクショを作者に送ってください(この内容は自動では送信されません)。</p>
    <div class="dbg-grid small">${rows.map(r => `<span class="muted">${r[0]}</span><span class="num">${esc(r[1] ?? '—')}</span>`).join('')}</div>`;
  for (const c of dbg.crops) {
    const box = document.createElement('div');
    box.className = 'dbg-crop';
    box.innerHTML = `<div class="small"><b>${esc(c.label)}</b> <span class="muted">認識:</span><span class="num">「${esc(c.raw)}」</span></div>`;
    box.append(c.canvas);
    el.append(box);
  }
  return el;
}

// ================= 入力 =================
// 3つの割合欄:2つ入れると残りを 100−合計 で自動入力
function attachPct(root, onChange) {
  const inputs = $$('[data-pct]', root);
  const msg = $('.pct-msg', root);
  function recompute() {
    const manual = inputs.filter(el => el.dataset.manual === '1');
    const val = el => el.value === '' ? null : Number(el.value);
    inputs.forEach(el => el.classList.remove('bad'));
    $$('.autotag', root).forEach(t => t.classList.add('hidden'));
    let err = '', hint = '';
    const outOfRange = manual.filter(el => !Number.isInteger(val(el)) || val(el) < 0 || val(el) > 100);
    if (outOfRange.length) {
      err = '割合は0〜100の整数で入れてください'; outOfRange.forEach(el => el.classList.add('bad'));
      // 自動で入れた値は、元の値が不正になったので消す
      inputs.filter(el => el.dataset.manual !== '1').forEach(el => { el.value = ''; el.classList.remove('auto'); });
    }
    else if (manual.length === 2) {
      const other = inputs.find(el => el.dataset.manual !== '1');
      const sum = manual.reduce((a, el) => a + val(el), 0);
      if (sum > 100) { err = `2つの合計が${sum}%で、100を超えています`; other.value = ''; other.classList.remove('auto'); manual.forEach(el => el.classList.add('bad')); }
      else { other.value = 100 - sum; other.classList.add('auto'); $(`.autotag[data-for="${other.dataset.pct}"]`, root).classList.remove('hidden'); }
    } else if (manual.length === 3) {
      const sum = manual.reduce((a, el) => a + val(el), 0);
      inputs.forEach(el => el.classList.remove('auto'));
      if (sum !== 100) { err = `合計が${sum}%です。100%になるよう直してください`; inputs.forEach(el => el.classList.add('bad')); }
    } else {
      inputs.filter(el => el.dataset.manual !== '1').forEach(el => { el.value = ''; el.classList.remove('auto'); });
      hint = '2つ入れると、残り1つを自動で入れます';
    }
    msg.className = 'pct-msg msg ' + (err ? 'err' : hint ? 'muted' : '');
    msg.textContent = err || hint;
    if (onChange) onChange();
    return !err;
  }
  inputs.forEach(el => el.addEventListener('input', () => { el.dataset.manual = el.value !== '' ? '1' : ''; el.classList.remove('auto'); recompute(); }));
  return {
    recompute,
    // 値を外から入れる(読み取り結果など)。auto に指定した欄は自動扱い
    set(vals, autoField = '') {
      inputs.forEach(el => { const v = vals[el.dataset.pct]; el.value = v ?? ''; el.dataset.manual = v != null && el.dataset.pct !== autoField ? '1' : ''; el.classList.remove('auto'); });
      recompute();
    },
    read() {
      const ok = recompute();
      const v = Object.fromEntries(inputs.map(el => [el.dataset.pct, el.value === '' ? null : Number(el.value)]));
      const auto = inputs.find(el => el.classList.contains('auto'));
      const filled = KINDS.every(k => v[k] !== null);
      return { ok: ok && filled, vals: v, autoField: auto ? auto.dataset.pct : '' };
    },
  };
}

const pctFields = () => `<div class="grid3">${KINDS.map(k => `
  <label class="f"><span class="pct-label">${pctDot(k)}${TYPE_LABEL[k]} <span class="autotag hidden" data-for="${k}">自動</span></span>
  <input type="number" inputmode="numeric" min="0" max="100" step="1" data-pct="${k}" aria-label="${TYPE_LABEL[k]}(%)"></label>`).join('')}</div>
  <p class="pct-msg msg"></p>`;

const typeOptions = sel => ['', 'none', 'uto', 'suya', 'gus'].map(t => `<option value="${t}" ${t === sel ? 'selected' : ''}>${TYPE_LABEL[t]}</option>`).join('');

// 記録の初期日付:いちばん最近に終わった夜(=ホームの「今夜」の前日)。早朝は前日扱いの規則をホームとそろえる
const defaultDate = () => addDays(tonightYmd(), -1);

function viewInput(root, id, q) {
  const editing = id ? Store.get().records.find(r => r.id === id) : null;
  const r = editing || { date: q.date || defaultDate(), bedTime: '', wakeTime: '', sleepMin: null, type: '', memo: '', source: 'manual' };
  const source = r.source;

  root.innerHTML = `
  ${editing ? '' : `<div id="shots"></div>
  <details class="manual" id="manual" ${q.date ? 'open' : ''}><summary>スクショを使わずに手で入力する</summary>`}
  <form class="card" id="f" novalidate>
    <h2>${editing ? '記録を直す' : '手入力'}</h2>
    <label class="f">日付(ゲームの表示)<input type="date" name="date" value="${esc(r.date)}" required></label>
    <p class="small muted">分割睡眠で同じ日付にもう1回寝たときは、同じ日付でもう1件入れてください(就寝時刻で区別します)。</p>
    <div class="grid2">
      <label class="f">就寝<input type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="23:30" name="bedTime" value="${esc(r.bedTime)}"></label>
      <label class="f">起床<input type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="23:30" name="wakeTime" value="${esc(r.wakeTime)}"></label>
    </div>
    <p class="small muted" id="timeHint">時刻は 23:30 や 2330 のように。ゲームの 24〜27時台(例 25:10)もそのまま入れられます。</p>
    <div class="stack">
      <div class="grid2">
        <label class="f">睡眠時間(時間)<input type="number" inputmode="numeric" min="0" max="23" name="sleepH"></label>
        <label class="f">(分)<input type="number" inputmode="numeric" min="0" max="59" name="sleepM"></label>
      </div>
      <div class="row small"><span id="sleepHint" class="muted"></span><button type="button" class="btn ghost small hidden" id="recalc">時刻から計算し直す</button></div>
    </div>
    <h3>割合(%)</h3>
    ${pctFields()}
    <label class="f">表示タイプ(ゲームの表示)<select name="type">${typeOptions(r.type)}</select></label>
    <label class="f">メモ(任意)<input type="text" name="memo" value="${esc(r.memo)}" maxlength="200"></label>
    <label class="check"><input type="checkbox" name="excluded" ${r.excluded ? 'checked' : ''}>傾向の集計に含めない(計測ミス・放置など)</label>
    <p class="small muted" style="margin-top:-4px">「自分の傾向」の100回・全期間から外します。直近30回(ゲームの平均)には含まれます。</p>
    <p id="formMsg" class="msg"></p>
    <button class="btn block" type="submit">${editing ? '更新する' : '保存する'}</button>
    ${editing ? '<button class="btn ghost block" type="button" id="del">この記録を削除</button>' : ''}
  </form>${editing ? '' : '</details>'}`;
  // スクショの読み取りは、1枚でも複数枚でも同じ流れ(選ぶ → 読み取り → 確認 → 保存)
  if (!editing) mountShots($('#shots', root));

  const f = $('#f', root);
  const pct = attachPct(f);
  // 睡眠時間:ゲームの表示値を正とする。手で変えるまでは就寝・起床からの計算値を入れる
  let sleepEdited = r.sleepMin != null;
  const setSleep = m => { f.sleepH.value = m == null ? '' : Math.floor(m / 60); f.sleepM.value = m == null ? '' : m % 60; };
  const readSleep = () => (f.sleepH.value === '' && f.sleepM.value === '') ? null : Number(f.sleepH.value || 0) * 60 + Number(f.sleepM.value || 0);
  function syncSleep() {
    const span0 = Calc.spanMin(f.bedTime.value, f.wakeTime.value);
    // 就寝と起床が同じ時刻なら 0:00 を自動で入れない
    const span = span0 === 0 ? null : span0;
    if (!sleepEdited) setSleep(span);
    const cur = readSleep();
    $('#sleepHint', root).textContent = span0 === 0 ? '就寝と起床が同じ時刻です。時刻を確認してください'
      : !sleepEdited ? (span != null ? '就寝〜起床から計算した値(ゲームの表示と違えば直してください)' : '')
      : span != null && cur != null && cur !== span ? `就寝〜起床は${minToHm(span)}(ゲームの表示を優先)` : '';
    $('#recalc', root).classList.toggle('hidden', !sleepEdited || span == null || cur === span);
  }
  setSleep(r.sleepMin);
  f.bedTime.addEventListener('input', syncSleep);
  f.wakeTime.addEventListener('input', syncSleep);
  [f.bedTime, f.wakeTime].forEach(el => el.addEventListener('change', () => fixTimeInput(el, $('#timeHint', root))));
  [f.sleepH, f.sleepM].forEach(el => el.addEventListener('input', () => { sleepEdited = true; syncSleep(); }));
  $('#recalc', root).onclick = () => { sleepEdited = false; syncSleep(); };
  syncSleep();
  if (editing) pct.set({ uto: r.utoPct, suya: r.suyaPct, gus: r.gusPct }, r.autoField); else pct.recompute();

  const current = () => ({ date: f.date.value, bedTime: normHm(f.bedTime.value) || '', wakeTime: normHm(f.wakeTime.value) || '', sleepMin: readSleep(), ...pct.read().vals, type: f.type.value });

  // 強調した欄は、手で直したら元に戻す
  f.addEventListener('input', e => { if (!e.target.dataset.pct) e.target.classList.remove('bad'); });
  f.addEventListener('change', e => { if (!e.target.dataset.pct && e.target !== f.bedTime && e.target !== f.wakeTime) e.target.classList.remove('bad'); }); // 時刻は fixTimeInput が判定

  f.onsubmit = async e => {
    e.preventDefault();
    const fm = $('#formMsg', root);
    const p = pct.read();
    const errs = [];
    if (!isYmd(f.date.value)) errs.push('日付を入れてください');
    if (!p.ok) errs.push('割合を確認してください(3つそろって合計100)');
    for (const [el, name] of [[f.bedTime, '就寝'], [f.wakeTime, '起床']]) if (el.value.trim() && !normHm(el.value)) { errs.push(`${name}時刻を確認してください(23:30 のように。24〜27時台も可)`); el.classList.add('bad'); }
    const sm = readSleep();
    const okPart = (v, max) => v === '' || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= max);
    if (sm != null && (!okPart(f.sleepH.value, 23) || !okPart(f.sleepM.value, 59) || sm <= 0 || sm >= 1440)) errs.push('睡眠時間を確認してください(時間は0〜23、分は0〜59の整数)');
    if (errs.length) { fm.className = 'msg err'; fm.textContent = errs.join(' / '); return; }
    const cur = current();
    const rec = { ...(editing || {}), id: editing ? editing.id : Store.newId(), ...cur, utoPct: p.vals.uto, suyaPct: p.vals.suya, gusPct: p.vals.gus,
      autoField: p.autoField, memo: f.memo.value.trim(), excluded: f.excluded.checked, source };
    // スクショから入れた記録を手で直したら「スクショ(修正あり)」にする
    if (editing && source === 'ocr' && ['date', 'bedTime', 'wakeTime', 'sleepMin', 'utoPct', 'suyaPct', 'gusPct', 'type'].some(k => (rec[k] ?? '') !== (editing[k] ?? ''))) rec.source = 'ocr_edited';
    const dup = Store.findDuplicate(rec);
    if (dup && !(await ask(`${fmtDate(rec.date)} ${rec.bedTime || ''} の記録がすでにあります。それでも保存しますか?`, { ok: '保存する' }))) return;
    if (!dup && Store.findSameDateUnsure(rec) && !(await ask(`${fmtDate(rec.date)} の記録がすでにあります(就寝時刻がないため同じ夜か判断できません)。分割睡眠なら、そのまま保存してください。`, { ok: '保存する' }))) return;
    Store.upsertRecord(rec);
    toast(editing ? '更新しました' : '保存しました');
    location.hash = `#calendar?d=${rec.date}`;
  };

  const del = $('#del', root);
  if (del) del.onclick = async () => {
    if (!(await ask('この記録を削除しますか?元に戻せません。', { ok: '削除する', danger: true }))) return;
    Store.deleteRecord(editing.id); toast('削除しました'); location.hash = `#calendar?d=${editing.date}`;
  };
}

// ================= スクショの読み取り(1枚でも複数枚でも) =================
// 入力画面の上に置く。選んだ枚数ぶん読み取り、確認して保存する。保存後はカレンダーのその日へ
function mountShots(root) {
  let items = [];
  root.innerHTML = `
  <section class="card">
    <h2>スクショから読み取る</h2>
    <p class="small muted">睡眠結果の画面のスクショを選んでください。1枚でも、過去分を何枚まとめてでも選べます。読み取り結果を確認してから保存します。画像は端末の外に送りません。</p>
    <input type="file" id="files" accept="image/*" multiple>
    <div id="prog" class="stack hidden"><div class="progress"><span></span></div><p class="small muted" id="progTxt"></p></div>
  </section>
  <section id="results" class="stack"></section>
  <div id="saveBar" class="card hidden"><p class="small" id="saveSum"></p><button class="btn block" id="saveAll">保存する</button></div>`;

  // 1件の状態を確認して、要確認の理由を返す
  function check(it, i) {
    const v = it.v;
    // 読めなかった項目は、手で埋めたら警告を消す
    const filled = { '日付が読めません': isYmd(v.date), '就寝・起床時刻が読めません': !!(v.bedTime && v.wakeTime), '睡眠時間が読めません': v.sleepMin != null, 'タイプの帯が見つかりません': !!v.type };
    const w = it.ocr.error ? [it.ocr.error] : it.ocr.warnings.filter(x => !filled[x]);
    if (!isYmd(v.date) && !w.includes('日付が読めません')) w.push('日付がありません');
    if (it.saveError) w.push(it.saveError);
    if (v.sleepBad) w.push('睡眠時間は 7:41 のように H:MM で入れてください');
    const pv = [v.utoPct, v.suyaPct, v.gusPct];
    if (pv.some(x => x === null || x === '' || isNaN(x))) w.push('割合が足りません');
    else if (pv.some(x => !Number.isInteger(x) || x < 0 || x > 100)) w.push('割合は0〜100の整数にしてください');
    else if (pv.reduce((a, x) => a + Number(x), 0) !== 100) w.push('割合の合計が100ではありません');
    if (isYmd(v.date) && Store.findDuplicate({ ...v, id: null })) w.push('同じ日付・就寝時刻の記録がすでにあります');
    else if (isYmd(v.date) && Store.findSameDateUnsure({ ...v, id: null })) w.push('同じ日付の記録があります(分割睡眠なら そのまま保存)');
    const others = items.filter((o, j) => j < i && !o.saved && o.v.date === v.date);
    if (others.some(o => o.v.bedTime === v.bedTime)) w.push('この一覧の中に同じ日付・就寝時刻があります');
    else if (others.some(o => !o.v.bedTime || !v.bedTime)) w.push('この一覧の中に同じ日付があります(分割睡眠なら そのまま保存)');
    return [...new Set(w)];
  }

  function itemHtml(it, i) {
    const v = it.v;
    return `<div class="bulk-item" data-i="${i}">
      <div class="row"><label class="check grow"><input type="checkbox" data-k="include" ${it.include ? 'checked' : ''}><b class="small">${esc(it.name)}</b></label>${tchip(v.type)}</div>
      <p class="msg warn w"></p>
      <div class="grid2">
        <label class="f">日付<input type="date" data-k="date" value="${esc(v.date || '')}"></label>
        <label class="f">睡眠時間(H:MM)<input type="text" inputmode="numeric" data-k="sleep" value="${v.sleepMin != null ? minToHm(v.sleepMin) : ''}" placeholder="7:41"></label>
        <label class="f">就寝<input type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="23:30" data-k="bedTime" value="${esc(v.bedTime || '')}"></label>
        <label class="f">起床<input type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="23:30" data-k="wakeTime" value="${esc(v.wakeTime || '')}"></label>
      </div>
      <div class="grid3">${KINDS.map(k => `<label class="f"><span class="pct-label">${pctDot(k)}${TYPE_LABEL[k]}</span><input type="number" inputmode="numeric" data-k="${PCT_KEY[k]}" value="${v[PCT_KEY[k]] ?? ''}"></label>`).join('')}</div>
      <label class="f">表示タイプ<select data-k="type">${typeOptions(v.type)}</select></label>
      <label class="check"><input type="checkbox" data-k="excluded" ${v.excluded ? 'checked' : ''}>傾向の集計に含めない(計測ミス・放置など)</label>
      <p class="small muted" style="margin-top:-4px">「自分の傾向」の100回・全期間から外します。直近30回(ゲームの平均)には含まれます。</p>
      ${it.ocr.bar ? `<p class="small muted">色帯の比率:${it.ocr.bar.join(' / ')}</p>` : ''}
      <div class="dbg-slot"></div>
    </div>`;
  }

  function refresh() {
    items.forEach((it, i) => {
      const el = $(`.bulk-item[data-i="${i}"]`, root);
      el.classList.toggle('hidden', !!it.saved);
      if (it.saved) return;
      it.warnings = check(it, i);
      el.classList.toggle('need', it.warnings.length > 0);
      $('.w', el).textContent = it.warnings.length ? '要確認:' + it.warnings.join(' / ') : '';
      // 読めなかった(空の)欄・不正な欄を強調
      $$('[data-k]', el).forEach(inp => {
        if (inp.type === 'checkbox') return; // 保存する・集計に含めないのチェック
        const k = inp.dataset.k, v = it.v[k];
        const bad = inp.value === '' || (k === 'sleep' && it.v.sleepBad) || (/Pct$/.test(k) && (!Number.isInteger(v) || v < 0 || v > 100));
        inp.classList.toggle('bad', bad);
      });
    });
    const rest = items.filter(it => !it.saved);
    const n = rest.filter(it => it.include).length, need = rest.filter(it => it.include && it.warnings.length).length;
    $('#saveSum', root).textContent = rest.length === 1 ? (n ? (need ? '要確認の項目があります。確かめてから保存してください' : '内容を確認して保存してください') : '保存のチェックが外れています')
      : `${rest.length}件中 ${n}件を保存します${need ? `(うち要確認 ${need}件)` : ''}`;
    $('#saveAll', root).textContent = rest.length === 1 ? '保存する' : 'チェックした記録をまとめて保存';
    $('#saveAll', root).disabled = n === 0;
  }

  $('#files', root).onchange = async e => {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    items = [];
    $('#results', root).innerHTML = '';
    $('#saveBar', root).classList.add('hidden');
    const prog = $('#prog', root), bar = $('.progress span', root), txt = $('#progTxt', root);
    prog.classList.remove('hidden');
    for (let i = 0; i < files.length; i++) {
      txt.textContent = `${i + 1} / ${files.length} 枚目を読み取り中…${i === 0 ? '(初回は文字認識の準備に数秒かかります)' : ''}`;
      bar.style.width = `${i / files.length * 100}%`;
      let res;
      try { res = await Ocr.analyzeFile(files[i]); } catch (err) { res = { error: '読み取りに失敗しました:' + err.message }; }
      const v = res.error ? { date: '', bedTime: '', wakeTime: '', sleepMin: null, utoPct: null, suyaPct: null, gusPct: null, type: '' }
        : { date: res.date || '', bedTime: res.bedTime || '', wakeTime: res.wakeTime || '', sleepMin: res.sleepMin, utoPct: res.rate[0], suyaPct: res.rate[1], gusPct: res.rate[2], type: res.type || '' };
      const it = { name: files[i].name, ocr: res, v, include: true };
      items.push(it);
      it.warnings = check(it, items.length - 1);
      // 重複・読み取り失敗はチェックを外しておく
      it.include = !res.error && !it.warnings.some(w => /同じ日付・就寝時刻|日付がありません|日付が読めません|割合が足りません|0〜100/.test(w));
      $('#results', root).insertAdjacentHTML('beforeend', itemHtml(it, items.length - 1));
      $(`.bulk-item[data-i="${items.length - 1}"] .dbg-slot`, root).append(debugDetails(res));
    }
    bar.style.width = '100%';
    txt.textContent = `${files.length}枚の読み取りが終わりました。${items.some(it => it.warnings.length) ? '黄色い枠は要確認です。' : ''}`;
    $('#saveBar', root).classList.remove('hidden');
    refresh();
  };

  $('#results', root).addEventListener('input', e => {
    const el = e.target, box = el.closest('.bulk-item'); if (!box) return;
    const it = items[Number(box.dataset.i)], k = el.dataset.k;
    if (k !== 'include') it.saveError = ''; // 直したら前回の保存失敗の表示を消す
    if (k === 'include') it.include = el.checked;
    else if (k === 'excluded') it.v.excluded = el.checked;
    else if (k === 'sleep') {
      // H:MM 以外の形は空扱いにせず「要確認」にする
      const t = el.value.trim(), m = t.match(/^(\d{1,2}):(\d{2})$/);
      const min = m && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
      it.v.sleepMin = min && min < 1440 ? min : null;
      it.v.sleepBad = t !== '' && it.v.sleepMin === null;
    }
    else if (k === 'bedTime' || k === 'wakeTime') it.v[k] = normHm(el.value) || ''; // 24〜27時台も受け付ける。読めない形は空(要確認)
    else if (k in PCT_KEY || /Pct$/.test(k)) it.v[k] = el.value === '' ? null : Number(el.value);
    else it.v[k] = el.value;
    if (k === 'type') box.querySelector('.tchip').outerHTML = tchip(it.v.type);
    refresh();
  });

  // 時刻欄は入力を終えたら 0:00〜23:59 の形に直して見せる
  $('#results', root).addEventListener('change', e => { if (e.target.dataset.k === 'bedTime' || e.target.dataset.k === 'wakeTime') fixTimeInput(e.target); });

  // まとめて保存。1件ずつ保存し、失敗した件は要確認として一覧に残す。保存できた件は一覧から外す(二重保存しない)
  $('#saveAll', root).onclick = async () => {
    const targets = items.filter(it => it.include && !it.saved);
    const need = targets.filter(it => it.warnings.length);
    if (need.length && !(await ask(`要確認の記録が${need.length}件あります。そのまま保存しますか?(日付・割合などが不正なものは保存されず、一覧に残ります)`, { ok: '保存する' }))) return;
    let saved = 0, failed = 0, dup = 0, lastDate = '';
    for (const it of targets) {
      it.saveError = '';
      try {
        const v = it.v;
        // 保存の直前にもう一度重複を確認する(この一覧で先に保存したもの・前に保存したものを含む)
        if (Store.findDuplicate({ ...v, id: null })) { it.saveError = '同じ日付・就寝時刻の記録がすでにあるため保存しませんでした'; it.include = false; dup++; continue; }
        if (v.sleepBad) throw new Error('睡眠時間の形が正しくありません');
        const rec = { id: Store.newId(), date: v.date, bedTime: v.bedTime, wakeTime: v.wakeTime, sleepMin: v.sleepMin,
          utoPct: v.utoPct, suyaPct: v.suyaPct, gusPct: v.gusPct, type: v.type, autoField: '', memo: '', excluded: !!v.excluded, source: 'ocr' };
        const o = it.ocr;
        if (!o.error && (v.date !== o.date || v.utoPct !== o.rate[0] || v.suyaPct !== o.rate[1] || v.gusPct !== o.rate[2] || v.sleepMin !== o.sleepMin || v.type !== (o.type || '') || v.bedTime !== (o.bedTime || '') || v.wakeTime !== (o.wakeTime || ''))) rec.source = 'ocr_edited';
        Store.upsertRecord(rec); // 日付・時刻・割合が不正ならここで例外になる
        it.saved = true; it.include = false; saved++; lastDate = v.date;
      } catch (err) {
        it.saveError = '保存できませんでした(日付・時刻・割合の合計100・睡眠時間を確認してください)';
        failed++;
      }
    }
    // 結果は必ず知らせる
    const left = failed + dup;
    toast(`${saved}件保存しました` + (left ? `。${left}件は保存せず一覧に残しました` : ''));
    if (!left) { location.hash = saved === 1 ? `#calendar?d=${lastDate}` : '#calendar'; return; }
    $$('.bulk-item', root).forEach(el => { const it = items[Number(el.dataset.i)]; $('[data-k="include"]', el).checked = it.include; });
    refresh();
    $('#saveSum', root).textContent = `${saved}件を保存しました。残りの${items.filter(it => !it.saved).length}件は要確認です。直してからもう一度保存できます。`;
    const first = items.find(it => !it.saved);
    if (first) $(`.bulk-item[data-i="${items.indexOf(first)}"]`, root).scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
}

// ================= カレンダー(縦スクロール) =================
// 月を縦に並べ、指でスクロールして過去・未来へ移動する。月の見出しはスクロール中も上に固定。
// 日をタップすると下からシートで詳細を出す(ページは動かないのでスクロール位置はそのまま)。
// 詳細から入力画面へ行って戻ったときは、離れたときのスクロール位置に戻す。
// カレンダーで最初から見せる過去の日数(約3か月)と、「さらに前の月を表示」で戻れるいちばん古い月
const CAL_PAST_DAYS = 90;
const CAL_OLDEST_MONTH = '2023-07';
const calState = { y: null, from: null }; // 離れたときのスクロール位置と、その時点で一番古く描いていた月
const ymOf = s => s.slice(0, 7);
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };

// ---------- ＋ボタンの選択肢と狙いヘルパー ----------
const AIM_TYPES = ['uto', 'suya', 'gus', 'none'];
const AIM_TYPE_NAME = { uto: 'うとうと', suya: 'すやすや', gus: 'ぐっすり', none: '狙わない' };
const AIM_CH = { uto: 'う', suya: 'す', gus: 'ぐ' };
let calCursor = null; // カレンダーで最後に押した日(まだなら今日)
// 日の狙い。日ごとの設定を優先し、なければ週の設定。「狙わない(none)」や未設定は null
const aimOf = day => { const t = Store.targetOf(day); return t && KINDS.includes(t.target) ? t.target : null; };
// 分割睡眠2回目の狙い(未設定は null。予報などの計算には使わない)
const aim2Of = day => { const p = Store.weekPlan(mondayOf(day)); const t = p && p.dayTargets2 && p.dayTargets2[day]; return t && KINDS.includes(t) ? t : null; };
// 日付マスの狙い色クラス(1回目のみ=上辺+薄塗り / 1回目+2回目=上下2色グラデ / 2回目のみ=下辺)
const aimDayClasses = (a1, a2) => a1 && a2 ? `aim2 k1-${a1} k2-${a2}` : a1 ? `aim k-${a1}` : a2 ? `aim-only2 k2-${a2}` : '';

// ＋ボタンの選択肢
function openAddChoice(cursor, onSaved) {
  const ws = mondayOf(cursor);
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet'; dlg.id = 'addChoice';
  dlg.innerHTML = `<h2>追加</h2><button type="button" class="btn block" data-add="schedule">週間スケジュール</button><a class="btn ghost block" href="#input" data-add="rec">睡眠の記録</a>
    <button type="button" class="btn ghost block" data-add="x">やめる</button>`;
  dlg.addEventListener('click', e => {
    if (e.target === dlg) { dlg.close(); return; }
    const b = e.target.closest('[data-add]'); if (!b) return;
    dlg.close(); dlg.remove();
    if (b.dataset.add === 'schedule') openScheduleModal(ws, onSaved);
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  showDialog(dlg, $('h2', dlg));
}

function viewCalendar(root, id, q) {
  const today = todayYmd(), thisMonth = ymOf(today);
  const recs = Store.records(), d = Store.get();
  const byDate = {};
  recs.forEach(r => (byDate[r.date] = byDate[r.date] || []).push(r));
  const evByDate = Events.byDate(); // 公式イベント(日付の切り替わりは午前4時)
  // 公式の NMD・GSD イベントと重なる月相の期間は、●NMD/🌕GSD の札を出さない(回数つきの公式の表記だけにする)
  const moonKindOf = e => /ニュームーンデー/.test(e.title) ? 'new' : /グッドスリープデー/.test(e.title) ? 'full' : null;
  const officialMoon = Events.list().filter(e => e.from && e.to && moonKindOf(e));
  const dropDay = DropCount.expired(tonightYmd()); // もう直近30回から抜けた日(赤枠。ホームの31回目と同じ日)
  const hasOfficial = sp => officialMoon.some(e => moonKindOf(e) === sp.phase && e.from <= sp.to && e.to >= sp.from);
  // 表示する範囲:過去は「今日の約90日前の月」と「記録のある最初の月」の古いほうまで(上の「さらに前の月を表示」でもっと前へ)。
  // 未来は狙いの設定とイベントに合わせて(最低3か月先)
  const targetDates = d.weekTargets.filter(t => KINDS.includes(t.target)).map(t => addDays(t.weekStart, 6))
    .concat(d.dayTargets.filter(t => KINDS.includes(t.target)).map(t => t.date))
    .concat(Events.list().filter(e => e.to && e.to >= today).map(e => e.to));
  let firstMonth = [ymOf(addDays(today, -CAL_PAST_DAYS)), recs.length ? ymOf(recs[0].date) : thisMonth, ...targetDates.map(ymOf)].sort()[0];
  let lastMonth = [addMonths(thisMonth, 3), ...targetDates.map(t => addMonths(ymOf(t), 1))].sort().pop();
  const want = q.d && isYmd(q.d) ? q.d : null;
  const focusWeek = q.w && isYmd(q.w) ? q.w : null;
  const anchor = want || focusWeek || today;
  const restoring = (want || focusWeek) && calState.y !== null;
  if (!want && !focusWeek) calCursor = null;   // 日を指定せず開き直したときは、カーソルも今日に戻す(画面に見えない週で＋が開かないように)
  if (focusWeek && ymOf(focusWeek) > lastMonth) lastMonth = ymOf(focusWeek);
  // 最初に描く範囲(古い月はスクロールで近づいたら追加する)
  // 見たい月の3か月前から。戻ってきたときは、離れたときに描いていた一番古い月から。記録のある最初の月より前には行かない
  let from = addMonths(ymOf(anchor), -3);
  if (restoring && calState.from && calState.from < from) from = calState.from;
  if (restoring && calState.from && calState.from < firstMonth) firstMonth = calState.from; // 前に「さらに前」で広げた分を保つ
  if (from < firstMonth) from = firstMonth;

  // 週の列(月曜の左):週の計画のフィールドの絵文字だけを出し、押すと週間スケジュールが開く。
  // その週の7日の狙いがすべて同じタイプなら、列をそのタイプの色で塗る(1日でも違う日・狙いのない日があれば塗らない)
  const planField = ws => { const p = Store.weekPlan(ws); return p ? fieldOf(p.field) : null; };
  const weekAim = ws => { const a = aimOf(ws); return a && [1, 2, 3, 4, 5, 6].every(i => aimOf(addDays(ws, i)) === a) ? a : null; };
  const sideLabel = ws => { const f = planField(ws), a = weekAim(ws); return `${Calc.fmtMd(ws)}週${f ? ` ${f.name}` : ''}${a ? ` ${TYPE_LABEL[a]}を狙う週` : ''}。週間スケジュールを開く`; };

  function monthHtml(ym) {
    const [y, m] = ym.split('-').map(Number);
    const first = ym + '-01';
    let html = `<section class="cal-month" data-ym="${ym}">
      <div class="cal-head"><h2>${y}年${m}月</h2>
        <div class="cal-wd"><span></span>${['月', '火', '水', '木', '金', '土', '日'].map((w, i) => `<span class="${i === 5 ? 'sat' : i === 6 ? 'sun' : ''}">${w}</span>`).join('')}</div></div>`;
    for (let ws = mondayOf(first); ymOf(ws) <= ym; ws = addDays(ws, 7)) {
      let cells = '';
      for (let i = 0; i < 7; i++) {
        const day = addDays(ws, i);
        if (ymOf(day) !== ym) { cells += '<span class="day blank"></span>'; continue; }
        const rs = byDate[day] || [];
        const aim = aimOf(day), aim2 = aim2Of(day);
        const evs = evByDate[day] || [];
        const mn = Moon.markOf(day);
        cells += `<button type="button" class="day ${i === 5 ? 'is-sat' : i === 6 ? 'is-sun' : ''} ${day === today ? 'today' : ''} ${day === (calCursor || today) ? 'cursor' : ''} ${day === dropDay ? 'drop' : ''} ${aimDayClasses(aim, aim2)}" data-d="${day}"
          aria-label="${fmtDateLong(day)}${rs.length ? ' ' + rs.map(r => TYPE_LABEL[r.type]).join('・') : ' 記録なし'}${aim ? ' 狙い' + TARGET_LABEL[aim] : ''}${aim2 ? ' 2回目狙い' + TARGET_LABEL[aim2] : ''}${day === dropDay ? ' 直近30回から抜けた日' : ''}${evs.length ? ' イベント ' + esc(evs.map(e => Events.displayTitle(e.title)).join('、')) : ''}${mn ? ` ${mn.mark}(${MOON_NAME[mn.phase]}${mn.exact ? 'の日' : 'の前後'})` : ''}">
          <span class="dline"><span class="d">${Number(day.slice(8))}</span></span>
          ${rs.map(r => `<span class="tl ${r.type ? 't-' + r.type : 't-empty'}">${SHORT[r.type]}</span>${r.excluded ? '<span class="exm">集計外</span>' : ''}`).join('')}
        </button>`;
      }
      // この週(この月の分)に開催中のイベント名を短くして並べる(2週開催や月またぎのイベントも、開催中の各週すべてに帯を出す。1列だけに切れた断片は layoutBars で省く)
      const wfrom = ymOf(ws) === ym ? ws : first, wto = ymOf(addDays(ws, 6)) === ym ? addDays(ws, 6) : addDays(addMonths(ym, 1) + '-01', -1);
      const wevs = [];
      for (let i = 0; i < 7; i++) {
        const day = addDays(ws, i);
        if (ymOf(day) !== ym) continue;
        for (const e of evByDate[day] || []) if (!wevs.includes(e)) wevs.push(e);
      }
      // 帯はその週の開始日の列から(終了日の列まで)。段への詰め方と、文字が収まらないときの伸ばし方は layoutBars() が決める
      const col = day => daysBetween(ws, day) + 1;
      const clip = (a, b) => [a < wfrom ? wfrom : a, b > wto ? wto : b];
      const bars = [];
      for (const e of wevs) {
        const [a, b] = clip(e.from, e.to);
        const yami = Events.isYami(e), md = Events.isMoonDay(e), mk = md ? moonKindOf(e) : '';
        const name = Events.displayTitle(e.title).replace(/^【[^】]*】\s*/, '').replace(/[「」]/g, '');
        bars.push(`<button type="button" class="bar ev-bar ${yami ? 'free' : ''} ${md ? 'moon-ev ' + mk : ''}" data-s="${col(a)}" data-e="${col(b)}"${md ? ` data-fixed="1" data-short="${mk === 'full' ? 'GSD' : 'NMD'}"` : ''}
          data-full="${esc(Events.displayTitle(e.title))}${yami ? `(${YAMI}:${YAMI_NOTE}イベント)` : ''}" data-period="${esc(Events.periodLabel(e))}">${yami ? allTypeSvg(15.5) : ''}${md ? moonIconOf(e) : ''}${esc(name)}</button>`);
      }
      // GSD/NMD:その日の列の真上だけに短い札(日付の範囲は書かない)。列の位置は動かさない。
      // 期間の日が1日でも入る週すべてに出す。公式のイベントがあれば出さない(回数つきの公式の帯が代わりに出る)
      for (const sp of Moon.spansBetween(wfrom, wto)) {
        if (hasOfficial(sp)) continue;
        const [a, b] = clip(sp.from, sp.to);
        bars.push(`<button type="button" class="bar moon-bar ${sp.phase}" data-s="${col(a)}" data-e="${col(b)}" data-fixed="1" data-short="${sp.mark}"
          data-full="${sp.mark}(${MOON_NAME[sp.phase]}の前後)" data-period="${esc(`${Calc.fmtMd(sp.from)}〜${Calc.fmtMd(sp.to)}(${MOON_NAME[sp.phase]} ${fmtDate(sp.center)} ${sp.time})`)}">${MOON_ICON[sp.phase]}${sp.mark}</button>`);
      }
      // 左端が週の列、その右に7日のマス、マスの下に帯(GSD・NMD の段、その下にイベント)
      const wa = weekAim(ws), pf = planField(ws);
      html += `<div class="cal-week">
        <button type="button" class="wk-side ${wa ? 'k-' + wa : ''}" data-ws="${ws}" aria-label="${esc(sideLabel(ws))}">${pf ? pf.emoji : WC_SIDE_CAL_SVG}</button>
        <div class="cal-days">${cells}</div>
        ${bars.length ? `<div class="wk-bars" data-max="${col(wto)}">${bars.join('')}</div>` : ''}</div>`;
    }
    return html + '</section>';
  }
  const range = (a, b) => { const out = []; for (let ym = a; ym <= b; ym = addMonths(ym, 1)) out.push(ym); return out; };

  root.innerHTML = `
    <div class="cal-legend">
      <span><i class="lg-dot" style="background:var(--t-uto)"></i>うと</span>
      <span><i class="lg-dot" style="background:var(--t-suya)"></i>すや</span>
      <span><i class="lg-dot" style="background:var(--t-gus)"></i>ぐっ</span>
      <span>${allTypeSvg(14, 'alltype-tag-ic')}${YAMI}(全種出現)</span>
      <span>${MOON_ICON.full}GSD / ●NMD</span>
      <span><i class="lg-drop"></i>窓から抜けた日</span>
      <span>左端→週間スケジュール</span>
    </div>
    <div id="calTop" class="small muted cal-more"></div>
    <div id="calList">${range(from, lastMonth).map(monthHtml).join('')}</div>
    <p class="small muted" style="text-align:center">${Number(lastMonth.slice(0, 4))}年${Number(lastMonth.slice(5))}月まで表示しています</p>
    <button type="button" class="btn today-btn" id="toToday">今日</button>
    <dialog id="daySheet" class="sheet"><div id="daySheetBody"></div>
      <div class="sheet-foot"><a class="btn ghost" id="sheetAdd" href="#input">この日の記録を追加</a><button type="button" class="btn ghost" id="sheetClose">閉じる</button></div></dialog>`;

  const list = $('#calList', root), topEl = $('#calTop', root);
  // 古い月を追加する。追加した高さぶんスクロール位置をずらして、見ている場所を動かさない
  // 週の行の帯を上の段から詰めて並べる。1段目は狙う週の札と公式イベントの帯、その下が NMD・GSD。
  // 帯は開始日の列から始めるのが基本。上の段に空きがあれば、イベントの期間内で右にずらして入れる。
  // 文字が収まる幅まで伸ばし(最大で日曜の列まで)、それでも収まらない分は「…」で省略
  const GAP = 3;
  function layoutBars(scope) {
    for (const box of $$('.wk-bars:not(.laid)', scope)) {
      box.classList.add('laid');
      const colW = (box.clientWidth - GAP * 6) / 7;
      const colsFor = px => { let n = 1; while (n < 7 && n * colW + (n - 1) * GAP < px) n++; return n; };
      const rows = []; // rows[r][c] = 使用中(イベントの帯。月相の段の下に置くので、段の番号は月相の段数ぶんずらして使う)
      const free = (r, a, b) => { for (let c = a; c <= b; c++) if (rows[r] && rows[r][c]) return false; return true; };
      const take = (r, a, b) => { rows[r] = rows[r] || []; for (let c = a; c <= b; c++) rows[r][c] = true; };
      const items = [...box.children];
      // NMD・GSD(公式の回数つきの帯と ●NMD/🌕GSD の札)は、日付のすぐ下の段に、その日の列だけに置く。その下にイベントの帯。
      // 幅に収まらなければ「NMD」「GSD」とだけ書く
      const mrows = [];
      for (const el of items.filter(x => x.dataset.fixed)) {
        const s = Number(el.dataset.s), e = Number(el.dataset.e);
        const mfree = r => { for (let c = s; c <= e; c++) if (mrows[r] && mrows[r][c]) return false; return true; };
        let r = 0; while (!mfree(r)) r++;
        mrows[r] = mrows[r] || []; for (let c = s; c <= e; c++) mrows[r][c] = true;
        el.style.gridRow = String(r + 1); el.style.gridColumn = `${s} / ${e + 1}`;
        if (el.scrollWidth > el.clientWidth + 1 && el.dataset.short) { el.textContent = el.dataset.short; el.classList.add('short'); }
      }
      const base = mrows.length;
      const maxCol = Number(box.dataset.max) || 7;
      for (const el of items.filter(x => !x.dataset.fixed)) {
        el.style.gridColumn = '1 / 2';
        const need = colsFor(el.scrollWidth + 1); // 文字に必要な列数
        const s = Number(el.dataset.s), e = Number(el.dataset.e);
        // イベントの期間内(開始列〜終了列)の空きを探す(月末の空白列にはみ出さないよう maxCol で止める)
        const fit = r => {
          for (let c = s; c <= e; c++) {
            const end = Math.min(maxCol, Math.max(e, c + need - 1));
            if (c + need - 1 <= maxCol && free(r, c, end)) return [r, c, end];
          }
          return null;
        };
        // 1段目に全文が入らなくても、2列以上の空きがあれば「…」で省略して入れる
        const squeeze = () => {
          for (let c = s; c <= e; c++) {
            if (!free(0, c, c)) continue;
            let end = c;
            while (end < maxCol && free(0, end + 1, end + 1)) end++;
            if (end > c) return [0, c, end];
          }
          return null;
        };
        let spot = rows.length ? fit(0) || squeeze() : null;
        for (let r = 1; r < rows.length && !spot; r++) spot = fit(r);
        if (!spot) spot = [rows.length, s, Math.min(maxCol, Math.max(e, s + need - 1))]; // 新しい段
        // 1列ぶんの幅にしかならないイベントの帯(日曜だけに切れた断片など)は描かない。日の詳細・ホーム・狙い設定には出る
        if (spot[1] === spot[2] && el.classList.contains('ev-bar') && !el.classList.contains('moon-ev')) { el.remove(); continue; }
        take(...spot);
        el.style.gridRow = String(base + spot[0] + 1);
        el.style.gridColumn = `${spot[1]} / ${spot[2] + 1}`;
      }
      if (!box.children.length) box.remove(); // 帯が全部なくなった週は、空の段を残さない
      else box.parentElement.style.setProperty('--bh', `${box.offsetHeight + 4}px`); // 帯の高さぶん、マスの内側の下を空ける
    }
  }
  layoutBars(list);

  function prepend(n = 6) {
    if (from <= firstMonth) return false;
    const newFrom = [addMonths(from, -n), firstMonth].sort().pop();
    const h0 = document.documentElement.scrollHeight, y0 = window.scrollY;
    list.insertAdjacentHTML('afterbegin', range(newFrom, addMonths(from, -1)).map(monthHtml).join(''));
    layoutBars(list);
    from = newFrom;
    window.scrollTo(0, y0 + document.documentElement.scrollHeight - h0);
    renderTop();
    return true;
  }
  // いちばん上:まだ読み込む月があれば「読み込み中」、範囲の端まで来たら「さらに前の月を表示」
  function renderTop() {
    if (from > firstMonth) topEl.textContent = '前の月を読み込み中…';
    else if (firstMonth > CAL_OLDEST_MONTH) topEl.innerHTML = '<button type="button" class="btn ghost small" id="calOlder">さらに前の月を表示</button>';
    else topEl.textContent = '';
  }
  topEl.addEventListener('click', e => {
    if (!e.target.closest('#calOlder')) return;
    firstMonth = [addMonths(firstMonth, -3), CAL_OLDEST_MONTH].sort().pop();
    prepend(3);
  });
  renderTop();
  // 上端から600px以内に来たら古い月を追加(スクロールのたびに軽く確認するだけ。passive なのでスクロールを止めない)
  let watching = false;
  const onScroll = () => { if (watching && window.scrollY < 600) prepend(); };
  window.addEventListener('scroll', onScroll, { passive: true });

  const scrollToDay = (day, behavior = 'auto') => {
    const el = $(`.day[data-d="${day}"]`, root) || $(`.cal-month[data-ym="${ymOf(day)}"]`, root);
    if (!el) return;
    const head = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 50;
    const y = el.getBoundingClientRect().top + window.scrollY - head - 120; // 月の見出しの下に見えるよう少し上に余白
    window.scrollTo({ top: Math.max(0, y), behavior });
  };

  // 日の詳細(シート)
  const sheet = $('#daySheet', root);
  function openDay(day) {
    $('#daySheetBody', root).innerHTML = calDetailHtml(day, byDate[day] || []);
    $('#sheetAdd', root).setAttribute('href', `#input?date=${day}`);
    history.replaceState(null, '', `#calendar?d=${day}`); // 入力画面から戻ったとき、この日とスクロール位置に戻れるように
    sheet.dataset.day = day;
    if (!sheet.open) showDialog(sheet, $('#daySheetBody h2', root));
    sheet.scrollTop = 0;
  }
  // 閉じたら URL から日付を外す(ほかの画面へ移るときに閉じた場合は、移った先の URL を変えない)
  const clearDay = () => { if (location.hash.startsWith('#calendar')) history.replaceState(null, '', '#calendar'); };
  const closeSheet = () => { sheet.close(); clearDay(); };
  sheet.addEventListener('close', clearDay); // Esc キーで閉じたとき
  sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); }); // 外側(背景)をタップで閉じる
  $('#sheetClose', root).onclick = closeSheet;
  // 日の詳細の「傾向の集計に含めない」切り替え。マスの「集計外」の印も付け直す
  $('#daySheetBody', root).addEventListener('click', e => {
    const b = e.target.closest('button[data-ex]'); if (!b) return;
    const day = sheet.dataset.day, rs = byDate[day] || [], r = rs.find(x => x.id === b.dataset.ex); if (!r) return;
    Store.setExcluded(r.id, !r.excluded);
    toast(r.excluded ? '集計外にしました' : '集計外を解除しました');
    const cell = $(`button.day[data-d="${day}"]`, list), has = rs.some(x => x.excluded), m = cell && $('.exm', cell);
    if (cell && has && !m) $('.d', cell).insertAdjacentHTML('afterend', '<span class="exm">集計外</span>');
    if (m && !has) m.remove();
    // 描き直しても、開いていた「この記録について」は開いたままにする
    const body = $('#daySheetBody', root), opened = [...$$('details.rec-about[open]', body)].map(el => el.dataset.rec);
    body.innerHTML = calDetailHtml(day, rs);
    for (const el of $$('details.rec-about', body)) el.open = opened.includes(el.dataset.rec);
  });
  // 週間スケジュールを閉じたあと、カレンダーのマスの狙い色と週頭の絵文字・色をまとめて更新する
  const refreshCalSchedule = () => {
    for (const cell of $$('button.day', list)) {
      const day = cell.dataset.d, aim = aimOf(day), aim2 = aim2Of(day);
      cell.classList.remove('aim', 'aim2', 'aim-only2', 'k-uto', 'k-suya', 'k-gus', 'k1-uto', 'k1-suya', 'k1-gus', 'k2-uto', 'k2-suya', 'k2-gus');
      const cls = aimDayClasses(aim, aim2);
      if (cls) cell.classList.add(...cls.split(' '));
    }
    for (const el of $$('button.wk-side', list)) {
      const ws = el.dataset.ws, wa = weekAim(ws), f = planField(ws);
      el.classList.remove('k-uto', 'k-suya', 'k-gus');
      if (wa) el.classList.add('k-' + wa);
      el.innerHTML = f ? f.emoji : WC_SIDE_CAL_SVG;
      el.setAttribute('aria-label', sideLabel(ws));
    }
  };
  const setCursor = day => {
    calCursor = day;
    for (const c of $$('button.day.cursor', list)) c.classList.remove('cursor');
    const el = $(`button.day[data-d="${day}"]`, list); if (el) el.classList.add('cursor');
  };
  const onFab = e => { e.preventDefault(); openAddChoice(calCursor || today, refreshCalSchedule); };
  $('#fab').addEventListener('click', onFab);
  list.addEventListener('click', e => {
    const side = e.target.closest('button.wk-side');
    if (side) { openScheduleModal(side.dataset.ws, refreshCalSchedule); return; }
    const bar = e.target.closest('button.bar');
    if (bar) { ask(`${bar.dataset.full}\n${bar.dataset.period}`, { ok: '閉じる', cancel: null }); return; }
    const b = e.target.closest('button.day'); if (b) { if (b.dataset.d === (calCursor || today)) openDay(b.dataset.d); else setCursor(b.dataset.d); }   // カーソルのある日をもう一度押したときだけ詳細を開く
  });
  $('#toToday', root).onclick = () => { setCursor(today); scrollToDay(today, 'smooth'); };   // 今日までスクロールし、カーソルも今日へ(シートは開かない)

  // 位置合わせは route() のスクロールリセットの後に行う
  setTimeout(() => {
    if (restoring && !focusWeek) window.scrollTo(0, calState.y);
    else scrollToDay(anchor);
    if (want) { setCursor(want); openDay(want); }
    watching = true; onScroll(); // 位置を合わせてから、上端に近づいたら古い月を追加する監視を始める
  }, 0);

  return () => {
    calState.y = window.scrollY; calState.from = from;
    window.removeEventListener('scroll', onScroll);
    $('#fab').removeEventListener('click', onFab);
    if (sheet.open) sheet.close();
  };
}

function calDetailHtml(d, rs) {
  const tg = Store.targetOf(d);
  const a30n = Calc.averageAt(d, 'count');
  // 比較の1行:ラベル・帯・割合。列の見出しは比較ブロックに1回だけ
  const cmpRow = (label, pcts, fmt = fmtPct, range = '') => `<div class="stack avg3-row"><div class="row avg3-head"><b class="small">${label}</b>${range}</div>
    ${avgBar(pcts)}
    <div class="avg3 num small">${KINDS.map(k => `<span>${fmt(pcts(k))}%</span>`).join('')}</div></div>`;
  // 平均に使った記録(est.priorRecs)の最も古い日〜最も新しい日。記録がなければ出さない
  const priorRange = est => { const p = est.priorRecs; return p && p.length ? `<span class="avg-range muted">${Calc.fmtMd(p[0].date)}〜${Calc.fmtMd(p[p.length - 1].date)}</span>` : ''; };
  // est.prior に使った記録(この夜は含まない)の30回目(一番古い記録)。30件に満たなければ出さない
  const oldestNote = est => {
    if (est.priorRecs.length < RANGE_N) return '';
    const old = est.priorRecs[0];
    return `<p class="small muted">${RANGE_N}回目(一番古い記録)は ${Calc.fmtMd(old.date)}${old.bedTime ? ` ${old.bedTime}就寝` : ''}の記録</p>`;
  };
  const items = rs.map(r => {
    const est = Calc.estimateType(r, 'count');
    // est.prior の呼び名。30回そろって初めて「直近30回ゲーム内平均」と言える。足りない日は実際の回数で書く
    const full = est && est.prior.n >= RANGE_N;
    const avgName = full ? `直近${RANGE_N}回ゲーム内平均` : est ? `それまでの${est.prior.n}回の平均` : '';
    return `<div class="stack">
      <div class="row">${rs.length > 1 ? `<span class="ref">${rs.indexOf(r) + 1}件目</span>` : ''}${tchip(r.type)}${r.excluded ? '<span class="exm-tag">集計外</span>' : ''}<span class="small muted">${r.bedTime || '--:--'}〜${r.wakeTime || '--:--'}</span>
        <span class="small">${r.sleepMin != null ? minToHm(r.sleepMin) : ''}</span><a class="btn ghost small" href="#input/${esc(r.id)}" style="margin-left:auto">直す</a></div>
      <div class="stack cmp">
        <div class="avg3 avg3-legend small">${KINDS.map(k => `<span class="pct-label">${pctDot(k)}${TYPE_LABEL[k]}</span>`).join('')}</div>
        ${cmpRow('この夜', k => r[PCT_KEY[k]], String)}
        ${est ? `${cmpRow(full ? avgName : `${avgName}(${RANGE_N}回未満)`, k => est.prior[k].mean, fmtPct, priorRange(est))}
        <div class="stack avg3-row"><b class="small">${full ? 'ゲーム内平均' : '平均'}との差</b>
          <div class="avg3 num small">${KINDS.map(k => `<span>${est.diffs[k] >= 0 ? '+' : ''}${est.diffs[k].toFixed(1)}</span>`).join('')}</div></div>` : ''}
      </div>
      ${rs.indexOf(r) === 0 ? typeHistoryCard(d, true) : ''}
      ${est ? `<p class="small">アプリ内の計算:${tchip(est.type)}</p>` : '<p class="small muted">これより前の記録がないため、アプリ内の計算は出せません。</p>'}
      ${r.memo ? `<p class="small">メモ:${esc(r.memo)}</p>` : ''}
      <details class="fold rec-about" data-rec="${esc(r.id)}"><summary class="small">この記録について</summary>
        <div class="stack">
          ${est ? `<p class="small muted">${est.ranks
            ? `アプリ内の計算は、この夜の割合が${full ? `直近${RANGE_N}回` : `それまでの${est.prior.n}回`}の中で一番上位だったタイプを選んでいます。どのタイプも上位${Math.round((1 - TYPE_RANK_MIN) * 100)}%に入らなければ「とくちょうなし」(決め方もしきい値も推定)`
            : `記録が${TYPE_OWN_MIN_N}回そろうまでは、世界平均の代わりの仮の値(${KINDS.map(k => `${TYPE_LABEL[k]}${WORLD_AVG_GUESS[k]}%`).join('・')})より${WORLD_NEAR_PT}ポイント以上多いタイプをアプリ内の計算の結果にしています(仮の値)`}</p>` : ''}
          <p class="small muted">入力元:${{ manual: '手入力', ocr: 'スクショ', ocr_edited: 'スクショ(修正あり)' }[r.source]}</p>
          <div class="row"><button type="button" class="btn ghost small" data-ex="${esc(r.id)}">${r.excluded ? '集計外を解除' : '傾向の集計に含めない'}</button>
            <span class="small muted">計測ミス・放置など。「自分の傾向」の100回・全期間から外します。直近30回(ゲームの平均)には含まれます。</span></div>
          ${est ? oldestNote(est) : ''}
        </div>
      </details>
    </div>`;
  }).join('');
  return `<div class="stack">
    <h2>${fmtDateLong(d)}</h2>
    <p class="small">狙い:${tg ? `${TARGET_LABEL[tg.target]}(${tg.from === 'day' ? '日の設定' : '週の設定'})` : '未設定'}</p>
    ${(() => { const p = Store.dayPlan(d), sh = effectiveMult('shards', d), ex = effectiveMult('sleepExp', d); return `${p && p.target2 ? `<p class="small">2回目狙い:${TARGET_LABEL[p.target2]}</p>` : ''}${p && p.splitPct != null ? `<p class="small">割合(計画):${p.splitPct}:${100 - p.splitPct}</p>` : ''}${p && p.field ? `<p class="small">フィールド:${p.field.emoji}${esc(p.field.name)}</p>` : ''}${sh.val !== 1 ? `<p class="small">ゆめのかけら倍率:×${sh.val}</p>` : ''}${ex.val !== 1 ? `<p class="small">睡眠EXP倍率:×${ex.val}</p>` : ''}${p && p.incenses && p.incenses.length ? `<p class="small">お香:${p.incenses.map(n => esc(incenseLabel(n))).join('・')}</p>` : ''}${p && p.incenses2 && p.incenses2.length ? `<p class="small">2回目お香:${p.incenses2.map(n => esc(incenseLabel(n))).join('・')}</p>` : ''}${p && p.note ? `<p class="small plan-note">計画メモ:${esc(p.note)}</p>` : ''}`; })()}
    ${(() => { const mn = Moon.markOf(d); return mn ? `<p class="small"><span class="moon-tag ${mn.phase}">${MOON_ICON[mn.phase]}${mn.mark}</span> ${MOON_NAME[mn.phase]}:${fmtDate(mn.center)} ${mn.time}(日本時間)${mn.exact ? '' : `。この日は${MOON_NAME[mn.phase]}の${d < mn.center ? '前日' : '翌日'}`}</p>` : ''; })()}
    ${eventListHtml(Events.byDate()[d] || [])}
    <div class="list">${items || '<p class="small muted">記録はありません。</p>'}</div>
    ${rs.length ? '' : `<h3>この日時点の平均</h3>${avgBlock(a30n, '直近30回')}`}
  </div>`;
}

// ================= 週間スケジュール =================
// 週の期間ラベル(例: 12月21日(月)〜27日(日) / 月をまたぐときは 11月30日(月)〜12月6日(日))
function fmtWeekRange(ws, refYear) {
  const s = parseYmd(ws), e = parseYmd(addDays(ws, 6));
  const yPrefix = s.getFullYear() !== refYear ? `${s.getFullYear()}年` : '';
  const endPart = s.getMonth() === e.getMonth()
    ? `${e.getDate()}日(${WD[e.getDay()]})`
    : `${e.getMonth() + 1}月${e.getDate()}日(${WD[e.getDay()]})`;
  return `${yPrefix}${s.getMonth() + 1}月${s.getDate()}日(${WD[s.getDay()]})〜${endPart}`;
}

// 過去に手入力したお香(定番以外)を新しい順に最大12件集める(1回目・2回目とも)
function recentCustomIncenses() {
  const seen = new Set([...INCENSE_PRESETS, 'かいふく', 'なかよし']), out = [];
  const plans = (Store.get().weekPlans || []).slice().sort((a, b) => a.weekStart < b.weekStart ? 1 : -1);
  for (const p of plans) {
    for (const src of [p.incenses, p.incenses2]) {
      if (!src) continue;
      for (const arr of Object.values(src)) {
        if (!Array.isArray(arr)) continue;
        for (const name of arr) {
          if (name && !seen.has(name)) { seen.add(name); out.push(name); if (out.length >= 12) return out; }
        }
      }
    }
  }
  return out;
}

// 指定日の自動倍率(events.json の公式イベント倍率)。複数重複時は公式仕様どおり最大値
function autoMult(kind, day) {
  if (kind === 'shards') return Events.multOn(day, 'shardMults');
  if (kind === 'drowsyMult') return Events.multOn(day, 'drowsyMults');
  return Events.multOn(day, 'expMults'); // 公式記事から取った events.json の倍率だけを使う(満月の計算では足さない)
}
// 手動上書きがあればそれを優先し、なければイベント自動倍率を返す
function effectiveMult(kind, day) {
  const wp = Store.weekPlan(mondayOf(day));
  const m = wp && wp[kind] && wp[kind][day];
  const auto = autoMult(kind, day);
  return m != null ? { val: m, auto, manual: m !== auto } : { val: auto, auto, manual: false };
}

const WC_CAL_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/></svg>';
// 週間スケジュールのお香セル表示モード(後で切り替えたい場合はここを変えるだけ):
// 'bigmix'  : 現行③ 定番5種は枠いっぱい大おこうSVG(文字なし) / ポケモン等は汎用ミニおこう＋名前
// 'allpot'  : 案① 定番5種もポケモン等もミニおこう＋名前で統一
// 'softpoke': 案② 定番5種はミニおこう＋名前 / ポケモン等はパステル地＋文字のみ
// 比較用サンプルはリポジトリ外 docs/schedule-incense-samples.html にも保存
const WC_INC_STYLE = 'bigmix';
const WC_POT_COLORS = {
  grow:   { body: '#f05252', dark: '#a61e1e', lid: '#fff2f2', vent: '#991b1b', steam: '#fca5a5' },
  luck:   { body: '#fcd34d', dark: '#b47b00', lid: '#fffef0', vent: '#926000', steam: '#fde68a' },
  heal:   { body: '#34d366', dark: '#15803d', lid: '#f0fff4', vent: '#166534', steam: '#86efac' },
  focus:  { body: '#4aa3ff', dark: '#1d4ed8', lid: '#f0f7ff', vent: '#1e40af', steam: '#93c5fd' },
  friend: { body: '#f472b6', dark: '#9d174d', lid: '#fff2f8', vent: '#831843', steam: '#f9a8d4' },
  poke:   { body: '#8b95f6', dark: '#4650b8', lid: '#f5f6ff', vent: '#3f469e', steam: '#c7ccff' },
};
const WC_POT_EMBLEM = {
  grow:   '<path d="M-4.6 3.0 L0 -0.6 L4.6 3.0 M-4.6 -0.2 L0 -3.8 L4.6 -0.2" fill="none" stroke="#fef08a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  luck:   '<g fill="#23962e"><circle cx="-2.1" cy="-2.0" r="2.2"/><circle cx="2.1" cy="-2.0" r="2.2"/><circle cx="-2.1" cy="1.8" r="2.2"/><circle cx="2.1" cy="1.8" r="2.2"/><path d="M0 1.4 L-1.1 4.8" stroke="#23962e" stroke-width="1.6" stroke-linecap="round"/></g>',
  heal:   '<path d="M0 -4.8 L1.3 -1.3 L4.8 0 L1.3 1.3 L0 4.8 L-1.3 1.3 L-4.8 0 L-1.3 -1.3 Z" fill="#ffffff"/>',
  focus:  '<g stroke="#ffffff" stroke-width="1.8" fill="none" stroke-linecap="round"><circle cx="0" cy="0" r="3.1"/><path d="M0 -4.8 V-3.4 M0 3.4 V4.8 M-4.8 0 H-3.4 M3.4 0 H4.8"/></g>',
  friend: '<path d="M0 4.3 C0 4.3 -4.8 1.2 -4.8 -1.5 C-4.8 -3.1 -3.6 -4.2 -2.1 -4.2 C-1.1 -4.2 -0.3 -3.6 0 -2.8 C0.3 -3.6 1.1 -4.2 2.1 -4.2 C3.6 -4.2 4.8 -3.1 4.8 -1.5 C4.8 1.2 0 4.3 0 4.3 Z" fill="#ffffff"/>',
  poke:   '<path d="M0 -4.7 L1.4 -1.6 L4.7 -1.2 L2.2 1.1 L2.9 4.4 L0 2.7 L-2.9 4.4 L-2.2 1.1 L-4.7 -1.2 L-1.4 -1.6 Z" fill="#ffffff"/>',
};
function incensePotSvg(kind, w = 20, h = 18) {
  const c = WC_POT_COLORS[kind];
  if (!c) return '';
  return `<svg class="wc-pot-svg" viewBox="0 0 36 32" width="${w}" height="${h}" aria-hidden="true">` +
    `<path d="M13.5 5.8 Q18 1.2 22.5 5.8" fill="none" stroke="${c.steam}" stroke-width="2.4" stroke-linecap="round" opacity="0.72"/>` +
    `<rect x="2" y="6.8" width="32" height="23.2" rx="9" fill="${c.body}" stroke="${c.dark}" stroke-width="1.5"/>` +
    `<path d="M3.2 13.5 C3.2 9.4 6.5 7.6 10.5 7.6 H25.5 C29.5 7.6 32.8 9.4 32.8 13.5 C32.8 15.2 28.5 16 18 16 C7.5 16 3.2 15.2 3.2 13.5 Z" fill="${c.lid}"/>` +
    `<ellipse cx="18" cy="11.4" rx="4.6" ry="1.6" fill="${c.vent}" opacity="0.6"/>` +
    `<g transform="translate(18,22.8) scale(1.08)">${WC_POT_EMBLEM[kind] || ''}</g></svg>`;
}
let scheduleModalClose = null; // 画面遷移時に開いている週間スケジュールモーダルを閉じる用

function openScheduleModal(initialWs, onChanged) {
  if (scheduleModalClose) scheduleModalClose();
  const today = tonightYmd();
  const thisWeek = mondayOf(today);
  const thisYear = parseYmd(today).getFullYear();
  let curWeek = initialWs && isYmd(initialWs) ? mondayOf(initialWs) : thisWeek;
  let curSes = 1; // 1=1回目 / 2=2回目(開いたときは1回目)
  let activeDlg = null;
  let changed = false;

  const modal = document.createElement('dialog');
  modal.className = 'wc-modal';
  modal.id = 'scheduleModal';
  modal.setAttribute('aria-label', '週間スケジュール');

  const markChanged = () => { changed = true; };

  function openSheet(id, html, bind, afterOpen) {
    if (activeDlg && activeDlg.isConnected) { if (activeDlg.open) activeDlg.close(); activeDlg.remove(); }
    const dlg = document.createElement('dialog');
    dlg.className = 'sheet wc-sheet';
    dlg.id = id;
    dlg.innerHTML = html;
    activeDlg = dlg;
    const closeDlg = () => {
      if (dlg.open) dlg.close();
      if (dlg.isConnected) dlg.remove();
      if (activeDlg === dlg) activeDlg = null;
    };
    dlg.addEventListener('click', e => { if (e.target === dlg) closeDlg(); });
    dlg.addEventListener('close', closeDlg);
    bind(dlg, closeDlg);
    document.body.append(dlg);
    showDialog(dlg, $('h2', dlg));
    if (afterOpen) afterOpen(dlg);
  }

  function openBulkAimPicker(ws, ses) {
    openSheet('bulkAimSheet', `
      <h2>${ses}回目の日の狙い（この週すべて）</h2>
      <div class="aim-types">${AIM_TYPES.map(t => `<button type="button" class="aim-t t-${t}" data-bulk-aim="${t}">${AIM_TYPE_NAME[t]}</button>`).join('')}</div>
      <button type="button" class="btn ghost block" data-close>閉じる</button>`, (dlg, closeDlg) => {
      dlg.addEventListener('click', e => {
        if (e.target.closest('[data-close]')) { closeDlg(); return; }
        const b = e.target.closest('[data-bulk-aim]'); if (!b) return;
        const val = b.dataset.bulkAim === 'none' ? '' : b.dataset.bulkAim;
        try {
          if (ses === 1) {
            Store.setWeekTarget(ws, val || null);
            for (let i = 0; i < 7; i++) Store.setDayTarget(addDays(ws, i), null);
          } else {
            const next = {};
            if (val) for (let i = 0; i < 7; i++) next[addDays(ws, i)] = val;
            Store.updateWeekPlan(ws, { dayTargets2: next });
          }
          markChanged();
          toast(val ? `${fmtDate(ws)}の週(${ses}回目)を${TARGET_LABEL[val]}狙いにしました` : `${fmtDate(ws)}の週(${ses}回目)を狙わないにしました`);
          closeDlg();
          render();
        } catch (err) { toast('保存できませんでした'); }
      });
    });
  }

  function openDayAimPicker(day, ws, ses) {
    if (ses === 2) {
      const wp = Store.weekPlan(ws);
      const cur = (wp && wp.dayTargets2 && wp.dayTargets2[day]) || 'none';
      openSheet('dayAimSheet', `
        <h2>${fmtDate(day)}の狙い（2回目）</h2>
        <div class="aim-types">${AIM_TYPES.map(t => `<button type="button" class="aim-t t-${t}" data-pick-aim="${t}" aria-pressed="${cur === t}">${AIM_TYPE_NAME[t]}</button>`).join('')}</div>
        <button type="button" class="btn ghost block" data-close>閉じる</button>`, (dlg, closeDlg) => {
        dlg.addEventListener('click', e => {
          if (e.target.closest('[data-close]')) { closeDlg(); return; }
          const b = e.target.closest('[data-pick-aim]'); if (!b) return;
          const val = b.dataset.pickAim === 'none' ? '' : b.dataset.pickAim;
          const prev = (Store.weekPlan(ws) || {}).dayTargets2 || {};
          const next = { ...prev };
          if (val) next[day] = val; else delete next[day];
          try {
            Store.updateWeekPlan(ws, { dayTargets2: next });
            markChanged();
            toast(val ? `${fmtDate(day)}(2回目)を${AIM_TYPE_NAME[val]}にしました` : `${fmtDate(day)}(2回目)を狙わないにしました`);
            closeDlg();
            render();
          } catch (err) { toast('保存できませんでした'); }
        });
      });
      return;
    }
    const d = Store.get();
    const wt = d.weekTargets.find(t => t.weekStart === ws);
    const weekAim = wt && KINDS.includes(wt.target) ? wt.target : '';
    const dt = d.dayTargets.find(t => t.date === day);
    const eff = dt ? (KINDS.includes(dt.target) ? dt.target : 'none') : (weekAim || 'none');
    openSheet('dayAimSheet', `
      <h2>${fmtDate(day)}の狙い（1回目）</h2>
      <div class="aim-types">${AIM_TYPES.map(t => `<button type="button" class="aim-t t-${t}" data-pick-aim="${t}" aria-pressed="${eff === t}">${AIM_TYPE_NAME[t]}</button>`).join('')}</div>
      <button type="button" class="btn ghost block" data-close>閉じる</button>`, (dlg, closeDlg) => {
      dlg.addEventListener('click', e => {
        if (e.target.closest('[data-close]')) { closeDlg(); return; }
        const b = e.target.closest('[data-pick-aim]'); if (!b) return;
        const val = b.dataset.pickAim;
        try {
          // 日の設定が週と同じなら項目は消す。週に狙いがない日の「狙わない」も項目は作らない
          const store = !val || val === weekAim || (val === 'none' && !weekAim) ? null : val;
          Store.setDayTarget(day, store);
          markChanged();
          toast(`${fmtDate(day)}(1回目)を${AIM_TYPE_NAME[val]}にしました`);
          closeDlg();
          render();
        } catch (err) { toast('保存できませんでした'); }
      });
    });
  }

  function openRatioPicker(day, ws) {
    const FULL_SLEEP_MIN = 510; // 8時間30分
    const SLEEP_BUFFER_MIN = 5; // 入眠余裕 +5分(このシートの起床時刻だけに使う)
    const DEFAULT_BED1 = '13:30';
    const DEFAULT_BED2 = '23:30';
    const DEFAULT_SCORE1 = 70;
    const savedEnergy = Store.get().snorlaxEnergy;
    let curDay = day;
    let curWs = ws || mondayOf(day);
    let energy = savedEnergy != null ? savedEnergy : DEFAULT_SNORLAX_ENERGY;
    let mult = 1;
    let score1 = DEFAULT_SCORE1;
    let bed1 = DEFAULT_BED1;
    let bed2 = DEFAULT_BED2;
    let bedFull = DEFAULT_BED2;
    let mode = 'single'; // 'single'(一括) | 'split'(分割)
    let dayDirty = false;
    let energyDirty = false;
    let bed1Set = false; // 本人が入れた(または保存済みの)寝る時刻だけ保存する
    let bed2Set = false;
    let hasRatio = false; // その日に割合が保存されているか

    const loadDay = d => {
      const w = mondayOf(d);
      const wp = Store.weekPlan(w);
      curDay = d;
      curWs = w;
      mult = effectiveMult('drowsyMult', d).val;
      hasRatio = !!(wp && wp.splitPct && wp.splitPct[d] != null);
      mode = hasRatio ? 'split' : 'single';
      score1 = hasRatio ? wp.splitPct[d] : DEFAULT_SCORE1;
      bed1 = (wp && wp.splitBed1 && wp.splitBed1[d]) || DEFAULT_BED1;
      bed2 = (wp && wp.splitBed2 && wp.splitBed2[d]) || DEFAULT_BED2;
      bedFull = bed2;
      bed1Set = !!(wp && wp.splitBed1 && wp.splitBed1[d]);
      bed2Set = !!(wp && wp.splitBed2 && wp.splitBed2[d]);
      dayDirty = false;
      energyDirty = false;
    };
    loadDay(day);

    const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const fmtNum = n => Math.round(n).toLocaleString('ja-JP');
    const nowHm = () => {
      const d = new Date();
      return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    };
    const calcWake = (bedStr, addMin) => {
      const hm = normHm(bedStr);
      if (!hm) return '—';
      const [h, m] = hm.split(':').map(Number);
      const total = (h * 60 + m + addMin) % 1440;
      return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
    };

    const commitDay = forceDaySave => {
      try {
        if (energyDirty || forceDaySave) {
          Store.setSnorlaxEnergy(energy);
        }
        // エナジーだけの変更や、割合のない日を開いただけの保存では、その日の値は書かない
        if (dayDirty) {
          const prevPlan = Store.weekPlan(curWs) || {};
          const nextPct = { ...(prevPlan.splitPct || {}) };
          const nextDp = { ...(prevPlan.drowsyMult || {}) };
          if (mult === autoMult('drowsyMult', curDay)) delete nextDp[curDay]; else nextDp[curDay] = mult;
          const nextB1 = { ...(prevPlan.splitBed1 || {}) };
          const nextB2 = { ...(prevPlan.splitBed2 || {}) };
          if (mode === 'single') {
            delete nextPct[curDay];
            delete nextB1[curDay];
            delete nextB2[curDay];
          } else {
            nextPct[curDay] = score1;
            const nb1 = normHm(bed1);
            if (nb1 && bed1Set) nextB1[curDay] = nb1; else delete nextB1[curDay];
            const nb2 = normHm(bed2);
            if (nb2 && bed2Set) nextB2[curDay] = nb2; else delete nextB2[curDay];
          }
          Store.updateWeekPlan(curWs, { splitPct: nextPct, drowsyMult: nextDp, splitBed1: nextB1, splitBed2: nextB2 });
          hasRatio = mode === 'split';
        }
        markChanged();
        render();
        dayDirty = false;
        energyDirty = false;
        return true;
      } catch (err) {
        toast('保存できませんでした');
        return false;
      }
    };

    const BACKSPACE_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><line x1="18" y1="9" x2="12" y2="15"/><line x1="12" y1="9" x2="18" y2="15"/></svg>';

    openSheet('ratioSheet', `
      <div class="split-wrap" data-sp-wrap>
        <div class="split-head">
          <h2 data-sp-title>${fmtDate(curDay)}</h2>
          <div class="split-mode-seg" role="group" aria-label="睡眠の分け方">
            <button type="button" class="split-mode-btn" data-sp-mode="single" aria-pressed="${mode === 'single'}">一括</button>
            <button type="button" class="split-mode-btn" data-sp-mode="split" aria-pressed="${mode === 'split'}">分割</button>
          </div>
          <button type="button" class="wc-close" data-close aria-label="閉じる">✕</button>
        </div>
        <div class="split-caller">
          <div class="split-caller-grid" data-sp-caller></div>
        </div>
        <div class="split-sec">
          <div class="split-energy-row">
            <span class="split-energy-lbl">カビゴンのエナジー</span>
            <button type="button" id="spEnergyInput" class="split-energy-inp" data-sp-energy-btn aria-label="カビゴンのエナジーをテンキーで入力">${esc(fmtNum(energy))}</button>
            <button type="button" class="split-cam-btn" data-sp-ocr aria-label="ホーム画面のスクショからエナジーを読み取る" title="ホーム画面のスクショからエナジーを読み取る">
              <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M4 8a2 2 0 0 1 2-2h2.2l1.2-1.8A1.5 1.5 0 0 1 10.6 3.5h2.8a1.5 1.5 0 0 1 1.2.7L15.8 6H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>
                <circle cx="12" cy="12.5" r="3.4"/>
              </svg>
            </button>
            <input type="file" accept="image/*" hidden data-sp-ocr-file>
          </div>
          <div class="split-ocr-box" data-sp-ocr-box hidden aria-live="polite"></div>
          <div class="split-slider-row">
            <span class="split-slider-end">10万</span>
            <input type="range" id="spEnergySlider" class="split-slider" min="${ENERGY_MIN}" max="${ENERGY_MAX}" step="50000" value="${clampNum(energy, ENERGY_MIN, ENERGY_MAX)}" aria-label="カビゴンのエナジー調整スライダー">
            <span class="split-slider-end">1,200万</span>
          </div>
        </div>
        <div class="split-mult-row">
          <span class="split-mult-lbl">倍率</span>
          <div class="split-dp-grid" role="group" aria-label="ねむけパワー倍率">
            ${DP_MULTS.map(m => `<button type="button" class="wc-pick-btn dp-${String(m).replace('.', '_')}" data-sp-mult="${m}" aria-pressed="${mult === m}">${m}倍</button>`).join('')}
          </div>
        </div>
        <div class="split-pane" data-sp-split-pane>
          <div class="split-sec">
            <div class="split-sec-head">
              <span class="split-sec-lbl">スコアの分け方</span>
              <span class="split-sec-sub">数字タップ入力 / ドラッグ</span>
            </div>
            <div class="split-ctrl">
              <button type="button" class="split-score-btn s1" data-sp-s1-btn aria-label="1回目のスコアを数字で入力">
                <small>1回目</small><strong data-sp-s1></strong>
              </button>
              <div class="split-bar" data-sp-bar role="slider" tabindex="0" aria-label="1回目のスコア配分" aria-valuemin="1" aria-valuemax="99" aria-valuenow="${score1}">
                <div class="split-track">
                  <div class="split-seg1" data-sp-seg1></div>
                  <div class="split-seg2"></div>
                </div>
                <div class="split-thumb" data-sp-thumb></div>
              </div>
              <button type="button" class="split-score-btn s2" data-sp-s2-btn aria-label="2回目のスコアを数字で入力">
                <small>2回目</small><strong data-sp-s2></strong>
              </button>
            </div>
          </div>
          <div class="split-ses-grid">
            <article class="split-ses-card is-1" aria-label="1回目の睡眠">
              <div class="split-ses-head">
                <span class="split-ses-badge">1回目</span>
                <span class="split-ses-mult" data-sp-c1m></span>
              </div>
              <div class="split-ses-summary">
                <span class="split-score-ring" data-sp-c1ring style="--p:${score1}"><span data-sp-c1sc>${score1}</span></span>
                <span data-sp-c1dur></span><span class="split-dur-buf">+5分</span>
              </div>
              <div class="split-ses-metric">
                <div class="split-ses-metric-top">
                  <span class="split-ses-metric-lbl">ねむけパワー</span>
                  <span class="split-ses-enc-pill" data-sp-c1n>—匹</span>
                </div>
                <span class="split-ses-dp" data-sp-c1dp></span>
              </div>
              <div class="split-ses-times">
                <div class="split-ses-time-row has-now"><label for="spBed1">就寝</label><input type="time" id="spBed1" data-sp-bed1 value="${esc(bed1)}"><button type="button" class="split-now-btn" data-sp-now="bed1" title="現在時刻を入れる" aria-label="1回目の就寝を現在時刻にする">今</button></div>
                <div class="split-ses-time-row"><span>起床</span><div class="split-ses-wake"><span data-sp-wake1></span><small>自動</small></div></div>
              </div>
            </article>
            <article class="split-ses-card is-2" aria-label="2回目の睡眠">
              <div class="split-ses-head">
                <span class="split-ses-badge">2回目</span>
                <span class="split-ses-mult" data-sp-c2m></span>
              </div>
              <div class="split-ses-summary">
                <span class="split-score-ring" data-sp-c2ring style="--p:${100 - score1}"><span data-sp-c2sc>${100 - score1}</span></span>
                <span data-sp-c2dur></span><span class="split-dur-buf">+5分</span>
              </div>
              <div class="split-ses-metric">
                <div class="split-ses-metric-top">
                  <span class="split-ses-metric-lbl">ねむけパワー</span>
                  <span class="split-ses-enc-pill" data-sp-c2n>—匹</span>
                </div>
                <span class="split-ses-dp" data-sp-c2dp></span>
              </div>
              <div class="split-ses-times">
                <div class="split-ses-time-row has-now"><label for="spBed2">就寝</label><input type="time" id="spBed2" data-sp-bed2 value="${esc(bed2)}"><button type="button" class="split-now-btn" data-sp-now="bed2" title="現在時刻を入れる" aria-label="2回目の就寝を現在時刻にする">今</button></div>
                <div class="split-ses-time-row"><span>起床</span><div class="split-ses-wake"><span data-sp-wake2></span><small>自動</small></div></div>
              </div>
            </article>
          </div>
        </div>
        <div data-sp-single-pane hidden>
          <article class="split-ses-card is-1" aria-label="一括（100点）の睡眠">
            <div class="split-ses-head">
              <span class="split-ses-badge">一括</span>
              <span class="split-ses-mult" data-sp-cfm></span>
            </div>
            <div class="split-ses-summary">
              <span class="split-score-ring is-100" style="--p:100"><span>100</span></span>
              <span data-sp-cfdur></span><span class="split-dur-buf">+5分</span>
            </div>
            <div class="split-ses-metric">
              <div class="split-ses-metric-top">
                <span class="split-ses-metric-lbl">ねむけパワー</span>
                <span class="split-ses-enc-pill" data-sp-cfn>—匹</span>
              </div>
              <span class="split-ses-dp" data-sp-cfdp></span>
            </div>
            <div class="split-ses-times">
              <div class="split-ses-time-row has-now"><label for="spBedFull">就寝</label><input type="time" id="spBedFull" data-sp-bedfull value="${esc(bedFull)}"><button type="button" class="split-now-btn" data-sp-now="bedFull" title="現在時刻を入れる" aria-label="一括の就寝を現在時刻にする">今</button></div>
              <div class="split-ses-time-row"><span>起床</span><div class="split-ses-wake"><span data-sp-wakefull></span><small>自動</small></div></div>
            </div>
          </article>
          <p class="small muted split-enc-note" data-sp-single-note></p>
        </div>
        <p class="small muted split-enc-note" data-sp-enc-note hidden></p>
        <div class="sheet-foot">
          <button type="button" class="btn" data-sp-save>保存</button>
        </div>
        <div class="split-np-backdrop" data-sp-np role="dialog" aria-modal="true" aria-label="スコア入力">
          <div class="split-np-panel">
            <div class="split-np-top">
              <div class="split-np-slots">
                <button type="button" class="split-np-slot is-active" data-sp-np-side="1"><small>1回目</small><strong data-sp-np-v1>70</strong></button>
                <span class="split-np-sep">:</span>
                <button type="button" class="split-np-slot" data-sp-np-side="2"><small>2回目</small><strong data-sp-np-v2>30</strong></button>
              </div>
              <button type="button" class="wc-close" data-sp-np-close aria-label="閉じる">✕</button>
            </div>
            <div class="split-np-err" data-sp-np-err aria-live="polite"></div>
            <div class="split-np-keys">
              <button type="button" class="split-np-key" data-sp-np-k="7">7</button>
              <button type="button" class="split-np-key" data-sp-np-k="8">8</button>
              <button type="button" class="split-np-key" data-sp-np-k="9">9</button>
              <button type="button" class="split-np-key" data-sp-np-k="4">4</button>
              <button type="button" class="split-np-key" data-sp-np-k="5">5</button>
              <button type="button" class="split-np-key" data-sp-np-k="6">6</button>
              <button type="button" class="split-np-key" data-sp-np-k="1">1</button>
              <button type="button" class="split-np-key" data-sp-np-k="2">2</button>
              <button type="button" class="split-np-key" data-sp-np-k="3">3</button>
              <button type="button" class="split-np-key fn" data-sp-np-k="back" aria-label="1文字消す">${BACKSPACE_SVG}</button>
              <button type="button" class="split-np-key" data-sp-np-k="0">0</button>
              <button type="button" class="split-np-key ok" data-sp-np-k="ok">決定</button>
            </div>
          </div>
        </div>
        <div class="split-np-backdrop" data-sp-enp role="dialog" aria-modal="true" aria-label="カビゴンのエナジー入力">
          <div class="split-np-panel">
            <div class="split-np-top">
              <div class="split-enp-disp"><small>エナジー</small><strong data-sp-enp-val>${esc(fmtNum(energy))}</strong></div>
              <button type="button" class="wc-close" data-sp-enp-close aria-label="閉じる">✕</button>
            </div>
            <div class="split-np-err" data-sp-enp-err aria-live="polite"></div>
            <div class="split-enp-keys">
              <button type="button" class="split-np-key" data-sp-enp-k="7">7</button>
              <button type="button" class="split-np-key" data-sp-enp-k="8">8</button>
              <button type="button" class="split-np-key" data-sp-enp-k="9">9</button>
              <button type="button" class="split-np-key fn" data-sp-enp-k="back" aria-label="1文字消す">${BACKSPACE_SVG}</button>
              <button type="button" class="split-np-key" data-sp-enp-k="4">4</button>
              <button type="button" class="split-np-key" data-sp-enp-k="5">5</button>
              <button type="button" class="split-np-key" data-sp-enp-k="6">6</button>
              <button type="button" class="split-np-key fn" data-sp-enp-k="clear">C</button>
              <button type="button" class="split-np-key" data-sp-enp-k="1">1</button>
              <button type="button" class="split-np-key" data-sp-enp-k="2">2</button>
              <button type="button" class="split-np-key" data-sp-enp-k="3">3</button>
              <button type="button" class="split-np-key unit" data-sp-enp-k="man">万</button>
              <button type="button" class="split-np-key" data-sp-enp-k="0">0</button>
              <button type="button" class="split-np-key unit" data-sp-enp-k="000">000</button>
              <button type="button" class="split-np-key ok span2" data-sp-enp-k="ok">決定</button>
            </div>
          </div>
        </div>
      </div>`, (dlg, closeDlg) => {
      dlg.classList.add('split-sheet');
      const wrap = $('[data-sp-wrap]', dlg);
      const callerGrid = $('[data-sp-caller]', dlg);
      const titleEl = $('[data-sp-title]', dlg);
      const splitPane = $('[data-sp-split-pane]', dlg);
      const singlePane = $('[data-sp-single-pane]', dlg);
      const energyBtn = $('[data-sp-energy-btn]', dlg);
      const energySlider = $('#spEnergySlider', dlg);
      const s1Btn = $('[data-sp-s1-btn]', dlg);
      const s2Btn = $('[data-sp-s2-btn]', dlg);
      const s1El = $('[data-sp-s1]', dlg);
      const s2El = $('[data-sp-s2]', dlg);
      const splitBar = $('[data-sp-bar]', dlg);
      const splitSeg1 = $('[data-sp-seg1]', dlg);
      const splitThumb = $('[data-sp-thumb]', dlg);
      const bed1El = $('[data-sp-bed1]', dlg);
      const bed2El = $('[data-sp-bed2]', dlg);
      const bedFullEl = $('[data-sp-bedfull]', dlg);
      const ocrFile = $('[data-sp-ocr-file]', dlg);
      const ocrBox = $('[data-sp-ocr-box]', dlg);
      const camBtn = $('[data-sp-ocr]', dlg);
      const npBackdrop = $('[data-sp-np]', dlg);
      const npSlot1 = $('[data-sp-np-side="1"]', dlg);
      const npSlot2 = $('[data-sp-np-side="2"]', dlg);
      const npV1 = $('[data-sp-np-v1]', dlg);
      const npV2 = $('[data-sp-np-v2]', dlg);
      const npErr = $('[data-sp-np-err]', dlg);
      const enpBackdrop = $('[data-sp-enp]', dlg);
      const enpVal = $('[data-sp-enp-val]', dlg);
      const enpErr = $('[data-sp-enp-err]', dlg);

      // エナジーを入れる(テンキー・OCR共通)
      const applyEnergy = n => {
        energy = clampNum(n, ENERGY_MIN, ENERGY_MAX);
        energyDirty = true;
        renderSheet();
      };
      // ホーム画面のスクショから総エナジーを読む。自信があって範囲内ならそのまま入れ、そうでなければ入れる前に確かめる
      ocrFile.addEventListener('change', async () => {
        const f = ocrFile.files && ocrFile.files[0];
        if (!f) return;
        camBtn.disabled = true;
        ocrBox.hidden = false;
        ocrBox.innerHTML = '<p class="small">読み取り中です…(はじめては読み取りの部品を読み込むので、少し時間がかかります)</p>';
        try {
          const r = await Ocr.readEnergyFile(f);
          if (!dlg.isConnected) return;
          const n = r.total;
          const inRange = n != null && n >= ENERGY_MIN && n <= ENERGY_MAX;
          if (inRange && r.sure) {
            applyEnergy(n);
            ocrBox.innerHTML = `<p class="small">読み取って入れました: <b>${esc(fmtNum(n))}</b>(違うときは欄で直せます)</p>`;
          } else if (n == null) {
            ocrBox.innerHTML = '<p class="small err">エナジーを読み取れませんでした。ホーム画面(カビゴンの総エナジーが上に写っているもの)を選んでください。</p>';
          } else {
            const why = !inRange ? `${esc(fmtNum(n))} は ${esc(fmtNum(ENERGY_MIN))}〜${esc(fmtNum(ENERGY_MAX))} の範囲の外です。` : '読み取りに自信がありません。';
            ocrBox.innerHTML = `<p class="small">${why}写真と見比べて確かめてください。</p>
              ${r.crop ? `<img class="split-ocr-crop" alt="読み取った場所" src="${esc(r.crop)}">` : ''}
              <p class="small">読み取り結果: <b>${esc(fmtNum(n))}</b></p>
              <div class="split-ocr-act">
                <button type="button" class="btn ghost" data-sp-ocr-no>入れない</button>
                ${inRange ? `<button type="button" class="btn" data-sp-ocr-ok="${n}">この値を入れる</button>` : ''}
              </div>`;
          }
        } catch (err) {
          if (dlg.isConnected) ocrBox.innerHTML = '<p class="small err">読み取れませんでした。通信できない状態でも使えますが、はじめての読み込みにはネットが要ります。</p>';
        } finally { camBtn.disabled = false; }
      });

      const renderCaller = () => {
        const wp = Store.weekPlan(curWs);
        const wDays = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(curWs, i));
        const dayBtns = wDays.map(d => {
          const dt = parseYmd(d), dow = dt.getDay();
          const cls = dow === 6 ? 'sat' : dow === 0 ? 'sun' : '';
          return `<button type="button" class="split-day ${cls} ${d === curDay ? 'is-cursor' : ''}" data-sp-day="${d}" aria-pressed="${d === curDay}">${WD[dow]}<b>${dt.getDate()}</b></button>`;
        }).join('');
        const ratioBtns = wDays.map(d => {
          const p1 = wp && wp.splitPct && wp.splitPct[d] != null ? wp.splitPct[d] : null;
          return `<button type="button" class="split-ratio ${p1 != null ? 'has-val' : ''} ${d === curDay ? 'is-selected' : ''}" data-sp-day="${d}" aria-pressed="${d === curDay}">${p1 != null ? `${p1}%` : '—'}</button>`;
        }).join('');
        callerGrid.innerHTML = `<span></span>${dayBtns}<div class="wc-rowlbl">割合</div>${ratioBtns}`;
      };

      const renderSheet = () => {
        const score2 = 100 - score1;
        const dur1 = Math.round(score1 * FULL_SLEEP_MIN / 100);
        const dur2 = Math.round(score2 * FULL_SLEEP_MIN / 100);
        const dp1 = Math.round(energy * score1 * mult);
        const dp2 = Math.round(energy * score2 * mult);
        const dpFull = Math.round(energy * 100 * mult);

        titleEl.textContent = fmtDate(curDay);
        $$('[data-sp-mode]', dlg).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.spMode === mode)));
        splitPane.hidden = mode !== 'split';
        singlePane.hidden = mode !== 'single';

        energyBtn.textContent = fmtNum(energy);
        energySlider.value = String(clampNum(energy, ENERGY_MIN, ENERGY_MAX));
        const pct = clampNum(((energy - ENERGY_MIN) / (ENERGY_MAX - ENERGY_MIN)) * 100, 0, 100);
        energySlider.style.setProperty('--range-bg', `linear-gradient(90deg, var(--accent) 0%, var(--accent) ${pct}%, var(--surface-2) ${pct}%, var(--surface-2) 100%)`);

        $$('[data-sp-mult]', dlg).forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.spMult) === mult)));
        s1El.textContent = String(score1);
        s2El.textContent = String(score2);
        splitSeg1.style.width = `${score1}%`;
        splitThumb.style.left = `${score1}%`;
        splitBar.setAttribute('aria-valuenow', String(score1));

        // 出現ポケモンの数:行先(週間スケジュール)のフィールドと、そのカードのねむけパワーから決まる
        const fieldId = (Store.weekPlan(curWs) || {}).field || '';
        const n1 = encounterCount(fieldId, energy * score1 * mult);
        const n2 = encounterCount(fieldId, energy * score2 * mult);
        const nFull = encounterCount(fieldId, energy * 100 * mult);

        $('[data-sp-c1m]', dlg).textContent = `×${mult}`;
        $('[data-sp-c2m]', dlg).textContent = `×${mult}`;
        $('[data-sp-c1ring]', dlg).style.setProperty('--p', String(score1));
        $('[data-sp-c2ring]', dlg).style.setProperty('--p', String(score2));
        $('[data-sp-c1sc]', dlg).textContent = String(score1);
        $('[data-sp-c2sc]', dlg).textContent = String(score2);
        $('[data-sp-c1dur]', dlg).textContent = fmtMinJa(dur1);
        $('[data-sp-c2dur]', dlg).textContent = fmtMinJa(dur2);
        $('[data-sp-c1dp]', dlg).textContent = fmtNum(dp1);
        $('[data-sp-c2dp]', dlg).textContent = fmtNum(dp2);
        $('[data-sp-c1n]', dlg).textContent = n1 == null ? '—匹' : `${n1}匹`;
        $('[data-sp-c2n]', dlg).textContent = n2 == null ? '—匹' : `${n2}匹`;
        $('[data-sp-wake1]', dlg).textContent = calcWake(bed1, dur1 + SLEEP_BUFFER_MIN);
        $('[data-sp-wake2]', dlg).textContent = calcWake(bed2, dur2 + SLEEP_BUFFER_MIN);

        $('[data-sp-cfm]', dlg).textContent = `×${mult}`;
        $('[data-sp-cfdur]', dlg).textContent = fmtMinJa(FULL_SLEEP_MIN);
        $('[data-sp-cfdp]', dlg).textContent = fmtNum(dpFull);
        $('[data-sp-cfn]', dlg).textContent = nFull == null ? '—匹' : `${nFull}匹`;
        // 一括のまま保存・日の移動をすると分割が外れるので、先に知らせる
        $('[data-sp-single-note]', dlg).textContent = (hasRatio ? '保存するか日を移ると、この日の分割は外れます。' : '') + '一括の就寝時刻は計算用で、保存されません。';
        const encNote = $('[data-sp-enc-note]', dlg); // 匹数が出ないときだけ理由を書く
        encNote.hidden = nFull != null;
        encNote.textContent = fieldId ? '出現ポケモンの数は、この行先では出せません。' : '出現ポケモンの数は、週間スケジュールの「行先」を決めると出ます。';
        $('[data-sp-wakefull]', dlg).textContent = calcWake(bedFull, FULL_SLEEP_MIN + SLEEP_BUFFER_MIN);

        renderCaller();
      };

      // スコア用テンキー
      let npSide = 1, npBuf = '', npFresh = true;
      const renderNp = () => {
        const open = npBackdrop.classList.contains('open');
        npSlot1.classList.toggle('is-active', npSide === 1);
        npSlot2.classList.toggle('is-active', npSide === 2);
        s1Btn.classList.toggle('is-editing', open && npSide === 1);
        s2Btn.classList.toggle('is-editing', open && npSide === 2);
        if (!npBuf) { npV1.textContent = '—'; npV2.textContent = '—'; return; }
        const n = Number(npBuf);
        const other = (n >= 1 && n <= 99) ? String(100 - n) : '—';
        if (npSide === 1) { npV1.textContent = npBuf; npV2.textContent = other; }
        else { npV2.textContent = npBuf; npV1.textContent = other; }
      };
      const openNp = side => {
        npSide = side;
        npBuf = String(side === 1 ? score1 : 100 - score1);
        npFresh = true;
        npErr.textContent = '';
        npBackdrop.classList.add('open');
        npBackdrop.firstElementChild.scrollIntoView({ block: 'nearest' }); // シートが画面より長いときも決定まで見せる
        renderNp();
      };
      const closeNp = () => {
        npBackdrop.classList.remove('open');
        s1Btn.classList.remove('is-editing');
        s2Btn.classList.remove('is-editing');
      };

      // エナジー用テンキー
      let enpBuf = '', enpFresh = true;
      const renderEnp = () => {
        energyBtn.classList.toggle('is-editing', enpBackdrop.classList.contains('open'));
        enpVal.textContent = enpBuf ? fmtNum(Number(enpBuf)) : '0';
      };
      const openEnp = () => {
        enpBuf = String(energy);
        enpFresh = true;
        enpErr.textContent = '';
        enpBackdrop.classList.add('open');
        enpBackdrop.firstElementChild.scrollIntoView({ block: 'nearest' });
        renderEnp();
      };
      const closeEnp = () => {
        enpBackdrop.classList.remove('open');
        energyBtn.classList.remove('is-editing');
      };

      const switchDay = (nextDay, dir = 0) => {
        if (nextDay === curDay) return;
        if (dayDirty || energyDirty) {
          if (!commitDay(false)) return;
        }
        loadDay(nextDay);
        if (curWs !== curWeek) { curWeek = curWs; render(); }
        bed1El.value = bed1;
        bed2El.value = bed2;
        bedFullEl.value = bedFull;
        renderSheet();
        if (dir !== 0) {
          wrap.classList.remove('slide-next', 'slide-prev');
          void wrap.offsetWidth;
          wrap.classList.add(dir > 0 ? 'slide-next' : 'slide-prev');
        }
      };

      // 横スワイプ（左＝次の日、右＝前の日。週の端は前後の週へまたぐ）
      let swipeStart = null;
      let suppressClick = false;
      wrap.addEventListener('pointerdown', e => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (npBackdrop.classList.contains('open') || enpBackdrop.classList.contains('open')) { swipeStart = null; return; }
        if (e.target.closest('[data-sp-bar], #spEnergySlider, input, textarea, select')) {
          swipeStart = null;
          return;
        }
        swipeStart = { id: e.pointerId, x: e.clientX, y: e.clientY };
      });
      // 指をシートの外で離しても拾えるよう、離す側は document で受ける
      const onUp = e => {
        if (!swipeStart || swipeStart.id !== e.pointerId) return;
        const dx = e.clientX - swipeStart.x;
        const dy = e.clientY - swipeStart.y;
        swipeStart = null;
        if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.3) {
          suppressClick = true;
          setTimeout(() => { suppressClick = false; }, 0);
          switchDay(addDays(curDay, dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
        }
      };
      document.addEventListener('pointerup', onUp);
      const onCancel = () => { swipeStart = null; };
      document.addEventListener('pointercancel', onCancel);
      dlg.addEventListener('close', () => {
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onCancel);
      });
      // フリックの直後のクリックは捨てる(背景タップで閉じるのも、フリックでないときだけ)
      dlg.addEventListener('click', e => {
        if (suppressClick) {
          e.preventDefault();
          e.stopImmediatePropagation();
          suppressClick = false;
        }
      }, true);

      // エナジー・スライダー連動
      energySlider.addEventListener('input', () => {
        energy = Number(energySlider.value);
        energyDirty = true;
        renderSheet();
      });

      // スコア配分ドラッグバー
      const setScoreFromClientX = clientX => {
        const rect = splitBar.getBoundingClientRect();
        if (rect.width <= 0) return;
        score1 = clampNum(Math.round(((clientX - rect.left) / rect.width) * 100), 1, 99);
        dayDirty = true;
        renderSheet();
      };
      let dragging = false;
      splitBar.addEventListener('pointerdown', e => {
        dragging = true;
        splitBar.setPointerCapture(e.pointerId);
        setScoreFromClientX(e.clientX);
      });
      splitBar.addEventListener('pointermove', e => { if (dragging) setScoreFromClientX(e.clientX); });
      const endDrag = e => {
        if (!dragging) return;
        dragging = false;
        try { splitBar.releasePointerCapture(e.pointerId); } catch (_) { /* 解放済み */ }
      };
      splitBar.addEventListener('pointerup', endDrag);
      splitBar.addEventListener('pointercancel', endDrag);
      splitBar.addEventListener('keydown', e => {
        const step = e.shiftKey ? 5 : 1;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          score1 = clampNum(score1 - step, 1, 99);
          dayDirty = true;
          renderSheet();
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          score1 = clampNum(score1 + step, 1, 99);
          dayDirty = true;
          renderSheet();
        }
      });

      bed1El.addEventListener('input', () => { bed1 = bed1El.value; bed1Set = true; dayDirty = true; renderSheet(); });
      bed2El.addEventListener('input', () => { bed2 = bed2El.value; bed2Set = true; dayDirty = true; renderSheet(); });
      bedFullEl.addEventListener('input', () => { bedFull = bedFullEl.value; renderSheet(); });

      dlg.addEventListener('click', e => {
        if (e.target === npBackdrop || e.target.closest('[data-sp-np-close]')) { closeNp(); return; }
        if (e.target === enpBackdrop || e.target.closest('[data-sp-enp-close]')) { closeEnp(); return; }
        const npSideBtn = e.target.closest('[data-sp-np-side]');
        if (npSideBtn) {
          const ns = Number(npSideBtn.dataset.spNpSide);
          if (ns !== npSide) {
            const curN = Number(npBuf);
            const synced = (curN >= 1 && curN <= 99) ? 100 - curN : (ns === 1 ? score1 : 100 - score1);
            npSide = ns; npBuf = String(synced); npFresh = true; npErr.textContent = '';
            renderNp();
          }
          return;
        }
        const npKey = e.target.closest('[data-sp-np-k]');
        if (npKey) {
          const k = npKey.dataset.spNpK;
          npErr.textContent = '';
          if (k === 'ok') {
            const n = Number(npBuf);
            if (!npBuf || !Number.isInteger(n) || n < 1 || n > 99) { npErr.textContent = '1〜99 の数字を入れてください'; return; }
            score1 = npSide === 1 ? n : 100 - n;
            dayDirty = true;
            renderSheet();
            closeNp();
            return;
          }
          if (k === 'back') { npBuf = npFresh ? '' : npBuf.slice(0, -1); npFresh = false; renderNp(); return; }
          if (npFresh) { npBuf = k === '0' ? '' : k; npFresh = false; }
          else if (npBuf.length < 2) {
            if (npBuf === '' && k === '0') { npErr.textContent = '1〜99 の数字を入れてください'; return; }
            npBuf += k;
          } else { npErr.textContent = '1〜99 の数字を入れてください'; return; }
          renderNp();
          return;
        }
        const enpKey = e.target.closest('[data-sp-enp-k]');
        if (enpKey) {
          const k = enpKey.dataset.spEnpK;
          enpErr.textContent = '';
          if (k === 'ok') {
            const n = Number(enpBuf);
            if (!enpBuf || !Number.isFinite(n) || n < ENERGY_MIN || n > ENERGY_MAX) { enpErr.textContent = '10万〜1,200万 の範囲で入れてください'; return; }
            applyEnergy(Math.round(n));
            closeEnp();
            return;
          }
          if (k === 'clear') { enpBuf = ''; enpFresh = false; renderEnp(); return; }
          if (k === 'back') { enpBuf = enpFresh ? '' : enpBuf.slice(0, -1); enpFresh = false; renderEnp(); return; }
          if (k === 'man') {
            const cur = Number(enpBuf);
            if (!enpBuf || cur <= 0) return;
            const next = cur * 10000;
            if (next > ENERGY_MAX) { enpErr.textContent = '最大 1,200万 までです'; return; }
            enpBuf = String(next); enpFresh = false; renderEnp(); return;
          }
          if (k === '000') {
            if (enpFresh || !enpBuf) return;
            const next = Number(enpBuf + '000');
            if (next > ENERGY_MAX) { enpErr.textContent = '最大 1,200万 までです'; return; }
            enpBuf = String(next); enpFresh = false; renderEnp(); return;
          }
          if (enpFresh) { enpBuf = k === '0' ? '' : k; enpFresh = false; }
          else {
            const nextStr = (enpBuf === '' && k === '0') ? '' : enpBuf + k;
            if (nextStr && Number(nextStr) > ENERGY_MAX) { enpErr.textContent = '最大 1,200万 までです'; return; }
            enpBuf = nextStr;
          }
          renderEnp();
          return;
        }
        if (e.target.closest('[data-sp-energy-btn]')) { openEnp(); return; }
        if (e.target.closest('[data-sp-s1-btn]')) { openNp(1); return; }
        if (e.target.closest('[data-sp-s2-btn]')) { openNp(2); return; }
        if (e.target.closest('[data-close]')) { closeDlg(); return; }
        if (e.target.closest('[data-sp-ocr]')) { ocrFile.value = ''; ocrFile.click(); return; }
        const ocrOk = e.target.closest('[data-sp-ocr-ok]');
        if (ocrOk) {
          applyEnergy(Number(ocrOk.dataset.spOcrOk));
          ocrBox.hidden = true;
          return;
        }
        if (e.target.closest('[data-sp-ocr-no]')) { ocrBox.hidden = true; return; }
        const modeBtn = e.target.closest('[data-sp-mode]');
        if (modeBtn) {
          const nm = modeBtn.dataset.spMode;
          if (nm !== mode) {
            mode = nm;
            dayDirty = true;
            renderSheet();
          }
          return;
        }
        const nowBtn = e.target.closest('[data-sp-now]');
        if (nowBtn) {
          const hm = nowHm();
          const t = nowBtn.dataset.spNow;
          if (t === 'bed1') { bed1 = hm; bed1El.value = hm; bed1Set = true; dayDirty = true; }
          else if (t === 'bed2') { bed2 = hm; bed2El.value = hm; bed2Set = true; dayDirty = true; }
          else if (t === 'bedFull') { bedFull = hm; bedFullEl.value = hm; }
          renderSheet();
          return;
        }
        const dayBtn = e.target.closest('[data-sp-day]');
        if (dayBtn) {
          const nd = dayBtn.dataset.spDay;
          switchDay(nd, nd > curDay ? 1 : nd < curDay ? -1 : 0);
          return;
        }
        const mBtn = e.target.closest('[data-sp-mult]');
        if (mBtn) {
          mult = Number(mBtn.dataset.spMult);
          dayDirty = true;
          renderSheet();
          return;
        }
        if (e.target.closest('[data-sp-save]')) {
          const wasDirty = dayDirty && (mode === 'split' || hasRatio); // 分割していない日の倍率だけの変更は「保存しました」
          if (commitDay(true)) {
            toast(wasDirty
              ? (mode === 'single' ? `${fmtDate(curDay)}を一括（100点）にしました` : `${fmtDate(curDay)}の割合を ${score1}%（${score1}:${100 - score1}）にしました`)
              : '保存しました');
            closeDlg();
          }
        }
      });

      renderSheet();
    });
  }

  function openMultPicker(kind, day, ws) {
    const isExp = kind === 'sleepExp';
    const isDp = kind === 'drowsyMult';
    const list = isDp ? DP_MULTS : isExp ? EXP_MULTS : SHARD_MULTS;
    const pfx = isDp ? 'dp-' : isExp ? 'e-' : 's-';
    const label = isDp ? 'ねむけパワー倍率' : isExp ? '睡眠EXP倍率' : 'ゆめのかけら倍率';
    const sheetId = isDp ? 'dpSheet' : isExp ? 'expSheet' : 'shardSheet';
    const eff = effectiveMult(kind, day);
    const cur = eff.val;
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(ws, i));
    openSheet(sheetId, `
      <h2>${fmtDate(day)}の${label}</h2>
      <p class="small muted">イベント自動:×${eff.auto}${eff.manual ? '(手動変更中)' : ''}</p>
      <div class="wc-pick-grid">${list.map(m => `<button type="button" class="wc-pick-btn ${pfx}${String(m).replace('.', '_')}" data-pick-mult="${m}" aria-pressed="${cur === m}">×${m}</button>`).join('')}</div>
      <div class="wc-pick-sec">
        <span class="small muted">この週の7日すべてに適用</span>
        <div class="wc-pick-grid">${list.map(m => `<button type="button" class="wc-pick-btn small ${pfx}${String(m).replace('.', '_')}" data-pick-mult-all="${m}">全×${m}</button>`).join('')}</div>
      </div>
      <div class="sheet-foot">
        ${eff.manual ? '<button type="button" class="btn ghost" data-pick-auto>自動に戻す</button>' : ''}
        <button type="button" class="btn ghost" data-close>閉じる</button>
      </div>`, (dlg, closeDlg) => {
      dlg.addEventListener('click', e => {
        if (e.target.closest('[data-close]')) { closeDlg(); return; }
        const resetAuto = e.target.closest('[data-pick-auto]');
        const one = e.target.closest('[data-pick-mult]');
        const all = e.target.closest('[data-pick-mult-all]');
        if (!resetAuto && !one && !all) return;
        const prev = (Store.weekPlan(ws) || {})[kind] || {};
        const next = { ...prev };
        let msg;
        if (resetAuto) {
          delete next[day];
          msg = `${fmtDate(day)}の${label}を自動(×${eff.auto})に戻しました`;
        } else {
          const val = Number((one || all).dataset[one ? 'pickMult' : 'pickMultAll']);
          if (all) {
            for (const x of days) { if (val === autoMult(kind, x)) delete next[x]; else next[x] = val; }
            msg = `この週すべての${label}を×${val}にしました`;
          } else {
            if (val === autoMult(kind, day)) delete next[day]; else next[day] = val;
            msg = `${fmtDate(day)}の${label}を×${val}にしました`;
          }
        }
        try {
          Store.updateWeekPlan(ws, { [kind]: next });
          markChanged();
          toast(msg);
          closeDlg();
          render();
        } catch (err) { toast('保存できませんでした'); }
      });
    });
  }

  function openNoteSheet(day, ws) {
    const wp = Store.weekPlan(ws);
    const cur = (wp && wp.notes && wp.notes[day]) || '';
    const saveNote = val => {
      const clean = String(val || '').trim().slice(0, WEEK_NOTE_MAX);
      const prev = (Store.weekPlan(ws) || {}).notes || {};
      const next = { ...prev };
      if (clean) next[day] = clean; else delete next[day];
      try {
        Store.updateWeekPlan(ws, { notes: next });
        markChanged();
        toast(clean ? `${fmtDate(day)}のメモを保存しました` : `${fmtDate(day)}のメモを消しました`);
        return true;
      } catch (err) { toast('保存できませんでした'); return false; }
    };
    openSheet('noteSheet', `
      <h2>${fmtDate(day)}のメモ</h2>
      <form class="stack" data-note-form>
        <textarea name="note" rows="3" maxlength="${WEEK_NOTE_MAX}" placeholder="おこう・予定・メモなど">${esc(cur)}</textarea>
        <div class="sheet-foot">
          <button type="button" class="btn ghost" data-close>閉じる</button>
          ${cur ? '<button type="button" class="btn ghost" data-note-clear>消す</button>' : ''}
          <button type="submit" class="btn">保存する</button>
        </div>
      </form>`, (dlg, closeDlg) => {
      dlg.addEventListener('click', e => {
        if (e.target.closest('[data-close]')) { closeDlg(); return; }
        if (e.target.closest('[data-note-clear]')) { if (saveNote('')) { closeDlg(); render(); } }
      });
      $('[data-note-form]', dlg).addEventListener('submit', e => {
        e.preventDefault();
        if (saveNote(e.target.note.value)) { closeDlg(); render(); }
      });
    });
  }

  function openIncensePicker(day, slot, ws, ses) {
    const key = ses === 2 ? 'incenses2' : 'incenses';
    const wp = Store.weekPlan(ws);
    const curArr = (wp && wp[key] && wp[key][day]) ? wp[key][day].slice() : ['', '', ''];
    const cur = curArr[slot] || '';
    let recents = recentCustomIncenses();
    // 今選んでいるポケモン名が履歴にあれば先頭に寄せて、2行上限から溢れないようにする
    if (cur && !incenseKind(cur) && recents.includes(cur)) {
      recents = [cur, ...recents.filter(n => n !== cur)];
    }
    const saveInc = val => {
      const clean = String(val || '').trim().slice(0, INCENSE_MAX);
      const prev = (Store.weekPlan(ws) || {})[key] || {};
      const next = { ...prev };
      const arr = Array.isArray(next[day]) ? next[day].slice() : ['', '', ''];
      while (arr.length < INCENSE_SLOTS) arr.push('');
      arr[slot] = clean;
      if (arr.some(Boolean)) next[day] = arr; else delete next[day];
      try {
        Store.updateWeekPlan(ws, { [key]: next });
        markChanged();
        toast(clean ? `${fmtDate(day)}${ses === 2 ? '(2回目)' : ''}のお香${slot + 1}を「${clean}」にしました` : `${fmtDate(day)}${ses === 2 ? '(2回目)' : ''}のお香${slot + 1}を外しました`);
        return true;
      } catch (err) { toast('保存できませんでした'); return false; }
    };
    openSheet('incenseSheet', `
      <div class="wc-sheet-head">
        <h2>${fmtDate(day)} ${ses === 2 ? '2回目 ' : ''}お香${slot + 1}</h2>
        <button type="button" class="wc-clear-btn" data-pick-inc="" ${cur ? '' : 'disabled'}>外す</button>
      </div>
      <div class="wc-pick-sec">
        <span class="small muted">定番のお香</span>
        <div class="wc-chip-grid">
          ${INCENSE_PRESETS.map(name => `<button type="button" class="wc-chip-btn inc-${incenseKind(name)}" data-pick-inc="${esc(name)}" aria-pressed="${incenseLabel(cur) === name}">${incensePotSvg(incenseKind(name), 20, 18)}<span>${esc(name)}</span></button>`).join('')}
        </div>
      </div>
      ${recents.length ? `<div class="wc-pick-sec">
        <span class="small muted">最近使ったお香</span>
        <div class="wc-chip-grid" data-recent-grid>${recents.map(name => `<button type="button" class="wc-chip-btn inc-poke" data-pick-inc="${esc(name)}" aria-pressed="${cur === name}">${incensePotSvg('poke', 19, 17)}<span>${esc(name)}</span></button>`).join('')}</div>
      </div>` : ''}
      <form class="wc-inc-form" data-inc-form>
        <label class="f">自由入力(ポケモン名など)<div class="row"><input type="text" name="inc" maxlength="${INCENSE_MAX}" autocomplete="off" enterkeyhint="done" placeholder="例: デデンネ" value="${esc(cur)}"><button type="submit" class="btn small">決定</button></div></label>
      </form>
      <button type="button" class="btn ghost block" data-close>閉じる</button>`, (dlg, closeDlg) => {
      dlg.addEventListener('click', e => {
        if (e.target.closest('[data-close]')) { closeDlg(); return; }
        const b = e.target.closest('[data-pick-inc]'); if (!b || b.disabled) return;
        if (saveInc(b.dataset.pickInc)) { closeDlg(); render(); }
      });
      $('[data-inc-form]', dlg).addEventListener('submit', e => {
        e.preventDefault();
        if (saveInc(e.target.inc.value)) { closeDlg(); render(); }
      });
    }, dlg => {
      // 最近使ったお香は2行分までに収める(3行目以降のチップを外す)
      const grid = $('[data-recent-grid]', dlg);
      if (!grid) return;
      const tops = [];
      for (const chip of [...$$('.wc-chip-btn', grid)]) {
        const top = Math.round(chip.offsetTop);
        if (!tops.some(t => Math.abs(t - top) <= 4)) tops.push(top);
        if (tops.length > 2) chip.remove();
      }
    });
  }

  function render() {
    const ws = curWeek;
    const we = addDays(ws, 6);
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(ws, i));
    const d = Store.get();
    const wt = d.weekTargets.find(t => t.weekStart === ws);
    const aim = wt && KINDS.includes(wt.target) ? wt.target : '';
    const wp = Store.weekPlan(ws) || { field: '', notes: {}, shards: {}, sleepExp: {}, drowsyMult: {}, incenses: {}, dayTargets2: {}, incenses2: {}, splitPct: {}, splitBed1: {}, splitBed2: {} };

    // 7日それぞれの実効狙い(1回目・2回目)
    const effs1 = days.map(day => {
      const ov = d.dayTargets.find(t => t.date === day);
      return ov ? (KINDS.includes(ov.target) ? ov.target : '') : aim;
    });
    const effs2 = days.map(day => (wp.dayTargets2 && wp.dayTargets2[day]) || '');
    const effs = curSes === 1 ? effs1 : effs2;

    // カレンダーと同じ形式の週ヘッダー(月〜日・イベント/GSD/NMDの横帯)
    const wevs = Events.forWeek(ws);
    const colOf = day => daysBetween(ws, day) + 1;
    const clip = (a, b) => [a < ws ? ws : a, b > we ? we : b];
    const hasOfficialMoon = sp => wevs.some(e => e.from && e.from <= sp.to && e.to >= sp.from && (sp.phase === 'full' ? /グッドスリープデー/ : /ニュームーンデー/).test(e.title));
    // カレンダーと同じ並び: 上段に GSD/NMD(公式・月相計算とも)、下段に通常イベント
    const moonBars = [], evBars = [];
    for (const sp of Moon.spansBetween(ws, we)) {
      if (hasOfficialMoon(sp)) continue;
      const [a, b] = clip(sp.from, sp.to);
      moonBars.push(`<button type="button" class="bar moon-bar ${sp.phase}" style="grid-column:${colOf(a)}/${colOf(b) + 1}" data-short="${sp.mark}"
        data-ev-detail="${esc(`${sp.mark}(${MOON_NAME[sp.phase]}の前後)\n${Calc.fmtMd(sp.from)}〜${Calc.fmtMd(sp.to)}(${MOON_NAME[sp.phase]} ${fmtDate(sp.center)} ${sp.time})`)}">${MOON_ICON[sp.phase]}${sp.mark}</button>`);
    }
    for (const e of wevs) {
      const [a, b] = clip(e.from, e.to);
      const yami = Events.isYami(e), md = Events.isMoonDay(e), mk = md ? (/グッドスリープデー/.test(e.title) ? 'full' : 'new') : '';
      const name = Events.displayTitle(e.title).replace(/^【[^】]*】\s*/, '').replace(/[「」]/g, '');
      const detail = [Events.displayTitle(e.title), Events.periodLabel(e), yami ? `${YAMI}(${YAMI_NOTE})` : '', e.boostTypes.length ? `${e.boostTypes.map(k => TYPE_LABEL[k]).join('・')}が有利` : ''].filter(Boolean).join('\n');
      (md ? moonBars : evBars).push(`<button type="button" class="bar ev-bar ${yami ? 'free' : ''} ${md ? 'moon-ev ' + mk : ''}" style="grid-column:${colOf(a)}/${colOf(b) + 1}"${md ? ` data-short="${mk === 'full' ? 'GSD' : 'NMD'}"` : ''}
        data-ev-detail="${esc(detail)}">${yami ? allTypeSvg(15.5) : ''}${md ? moonIconOf(e) : ''}${esc(name)}</button>`);
    }
    const bars = [...moonBars, ...evBars];

    const calWdHtml = `<div class="wc-cal-wd">${['月', '火', '水', '木', '金', '土', '日'].map((w, i) => `<span class="${i === 5 ? 'sat' : i === 6 ? 'sun' : ''}">${w}</span>`).join('')}</div>`;
    const calDaysHtml = `<div class="wc-cal-days">${days.map((day, idx) => {
      const dt = parseYmd(day), dow = dt.getDay();
      const cls = aimDayClasses(effs1[idx], effs2[idx]);
      const hasNote = !!(wp.notes && wp.notes[day]);
      return `<button type="button" class="wc-cal-day ${dow === 6 ? 'is-sat' : dow === 0 ? 'is-sun' : ''} ${day === today ? 'today' : ''} ${cls} ${hasNote ? 'has-note' : ''}" data-wc-note="${day}" aria-label="${fmtDate(day)}のメモ${hasNote ? '(メモあり)' : ''}">
        <span class="d num">${dt.getDate()}</span>
      </button>`;
    }).join('')}</div>`;
    const calStripHtml = `<div class="wc-span7 wc-cal-strip">
      ${calWdHtml}
      <div class="wc-cal-body${bars.length ? ' has-bars' : ''}">
        ${calDaysHtml}
        ${bars.length ? `<div class="wk-bars wc-bars">${bars.join('')}</div>` : ''}
      </div>
    </div>`;

    const fieldSel = `<div class="wc-rowlbl">行先</div>
      <div class="wc-span7 wc-field-wrap">
        <select class="wc-field-sel" data-wc-field aria-label="行先(フィールド)">
          <option value="">未定</option>
          ${wp.field && !fieldOf(wp.field) ? `<option value="${esc(wp.field)}" selected>一覧にないフィールド</option>` : ''}
          ${FIELDS.map(f => `<option value="${esc(f.id)}" ${f.id === wp.field ? 'selected' : ''}>${f.emoji} ${esc(f.name)}</option>`).join('')}
        </select>
      </div>`;

    const cornerBtn = `<div class="wc-corner">
      <button type="button" class="wc-ses-btn" data-wc-ses aria-label="1回目と2回目の切り替え(現在${curSes}回目)">
        <span class="seg-item ${curSes === 1 ? 'on' : ''}">1回目</span>
        <span class="seg-item ${curSes === 2 ? 'on' : ''}">2回目</span>
      </button>
    </div>`;

    const dayAimCells = days.map((day, idx) => {
      const ov = curSes === 1 && d.dayTargets.find(t => t.date === day);
      const eff = effs[idx];
      const lbl = eff ? SHORT[eff] : '—';
      const aria = `${fmtDate(day)}の${curSes}回目の狙い:${eff ? TYPE_LABEL[eff] : '狙わない'}${ov ? '(日ごとの設定)' : ''}`;
      return `<button type="button" class="wc-cell wc-dayaim ${eff ? 't-' + eff : ''} ${ov ? 'is-over' : ''}" data-wc-dayaim="${day}" aria-label="${esc(aria)}"><span>${lbl}</span></button>`;
    }).join('');

    const ratioCells = days.map(day => {
      const p1 = wp.splitPct && wp.splitPct[day] != null ? wp.splitPct[day] : null;
      if (p1 == null) {
        return `<button type="button" class="wc-cell wc-ratio" data-wc-ratio="${day}" aria-label="${fmtDate(day)}の割合:設定なし">—</button>`;
      }
      const pct = curSes === 1 ? p1 : 100 - p1;
      return `<button type="button" class="wc-cell wc-ratio has-val" data-wc-ratio="${day}" aria-label="${fmtDate(day)}の${curSes}回目の割合 ${pct}% (${p1}:${100 - p1})">${pct}%</button>`;
    }).join('');

    const dpCells = days.map(day => {
      const { val: m, manual } = effectiveMult('drowsyMult', day);
      const near = DP_MULTS.reduce((a, b) => Math.abs(b - m) < Math.abs(a - m) ? b : a); // 選択肢にない値は近い倍率の色
      const mk = String(near).replace('.', '_');
      return `<button type="button" class="wc-cell wc-dp dp-${mk} ${manual ? 'is-over' : ''} num" data-wc-dp="${day}" aria-label="${fmtDate(day)}のねむけパワー倍率 ×${m}${manual ? '(手動設定)' : ''}">×${m}</button>`;
    }).join('');

    const shardCells = days.map(day => {
      if (curSes === 2) return `<button type="button" class="wc-cell wc-shard is-locked num" disabled aria-label="${fmtDate(day)}の2回目ゆめのかけら倍率 ×1固定">×1</button>`;
      const { val: m, manual } = effectiveMult('shards', day);
      const mk = String(m).replace('.', '_');
      return `<button type="button" class="wc-cell wc-shard s-${mk} ${manual ? 'is-over' : ''} num" data-wc-shard="${day}" aria-label="${fmtDate(day)}のゆめのかけら倍率 ×${m}${manual ? '(手動設定)' : ''}">×${m}</button>`;
    }).join('');

    const expCells = days.map(day => {
      if (curSes === 2) return `<button type="button" class="wc-cell wc-exp is-locked num" disabled aria-label="${fmtDate(day)}の2回目睡眠EXP倍率 ×1固定">×1</button>`;
      const { val: m, manual } = effectiveMult('sleepExp', day);
      const mk = String(m).replace('.', '_');
      return `<button type="button" class="wc-cell wc-exp e-${mk} ${manual ? 'is-over' : ''} num" data-wc-exp="${day}" aria-label="${fmtDate(day)}の睡眠EXP倍率 ×${m}${manual ? '(手動設定)' : ''}">×${m}</button>`;
    }).join('');

    const renderIncenseCell = (day, slot, val) => {
      const label = val ? incenseLabel(val) : '';
      const aria = `${fmtDate(day)} お香${slot + 1}:${label || 'なし'}`;
      if (!val) {
        return `<button type="button" class="wc-cell wc-inc" data-wc-inc="${day}" data-slot="${slot}" aria-label="${esc(aria)}">
          <span class="wc-inc-txt">—</span>
          <span class="wc-chev" aria-hidden="true"></span>
        </button>`;
      }
      const kind = incenseKind(val);
      const title = ` title="${esc(label)}のおこう"`;
      if (kind) {
        if (WC_INC_STYLE === 'bigmix') {
          return `<button type="button" class="wc-cell wc-inc filled pot-big inc-${kind}" data-wc-inc="${day}" data-slot="${slot}" aria-label="${esc(aria)}"${title}>
            <span class="wc-inc-txt">${incensePotSvg(kind, 38, 35)}</span>
          </button>`;
        }
        return `<button type="button" class="wc-cell wc-inc filled inc-${kind}" data-wc-inc="${day}" data-slot="${slot}" aria-label="${esc(aria)}"${title}>
          <span class="wc-inc-txt">${incensePotSvg(kind, 20, 18)}<span>${esc(label)}</span></span>
        </button>`;
      }
      const len = [...label].length;
      const lc = len >= 7 ? ' is-long' : len >= 5 ? ' is-med' : '';
      if (WC_INC_STYLE === 'softpoke') {
        return `<button type="button" class="wc-cell wc-inc filled inc-poke inc-poke-plain" data-wc-inc="${day}" data-slot="${slot}" aria-label="${esc(aria)}"${title}>
          <span class="wc-inc-txt${lc}"><span>${esc(label)}</span></span>
        </button>`;
      }
      const [pw, ph] = len >= 7 ? [17, 15] : [19, 17];
      return `<button type="button" class="wc-cell wc-inc filled inc-poke" data-wc-inc="${day}" data-slot="${slot}" aria-label="${esc(aria)}"${title}>
        <span class="wc-inc-txt${lc}">${incensePotSvg('poke', pw, ph)}<span>${esc(label)}</span></span>
      </button>`;
    };
    const incSrc = curSes === 2 ? wp.incenses2 : wp.incenses;
    let incenseRows = '';
    for (let slot = 0; slot < INCENSE_SLOTS; slot++) {
      const cells = days.map(day => renderIncenseCell(day, slot, (incSrc && incSrc[day] && incSrc[day][slot]) || '')).join('');
      incenseRows += `<div class="wc-rowlbl">お香${slot + 1}</div>${cells}`;
    }

    modal.innerHTML = `<section class="card wc-card">
      <div class="wc-head">
        <span class="wc-icon">${WC_CAL_SVG}</span>
        <h2>週間スケジュール</h2>
        <button type="button" class="wc-close" data-wc-close aria-label="閉じる">✕</button>
      </div>
      <div class="wc-navrow">
        <button type="button" class="wc-nav" data-wk="-1" aria-label="先週へ">‹ 先週</button>
        <div class="wc-navmid">
          <div class="wc-range">${fmtWeekRange(ws, thisYear)}</div>
          ${ws === thisWeek
            ? '<span class="wc-this-pill">今週</span>'
            : '<button type="button" class="wc-today-btn" data-wk-today>今週に戻る</button>'}
        </div>
        <button type="button" class="wc-nav" data-wk="1" aria-label="来週へ">来週 ›</button>
      </div>
      <div class="wc-grid">
        ${fieldSel}
        ${cornerBtn}
        ${calStripHtml}
        <button type="button" class="wc-rowlbl-btn" data-wc-bulkaim aria-label="${curSes}回目の日の狙いをこの週すべて変更"><span>日の<br>狙い</span><span class="lbl-tri" aria-hidden="true">▾</span></button>
        ${dayAimCells}
        <div class="wc-rowlbl">割合</div>
        ${ratioCells}
        <div class="wc-rowlbl wc-rowlbl-sm">ねむけ<br>パワー<br>倍率</div>
        ${dpCells}
        <div class="wc-rowlbl wc-rowlbl-sm">ゆめの<br>かけら<br>の倍率</div>
        ${shardCells}
        <div class="wc-rowlbl wc-rowlbl-sm">睡眠<br>EXPの<br>倍率</div>
        ${expCells}
        ${incenseRows}
      </div>
    </section>`;

    const barBox = $('.wc-bars', modal);
    if (barBox) {
      for (const el of $$('.bar[data-short]', barBox)) {
        if (el.scrollWidth > el.clientWidth + 1) { el.textContent = el.dataset.short; el.classList.add('short'); }
      }
      if (barBox.offsetHeight > 0) barBox.parentElement.style.setProperty('--bh', `${barBox.offsetHeight + 6}px`);
    }
  }

  let closed = false;
  const finish = notify => {
    if (closed) return;
    closed = true;
    if (activeDlg && activeDlg.isConnected) { if (activeDlg.open) activeDlg.close(); activeDlg.remove(); }
    if (modal.open) modal.close();
    if (modal.isConnected) modal.remove();
    if (scheduleModalClose === forceClose) scheduleModalClose = null;
    if (changed && notify && onChanged) onChanged();
  };
  const forceClose = () => finish(false);
  scheduleModalClose = forceClose;

  modal.addEventListener('change', e => {
    const el = e.target;
    if (el.matches('[data-wc-field]')) {
      try {
        Store.updateWeekPlan(curWeek, { field: el.value });
        markChanged();
        const f = fieldOf(el.value);
        toast(f ? `行先を${f.name}にしました` : '行先を未定にしました');
        render();
      } catch (err) { toast('保存できませんでした'); }
    }
  });

  modal.addEventListener('click', e => {
    if (e.target === modal || e.target.closest('[data-wc-close]')) { finish(true); return; }
    if (e.target.closest('[data-wc-ses]')) { curSes = curSes === 1 ? 2 : 1; render(); return; }
    if (e.target.closest('[data-wc-bulkaim]')) { openBulkAimPicker(curWeek, curSes); return; }
    const nav = e.target.closest('[data-wk]');
    if (nav) { curWeek = addDays(curWeek, 7 * Number(nav.dataset.wk)); render(); return; }
    if (e.target.closest('[data-wk-today]')) { curWeek = thisWeek; render(); return; }
    const ev = e.target.closest('[data-ev-detail]');
    if (ev) { ask(ev.dataset.evDetail, { ok: '閉じる', cancel: null }); return; }
    const nt = e.target.closest('[data-wc-note]');
    if (nt) { openNoteSheet(nt.dataset.wcNote, curWeek); return; }
    const da = e.target.closest('[data-wc-dayaim]');
    if (da) { openDayAimPicker(da.dataset.wcDayaim, curWeek, curSes); return; }
    const rt = e.target.closest('[data-wc-ratio]');
    if (rt) { openRatioPicker(rt.dataset.wcRatio, curWeek); return; }
    const dp = e.target.closest('[data-wc-dp]');
    if (dp && !dp.disabled) { openMultPicker('drowsyMult', dp.dataset.wcDp, curWeek); return; }
    const sh = e.target.closest('[data-wc-shard]');
    if (sh && !sh.disabled) { openMultPicker('shards', sh.dataset.wcShard, curWeek); return; }
    const ex = e.target.closest('[data-wc-exp]');
    if (ex && !ex.disabled) { openMultPicker('sleepExp', ex.dataset.wcExp, curWeek); return; }
    const inc = e.target.closest('[data-wc-inc]');
    if (inc) { openIncensePicker(inc.dataset.wcInc, Number(inc.dataset.slot), curWeek, curSes); return; }
  });
  modal.addEventListener('close', () => finish(true));

  document.body.append(modal);
  showDialog(modal, modal);
  render();
  $('h2', modal).tabIndex = -1;
  $('h2', modal).focus({ preventScroll: true });
}

// ================= 統計 =================
const TREND_LABEL = { r30: '直近30回(ゲームの平均)', r100: '直近100回', all: '全期間(本来の姿)' };
const TREND_SEG = { r30: '直近30回<small>ゲームの平均</small>', r100: '直近100回', all: '全期間<small>本来の姿</small>' };

// 統計の折りたたみ(怪しい記録・集計外の記録)の開閉。保存できない環境では、その画面のあいだだけ覚える
const FOLD_KEY = 'sleep-type-tool-folds';
const foldMem = {};
function foldOpen(key) {
  if (key in foldMem) return foldMem[key];
  try { return !!(JSON.parse(localStorage.getItem(FOLD_KEY) || '{}')[key]); } catch (e) { return false; }
}
function setFoldOpen(key, open) {
  foldMem[key] = open;
  try { const o = JSON.parse(localStorage.getItem(FOLD_KEY) || '{}'); o[key] = open; localStorage.setItem(FOLD_KEY, JSON.stringify(o)); } catch (e) { /* 保存できなくてもよい */ }
}

function viewStats(root) {
  // 平均の基準は直近30回。直近30日は将来の検証用の参考表示(切り替えは保存しない)
  let range = 'count', period = 'all';
  function render() {
    const today = tonightYmd();
    const st = Calc.averageAt(today, range);
    const label = range === 'days' ? '参考:直近30日' : '直近30回';
    const tr = Calc.tendencyAt(today, period);
    root.innerHTML = `
    <section class="card">
      <h2>3つの期間の比較</h2>
      ${compareTable(today)}
    </section>
    ${windowCard(today)}
    <section class="card">
      <h2>自分の傾向</h2>
      <div class="seg trend-seg" role="group" aria-label="傾向の期間">
        ${Object.keys(TREND_SEG).map(p => `<button data-p="${p}" aria-pressed="${period === p}">${TREND_SEG[p]}</button>`).join('')}
      </div>
      <div class="row"><b>${TREND_LABEL[period]}</b><span class="small muted">${tr.typed}件で算出</span>${tr.typed ? `<span class="ref">${tr.level}</span>` : ''}
        ${tr.excludedCount ? `<span class="exm-tag">集計外 ${tr.excludedCount}件${tr.excludeApplied ? '' : '(この期間は適用しない)'}</span>` : ''}</div>
      ${tr.n ? `
      <h3 class="small-h">タイプの出やすさ(何%の夜に出たか)</h3>
      <div class="tbl-wrap"><table>
        <tr><th></th><th>夜の割合</th><th>回数</th></tr>
        ${['uto', 'suya', 'gus', 'none'].map(k => `<tr><td>${tchip(k)}</td><td class="num">${tr.typed ? tr.rate[k].toFixed(1) + '%' : '—'}</td><td class="num">${tr.counts[k]}/${tr.typed}</td></tr>`).join('')}
      </table></div>
      ${tr.untyped ? `<p class="small muted">タイプが未記録の${tr.untyped}件は、出やすさと件数の目安から除いています(割合の平均・ばらつきは${tr.n}件で算出)。</p>` : ''}
      <h3 class="small-h">割合の平均とばらつき</h3>
      <div class="tbl-wrap"><table>
        <tr><th></th><th>平均</th><th>標準偏差</th></tr>
        ${KINDS.map(k => `<tr><td><span class="pct-label">${pctDot(k)}${TYPE_LABEL[k]}</span></td><td class="num">${fmtPct(tr.stats[k].mean)}%</td><td class="num">${fmtPct(tr.stats[k].sd)}</td></tr>`).join('')}
      </table></div>` : '<p class="small muted">記録がありません。</p>'}
      <p class="small">出やすさは、あなたの記録から数えた実績に基づく目安です(ゲームの内部の判定は公開されていないため、推測を含みます)。</p>
      <ul class="small muted" style="margin:0;padding-left:1.2em">
        <li>直近30回:ゲームの平均に近い基準(推定)。全期間:記録全体から見た、普段のあなたの姿。</li>
        <li>件数の目安:30回未満=参考値、30〜99回=目安、100回以上=安定。数えるのは実際に算出に使った件数(集計外の記録とタイプが未記録の記録を除く)です。</li>
        <li>「傾向の集計に含めない」にした記録(計測ミス・放置など)は、直近100回・全期間では数えません。直近30回(ゲームの平均)には含めます。ゲーム側ではこうした記録も平均に入るため、そのほうがゲームの判定に近くなります。</li>
        <li>狙うタイプが全期間で${USUAL_RATE_PCT}%以上の夜に出ていれば、ホームで「普段どおり寝る」と案内します(算出に使った記録が${TREND_MIN_N}件以上のとき)。</li>
      </ul>
    </section>
    ${(() => {
      const sus = Calc.suspicious(), exd = Store.records().filter(r => r.excluded).reverse();
      // 1件1行:日付・タイプ・睡眠時間・割合・ボタン
      const line = (r, act) => `<div class="rec-line"><span class="num">${fmtDate(r.date)}</span><span class="tl ${r.type ? 't-' + r.type : 't-empty'}">${SHORT[r.type]}</span>
        <span class="muted num">${r.sleepMin != null ? minToHm(r.sleepMin) : '—'} ${r.utoPct}/${r.suyaPct}/${r.gusPct}</span>
        <button type="button" class="mini-btn" data-${act}="${esc(r.id)}">${act === 'ex' ? '集計外にする' : '集計外を解除'}</button></div>`;
      // 見出しをタップで開閉(初めは閉じる)。中は高さを固定してスクロール
      const fold = (key, title, inner) => `<details class="card fold" data-fold="${key}" ${foldOpen(key) ? 'open' : ''}><summary><h2 class="small-h">${title}</h2></summary>${inner}</details>`;
      return (sus.length ? fold('sus', `怪しい記録(${sus.length}件)`, `<p class="small muted">睡眠${SUSPECT_SLEEP_MIN / 60}時間未満なのにぐっすりの記録です。計測ミスや放置などなら「集計外にする」で、「自分の傾向」の100回・全期間から外せます。</p>
        <div class="rec-list">${sus.map(r => line(r, 'ex')).join('')}</div>`) : '')
        + (exd.length ? fold('exd', `集計外の記録(${exd.length}件)`, `<div class="rec-list">${exd.map(r => line(r, 'unex')).join('')}</div>`) : '');
    })()}
    <h2 class="small-h">平均(判定の基準)</h2>
    <div class="seg" role="group" aria-label="集計範囲">
      <button data-r="count" aria-pressed="${range === 'count'}">直近30回</button>
      <button data-r="days" aria-pressed="${range === 'days'}">参考:直近30日</button>
    </div>
    <section class="card">
      <div class="row"><h2>${label}</h2><span class="small muted">${st.n}件 · 基準日 ${fmtDate(today)}</span>${st.isReference ? '<span class="ref">参考値(30件未満)</span>' : ''}</div>
      ${st.n ? `<div class="tbl-wrap"><table>
        <tr><th></th><th>単純平均</th><th>重み付き平均</th><th>標準偏差</th></tr>
        ${KINDS.map(k => `<tr><td><span class="pct-label">${pctDot(k)}${TYPE_LABEL[k]}</span></td>
          <td class="num">${fmtPct(st[k].mean)}%</td><td class="num">${fmtPct(st[k].wMean)}%</td><td class="num">${fmtPct(st[k].sd)}</td></tr>`).join('')}
      </table></div>` : '<p class="small muted">記録がありません。</p>'}
      <ul class="small muted" style="margin:0;padding-left:1.2em">
        <li>重み付き平均:睡眠時間で重み付け(Σ割合×睡眠分 ÷ Σ睡眠分)。分割睡眠の短い方の影響が小さくなります。睡眠時間のない記録は計算に入れません。</li>
        <li>標準偏差:母標準偏差(件数で割る)。</li>
        <li>直近30回:新しい順に30件。ホーム・カレンダーのアプリ内の計算・今夜の狙いはすべてこの平均を使います。</li>
        <li>参考:直近30日:基準日を含む過去30日の全記録(検証用。分割睡眠の日は2件とも入ります)。</li>
      </ul>
    </section>`;
    $$('.seg button[data-r]', root).forEach(b => b.onclick = () => { range = b.dataset.r; render(); });
    $$('.seg button[data-p]', root).forEach(b => b.onclick = () => { period = b.dataset.p; render(); });
    $$('details[data-fold]', root).forEach(el => el.addEventListener('toggle', () => setFoldOpen(el.dataset.fold, el.open)));
    $$('button[data-ex]', root).forEach(b => b.onclick = () => { Store.setExcluded(b.dataset.ex, true); toast('集計外にしました'); render(); });
    $$('button[data-unex]', root).forEach(b => b.onclick = () => { Store.setExcluded(b.dataset.unex, false); toast('集計外を解除しました'); render(); });
  }
  render();
}

// ================= データ管理 =================
function viewData(root) {
  const d = Store.get(), s = d.settings;
  const stamp = () => todayYmd().replace(/-/g, '');
  root.innerHTML = `
  <section class="card">
    <h2>書き出し(バックアップ)</h2>
    <p class="small muted">記録はこの端末のブラウザの中にだけあります。ブラウザのデータを消すと記録も消えるので、ときどき書き出して保管してください。</p>
    <p class="small">記録 <span id="recCount">${d.records.length}</span>件 · 最後の書き出し:${d.lastExportAt ? new Date(d.lastExportAt).toLocaleString('ja-JP') : 'なし'}</p>
    <div class="grid2"><button class="btn" id="expJson">JSONで書き出す</button><button class="btn ghost" id="expCsv">CSVで書き出す</button></div>
    <p class="small muted">JSON:狙い・週の計画・設定も含む完全なバックアップ。CSV:記録だけ(表計算ソフト用)。</p>
  </section>
  <section class="card" id="brokenBox" hidden>
    <h2>退避した保存データ</h2>
    <p class="small muted">保存データが読み込めなかった(または一部を読み飛ばした)ときに、元の内容をそのまま写しておいたものです。書き出して取っておけば、作者に見せて復元の相談ができます。</p>
    <div class="stack broken-list"></div>
  </section>
  <section class="card">
    <h2>読み込み(復元)</h2>
    <input type="file" id="imp" accept=".json,.csv,application/json,text/csv">
    <div class="stack">
      <label class="check"><input type="radio" name="mode" value="append" checked>追加(同じ記録は読み込まない)</label>
      <label class="check"><input type="radio" name="mode" value="replace">上書き(今の記録を消して置き換え)</label>
    </div>
    <button class="btn" id="doImp" disabled>読み込む</button>
    <p id="impMsg" class="msg"></p>
  </section>
  <section class="card">
    <h2>設定</h2>
    <label class="f">バックアップのお知らせ(最後の書き出しから何日後)<input type="number" id="remind" min="1" max="365" value="${esc(s.backupRemindDays)}"></label>
  </section>
  <section class="card">
    <h2>全削除</h2>
    <p class="small muted">記録・狙い・週の計画・手で入れたイベント、今夜の寝具の郵便番号(または地名)・時刻・保存した結果・昨夜のふりかえりの気温・気温のしきい値をすべて消します(設定は残ります)。先に書き出しておくのがおすすめです。</p>
    <button class="btn danger" id="wipe">すべて削除する</button>
  </section>`;

  // 「最後の書き出し」は、ファイルを渡せたあとに更新する(共有をやめたときは更新しない)
  const exportAs = async (ext, text, type, at, label) => {
    let res;
    try { res = await deliverFile(`sleep-type-tool-${stamp()}.${ext}`, text, type); } catch (e) { res = 'cancelled'; }
    if (res === 'cancelled') { toast('書き出しをやめました'); return; }
    try { Store.markExported(at); } catch (e) { toast('書き出しましたが、書き出した日時を保存できませんでした'); return; }
    toast(`${label}を${res === 'shared' ? '共有しました' : '書き出しました'}`); viewData(root);
  };
  $('#expJson', root).onclick = () => { const at = new Date().toISOString(); exportAs('json', Store.exportJson(at), 'application/json', at, 'JSON'); };
  $('#expCsv', root).onclick = () => { exportAs('csv', Store.exportCsv(), 'text/csv', new Date().toISOString(), 'CSV'); };
  // 読めなかった保存データの退避(あるときだけ)
  const brk = Store.recovery(), brokenBox = $('#brokenBox', root);
  if (brokenBox && brk.list.length) {
    brokenBox.hidden = false;
    brokenBox.querySelector(".broken-list").innerHTML = brk.list.map(b => `<div class="row" data-bk="${esc(b.key)}"><span class="small">${esc(b.at.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, '$1/$2/$3 $4:$5'))} に退避(${Math.max(1, Math.round(b.chars / 1024))}KB)</span>
      <button type="button" class="btn ghost small" data-bk-save>書き出す</button><button type="button" class="btn ghost small" data-bk-del>削除</button></div>`).join('');
    brokenBox.onclick = async e => {
      const row = e.target.closest('[data-bk]'); if (!row) return;
      const key = row.dataset.bk;
      if (e.target.closest('[data-bk-save]')) { const t = Store.brokenText(key); if (t !== null) { const r = await deliverFile(`sleep-type-tool-broken-${key.slice(key.indexOf('-broken-') + 8)}.txt`, t, 'text/plain'); toast(r === 'cancelled' ? '書き出しをやめました' : '退避データを書き出しました'); } }
      else if (e.target.closest('[data-bk-del]') && await ask('退避したデータを削除します。元に戻せません。', { ok: '削除する', danger: true })) { Store.removeBroken(key); viewData(root); }
    };
  }
  const imp = $('#imp', root);
  imp.onchange = () => { $('#doImp', root).disabled = !imp.files.length; };
  $('#doImp', root).onclick = async () => {
    const file = imp.files[0]; if (!file) return;
    const mode = $('input[name="mode"]:checked', root).value;
    const m = $('#impMsg', root);
    let text;
    try { text = await file.text(); } catch (e) { m.className = 'msg err'; m.textContent = '読み込めませんでした:' + e.message; return; }
    // JSON(名前が .json、または中身が { で始まる。importText と同じ判定)の上書きは、狙い・週の計画・手で入れたイベント(と、ファイルに設定があれば設定)も置き換わる。CSVは記録だけ
    const isJson = /\.json$/i.test(file.name) || /^\s*\{/.test(text);
    if (mode === 'replace') {
      const head = `今の記録(${Store.get().records.length}件)`;
      const msg = isJson ? `${head}・狙い・週の計画・手で入れたイベントを消して、ファイルの内容で置き換えます(ファイルに設定があれば設定も)。よろしいですか?`
        : `${head}を消して、ファイルの内容で置き換えます(CSVなので、狙い・週の計画・イベント・設定は今のまま残ります)。よろしいですか?`;
      if (!(await ask(msg, { ok: '上書きする', danger: true }))) return;
    }
    try {
      const r = Store.importText(text, file.name, mode);
      m.className = 'msg ok';
      m.textContent = `${r.added}件を読み込みました` + (r.skipped ? `(重複${r.skipped}件は読み込みませんでした)` : '') + (r.invalid ? `。形式が不正な${r.invalid}件は読み込めませんでした(日付・時刻・割合の合計100・睡眠時間を確認してください)` : '');
      $('#recCount', root).textContent = Store.get().records.length;
      applyTheme();
    } catch (e) { m.className = 'msg err'; m.textContent = '読み込めませんでした:' + e.message; }
  };
  $('#remind', root).onchange = e => { const v = Math.max(1, Math.min(365, Math.round(Number(e.target.value) || 30))); e.target.value = v; Store.setSetting('backupRemindDays', v); toast('保存しました'); };
  $('#wipe', root).onclick = async () => {
    const n = Store.get().records.length;
    const v = await ask(`記録${n}件・狙い・週の計画・手で入れたイベント・今夜の寝具の保存をすべて削除します。元に戻せません。続けるには「削除」と入力してください。`,
      { ok: '削除する', danger: true, extra: '<input type="text" aria-label="確認の入力" placeholder="削除" autocomplete="off">' });
    if (v !== '削除') { if (v !== false) toast('入力が「削除」と一致しないため、やめました'); return; }
    Store.clearAll();
    try { localStorage.removeItem(NEED_TIME_KEY); } catch (e) { /* 何もしない */ }
    if (window.beddingClear) window.beddingClear();
    toast('すべて削除しました'); viewData(root);
  };
}

// ================= このアプリについて / メニュー =================
function viewAbout(root) {
  root.innerHTML = `
  <section class="card">
    <h2>${APP_NAME}</h2>
    <p class="small muted">対象:${FOR_GAME}(非公式ファンツール)</p>
    <p>睡眠計測ゲームの睡眠結果(うとうと・すやすや・ぐっすりの割合)を自分で記録し、平均を見ながら今夜狙うタイプを決めるための<b>非公式ファンツール</b>です。ゲームの開発・運営会社とは関係ありません。ゲームの画像・ロゴは使っていません。</p>
    <p class="small muted">制作者: ゆめくい(X: <a href="https://x.com/youmay91" target="_blank" rel="noopener noreferrer">@youmay91</a>)</p>
  </section>
  <section class="card story">
    <h2 class="small-h">作った理由</h2>
    <p class="small">ポケモンスリープのハロウィンイベントで、推しのムウマが【闇鍋】の週だったのに、うとうとを引けず、なかなか会えませんでした。私はこれを勝手に「ハロウィンの悪夢」と呼んでいます。(イベント自体はとても楽しかったです。運営のみなさん、ありがとうございました!)</p>
    <p class="small">【闇鍋】の週でも、睡眠タイプで出会いやすさは大きく変わります。「狙う週に、狙うタイプを出したい」と思い、睡眠タイプを記録して管理するために、このツールを作りました。</p>
  </section>
  <section class="card">
    <h2>利用について</h2>
    <ul class="small" style="margin:0;padding-left:1.2em">
      <li>非営利の個人利用はご自由にどうぞ。</li>
      <li>画面のスクショの共有もご自由にどうぞ。</li>
      <li>ソースコードの無断転載・再配布、改変しての公開はご遠慮ください。</li>
      <li>ポケモンスリープおよび関連する権利は、それぞれの権利者に帰属します。</li>
      <li>同梱の Tesseract.js(Apache License 2.0)は、そのライセンスに従います。</li>
    </ul>
  </section>
  <section class="card">
    <h2>データの扱い</h2>
    <ul class="small" style="margin:0;padding-left:1.2em">
      <li>睡眠の記録はこの端末のブラウザの中(localStorage)にだけ保存されます。サーバーには送りません。</li>
      <li>スクショの読み取りも端末の中で行います(文字認識:Tesseract.js、同梱)。画像は外に送りません。</li>
      <li>「今夜の寝具」を開いたとき(同じ日にすでに取得した結果があれば通信せず、それを出します)と、「表示」「更新」を押したときだけ通信します。入れた郵便番号を zipcloud に、そこで分かった住所を国土地理院に、住所から分かった緯度経度(小数2桁に丸めたもの)を Open-Meteo に送り、天気を取ります。郵便番号の代わりに地名で探したときは、入れた地名だけを国土地理院に送ります(zipcloud は使いません)。昨夜の実測は気象庁のアメダスから取りますが、最寄りの観測地点は端末の中で選ぶので、気象庁へ送るのは地点の番号と日時だけです(位置や郵便番号は送りません)。ここで保存する郵便番号・時刻と、最後に取得した結果(住所・天気の数値)は、この端末の中だけに置き、データ管理の書き出しには入りません。全削除で消えます。</li>
      <li>「今夜の寝具」の「昨夜のふりかえり」は、場所を登録してあるときだけ、昨夜と前の晩の気温(気象庁アメダスの1時間ごとの値と観測地点の名前)をこの端末に保存して比べます。必要なときだけ気象庁へ通信し(送るのは地点の番号と日付だけ)、値がそろった晩は二度と取りに行きません。この保存も端末の中だけで、書き出しには入らず、全削除で消えます。</li>
      <li>「今夜の寝具」の気温のしきい値(寒い・暑い)も、この端末の中にだけ保存します。書き出しには入らず、全削除で消えます。</li>
      <li>「今夜の寝具」の出典:天気は <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather data by Open-Meteo.com</a>(<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>)、郵便番号から住所は <a href="https://zipcloud.ibsnet.co.jp/" target="_blank" rel="noopener noreferrer">zipcloud</a>、住所から位置は国土地理院の住所検索、昨夜の実測は<a href="https://www.jma.go.jp/jma/index.html" target="_blank" rel="noopener noreferrer">気象庁</a>のアメダス(出典:気象庁ホームページ。気温・湿度・風から体感温度を計算するなど、加工して作成)です。</li>
      <li>分割睡眠の計算シートの「出現ポケモンの数」は、にとよんさんの <a href="https://github.com/nitoyon/pokesleep-tool" target="_blank" rel="noopener noreferrer">pokesleep-tool</a>(MIT License、Copyright (c) 2023-2026 nitoyon)の、フィールドごとの「ねむけパワーの区切り」の数字(src/data/field.json の powers)と、数の決め方(src/util/PokemonCount.ts の考え方)を使っています。
        <details><summary>ライセンス全文(MIT License)</summary><pre class="small" style="white-space:pre-wrap;margin:.4em 0 0">MIT License

Copyright (c) 2023-2026 nitoyon

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.</pre></details></li>
      <li>カビゴンのエナジーの読み取り(ホーム画面の総エナジー)は、作者の自作アプリ IV Importer・編成ナビの読み取りを元にしています。文字認識は同梱の Tesseract.js で、端末の中だけで行います。</li>
      <li>ログイン・アクセス解析・広告はありません。</li>
      <li>ブラウザのデータを消すと記録も消えます。<a href="#data">データ管理</a>で定期的に書き出してください。</li>
    </ul>
  </section>
  <section class="card">
    <h2>使い方</h2>
    <ol class="small" style="margin:0;padding-left:1.2em">
      <li>はじめに、過去分のスクショを<a href="#input">入力画面</a>でまとめて選んで入れると、初日から平均が出ます。</li>
      <li>毎朝、スクショを<a href="#input">入力画面</a>で読み取って保存します(1枚でも同じ画面)。手入力もできます。</li>
      <li>カレンダーの<a href="#schedule">週間スケジュール</a>で週ごとの狙いを決めると、ホームに今夜の過ごし方が出ます。</li>
    </ol>
  </section>
  <section class="card">
    <h2>ホーム画面に追加する</h2>
    <ul class="small" style="margin:0;padding-left:1.2em">
      <li>iPhone:Safari で開き、共有ボタン(□に↑)→「ホーム画面に追加」。</li>
      <li>Android:Chrome で開き、右上の︙→「ホーム画面に追加」(または「アプリをインストール」)。</li>
      <li>ブラウザ版とホーム画面のアプリは、記録が別々に保存されます。普段使うほうを1つに決めてください。</li>
      <li>移すときは、移す元の<a href="#data">データ管理</a>で JSON を書き出し、移す先のデータ管理で読み込みます。</li>
    </ul>
  </section>
  <section class="card">
    <h2>推定について</h2>
    <p class="small">タイプの決まり方は公式に公開されていません。このアプリでは「その夜の割合が、直近30回の中で目立って多いタイプになる。どれも目立たなければとくちょうなし」と<b>推定</b>して提案しています。外れることがあります。</p>
  </section>
  <p class="small muted">記録の日付はゲームに表示される日付(就寝日)です。睡眠時間はゲームの表示値を優先します。週は月曜始まり。</p>`;
}

// ================= 窓から抜けた日(カレンダーの赤枠・ホームの平均)の数え方 =================
// 表示だけの設定。保存データ(Store)とは別のキーに置き、予報の計算には使わない
const DROP_KEY = 'sleep-type-tool-drop-count';
const DropCount = {
  get() {
    try { const v = JSON.parse(localStorage.getItem(DROP_KEY) || 'null'); if (v && typeof v === 'object') return { mode: v.mode === 'days' ? 'days' : 'count', addDouble: !!v.addDouble }; } catch (e) { /* 読めなければ初期値 */ }
    return { mode: 'days', addDouble: true };
  },
  set(v) { try { localStorage.setItem(DROP_KEY, JSON.stringify({ mode: v.mode === 'days' ? 'days' : 'count', addDouble: !!v.addDouble })); } catch (e) { /* 保存できなくても表示は続ける */ } },
  date(today) { return Calc.droppedDate(today, this.get()); },
  // 直近30回に入っていない「もう抜けた日」(ホームの31回目・カレンダーの赤枠・メニューの表示で共通)。
  // 日数で数える設定のとき、記録のない日があると日数の31日目が直近30回の中に入ってしまうので、
  // 回数の31回目より新しければ回数の31回目にそろえる。回数の31回目がまだなければ null(表示だけ。計算には使わない)
  expired(refDate) {
    const cnt31 = Calc.droppedDate(refDate, { mode: 'count' });
    if (!cnt31) return null;
    const setDay = this.date(refDate);
    return setDay && setDay < cnt31 ? setDay : cnt31;
  }
};

function openDropCountDialog() {
  const old = $('#dropDlg');
  if (old) { if (old.open) old.close(); old.remove(); }
  const dlg = document.createElement('dialog');
  dlg.id = 'dropDlg';
  dlg.innerHTML = `<form method="dialog" class="stack" id="dropSet">
    <h2>窓から抜けた日の数え方</h2>
    <p class="small muted">ホームの平均の「31回目(窓から抜けた日)」と、カレンダーの赤枠の日付に使います。予報の計算には使いません。</p>
    <label class="check"><input type="radio" name="dropMode" value="count">回数で数える(記録の31回目)</label>
    <label class="check"><input type="radio" name="dropMode" value="days">日数で数える(31日目)</label>
    <label class="check" id="dropDoubleRow"><input type="checkbox" name="dropDouble">1日に2回リサーチした日は、その分を足す</label>
    <p class="small muted" id="dropNote"></p>
    <p class="small" id="dropPreview"></p>
    <div class="row end"><button value="ok" class="btn">閉じる</button></div>
  </form>`;
  const sync = () => {
    const v = DropCount.get(), dd = DropCount.expired(tonightYmd());
    $$('input[name="dropMode"]', dlg).forEach(i => { i.checked = i.value === v.mode; });
    const dbl = $('input[name="dropDouble"]', dlg); dbl.checked = v.addDouble; dbl.disabled = v.mode !== 'days';
    $('#dropDoubleRow', dlg).classList.toggle('muted', v.mode !== 'days');
    $('#dropNote', dlg).textContent = v.mode === 'count'
      ? '記録が抜けた日があると、日付がずれます(毎日記録していれば、31日目と同じです)。'
      : v.addDouble ? '1日に記録が2件ある日は2日ぶんとして数えます。' : '記録がない日も1日として数えます。';
    $('#dropPreview', dlg).textContent = dd ? `直近30回から抜けた日:${Calc.fmtMd(dd)}` : '直近30回から抜けた日:まだありません(記録がたまっていません)';
  };
  const applyLive = () => {
    const avgBox = $('#homeAvgBody');
    if (avgBox) avgBox.innerHTML = avgRows(tonightYmd());
    const calList = $('#calList');
    if (calList) {
      const dd = DropCount.expired(tonightYmd());
      for (const c of $$('button.day', calList)) {
        const isDrop = c.dataset.d === dd;
        c.classList.toggle('drop', isDrop);
        const lbl = (c.getAttribute('aria-label') || '').replace(/ 直近30回から抜けた日/g, '');
        c.setAttribute('aria-label', isDrop ? `${lbl} 直近30回から抜けた日` : lbl);
      }
    }
  };
  dlg.addEventListener('change', () => {
    const mode = ($('input[name="dropMode"]:checked', dlg) || {}).value || 'days';
    DropCount.set({ mode, addDouble: $('input[name="dropDouble"]', dlg).checked });
    sync();
    applyLive();
  });
  dlg.addEventListener('click', e => {
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  sync();
  showDialog(dlg, $('h2', dlg));
}

// ================= 満月(GSD)・新月(NMD)の印 =================
// 満月・新月の日とその前後1日に付ける利用者の印。色だけに頼らず、🌕(満月)/●(新月)と文字で示す
// 絵文字は端末で形と大きさが変わるので、.emo で行の高さを変えない大きさにそろえる
const MOON_ICON = { full: '<span class="emo">🌕</span>', new: '●' };
const MOON_NAME = { full: '満月', new: '新月' };
// 公式の GSD/NMD の帯の頭に付けるマーク(題が回数つき「第45回GSD」なら 🌕第45回GSD)
const moonIconOf = e => /ニュームーンデー/.test(e.title) ? MOON_ICON.new : MOON_ICON.full;

// ================= 公式イベント =================
// イベントの一覧(タイトル・期間・公式記事へのリンクだけ。公式の本文・画像は出さない)
function eventListHtml(evs) {
  if (!evs.length) return '';
  return `<div class="stack ev-list">${evs.map(e => `<div class="ev-item">
    <div><b>${esc(Events.displayTitle(e.title))}</b> <span class="small muted">${Events.periodLabel(e)}</span></div>
    <div class="row small">
      ${Events.isYami(e) ? `<span class="ev-tag free" title="${YAMI_NOTE}イベント">${allTypeSvg(13, 'alltype-tag-ic')}${YAMI}</span>` : ''}
      ${e.boostTypes.map(k => `<span class="tchip t-${k}">${TYPE_LABEL[k]}が有利</span>`).join('')}
      ${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">公式のお知らせ</a>` : ''}
      ${e.source !== 'official' ? `<span class="muted">${e.source === 'manual' ? '手入力' : '手で修正'}</span>` : ''}
    </div></div>`).join('')}</div>`;
}

function viewEvents(root) {
  let editing = null; // 修正中のイベントの id(新規なら null)

  function formHtml(e) {
    const v = e || { title: '', from: '', to: '', url: '', typeFree: false, boostTypes: [] };
    return `<form class="card" id="evForm" novalidate>
      <h2>${e ? 'イベントを修正' : 'イベントを手で追加'}</h2>
      <label class="f">タイトル<input type="text" name="title" maxlength="80" value="${esc(v.title)}" required></label>
      <div class="grid2">
        <label class="f">始まる日<input type="date" name="from" value="${esc(v.from || '')}"></label>
        <label class="f">終わる日<input type="date" name="to" value="${esc(v.to || '')}"></label>
      </div>
      <p class="small muted">日付はゲームの日付(午前4時に切り替わる)で入れてください。</p>
      <label class="f">公式のお知らせのURL(任意)<input type="url" name="url" value="${esc(v.url || '')}" placeholder="https://"></label>
      <label class="check"><input type="checkbox" name="typeFree" ${v.typeFree ? 'checked' : ''}>${allTypeSvg(14, 'alltype-tag-ic')} ${YAMI}(${YAMI_NOTE}イベント)</label>
      <div class="row small"><span class="muted">有利なタイプ:</span>${KINDS.map(k => `<label class="check"><input type="checkbox" name="boost" value="${k}" ${v.boostTypes.includes(k) ? 'checked' : ''}>${TYPE_LABEL[k]}</label>`).join('')}</div>
      <p id="evMsg" class="msg"></p>
      <div class="grid2"><button class="btn" type="submit">${e ? '修正を保存' : '追加する'}</button>${e ? '<button class="btn ghost" type="button" id="evCancel">やめる</button>' : ''}</div>
    </form>`;
  }

  function render() {
    // 掲載日(postedAt。手入力は開始日)の新しい順、同じ日は開始日の新しい順
    const all = Events.list(true).slice().sort((a, b) => {
      const pa = a.postedAt || a.from || '', pb = b.postedAt || b.from || '';
      return pa !== pb ? (pa < pb ? 1 : -1) : (a.from || '') < (b.from || '') ? 1 : (a.from || '') > (b.from || '') ? -1 : 0;
    });
    const cur = editing ? all.find(e => e.id === editing) : null;
    const today = todayYmd();
    const items = all.map(e => `<div class="ev-item ${e.hidden ? 'hidden-ev' : ''}" data-id="${esc(e.id)}">
      <div><b>${esc(Events.displayTitle(e.title))}</b> <span class="small muted">${Events.periodLabel(e)}${e.to && e.to < today ? '(終了)' : ''}</span></div>
      <div class="row small">
        <span class="muted">${{ official: '公式', edited: '公式を手で修正', manual: '手入力' }[e.source]}${e.hidden ? '・非表示' : ''}</span>
        ${Events.isYami(e) ? `<span class="ev-tag free" title="${YAMI_NOTE}イベント">${allTypeSvg(13, 'alltype-tag-ic')}${YAMI}</span>` : ''}
        ${e.boostTypes.map(k => `<span class="tchip t-${k}">${TYPE_LABEL[k]}が有利</span>`).join('')}
        ${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">公式のお知らせ</a>` : ''}
      </div>
      <div class="row">
        <button class="btn ghost small" data-act="edit">修正</button>
        <button class="btn ghost small" data-act="${e.hidden ? 'show' : 'hide'}">${e.hidden ? '表示に戻す' : '非表示'}</button>
        ${e.source === 'edited' ? '<button class="btn ghost small" data-act="reset">公式の内容に戻す</button>' : ''}
        ${e.source === 'manual' ? '<button class="btn ghost small" data-act="delete">削除</button>' : ''}
      </div></div>`).join('');
    root.innerHTML = `
    <section class="card">
      <p class="small">公式のお知らせから集めたイベントを、カレンダー・週間スケジュール・ホームに出します。表示するのはタイトル・期間・公式のお知らせへのリンクだけです。</p>
      <p class="small muted">足りないイベントは手で追加でき、公式のイベントも手で修正・非表示にできます(この端末だけ。手で入れた内容が優先)。日付の切り替わりは午前4時です。</p>
    </section>
    ${formHtml(cur)}
    <section class="card"><h2>イベントの一覧</h2>
      <div class="list">${items || '<p class="small muted">まだイベントはありません。</p>'}</div>
    </section>`;

    const f = $('#evForm', root);
    f.onsubmit = e => {
      e.preventDefault();
      const title = f.title.value.trim(), from = f.from.value, to = f.to.value || f.from.value;
      const err = !title ? 'タイトルを入れてください' : !isYmd(from) ? '始まる日を入れてください' : to < from ? '終わる日が始まる日より前です'
        : f.url.value && !/^https?:\/\//.test(f.url.value) ? 'URLは https:// から始めてください' : '';
      if (err) { $('#evMsg', root).className = 'msg err'; $('#evMsg', root).textContent = err; return; }
      const prev = (Store.get().events || []).find(x => x.id === editing) || {};
      Store.upsertEvent({ ...prev, id: editing || 'm-' + Store.newId(), title, start: Events.dayStartIso(from), end: Events.dayEndIso(to),
        url: f.url.value.trim(), typeFree: f.typeFree.checked, boostTypes: $$('input[name="boost"]:checked', f).map(x => x.value), hidden: !!prev.hidden });
      toast(editing ? 'イベントを修正しました' : 'イベントを追加しました');
      editing = null; render();
    };
    const cancel = $('#evCancel', root);
    if (cancel) cancel.onclick = () => { editing = null; render(); };
  }

  const onClick = async e => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const id = b.closest('.ev-item').dataset.id;
    const ev = Events.list(true).find(x => x.id === id);
    const mine = (Store.get().events || []).find(x => x.id === id);
    const act = b.dataset.act;
    if (act === 'edit') { editing = id; render(); $('#evForm', root).scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (act === 'hide' || act === 'show') {
      // 公式のものは「非表示」の印だけを手入力側に持つ(公式の内容はそのまま)
      Store.upsertEvent(mine ? { ...mine, hidden: act === 'hide' } : { id, hidden: true });
      if (act === 'show' && mine && ev.source !== 'manual' && Object.keys(mine).every(k => k === 'id' || k === 'hidden')) Store.removeEvent(id);
      toast(act === 'hide' ? '非表示にしました' : '表示に戻しました');
    }
    if (act === 'reset' && await ask('手で修正した内容を消して、公式の内容に戻しますか?', { ok: '戻す' })) { Store.removeEvent(id); toast('公式の内容に戻しました'); }
    if (act === 'delete' && await ask(`「${ev.title}」を削除しますか?`, { ok: '削除する', danger: true })) { Store.removeEvent(id); toast('削除しました'); }
    render();
  };
  root.addEventListener('click', onClick);
  render();
  return () => root.removeEventListener('click', onClick);
}

const VIEWS = { home: viewHome, bedding: viewBedding, input: viewInput, bulk: viewInput, calendar: viewCalendar, stats: viewStats, data: viewData, about: viewAbout, events: viewEvents };

Store.load();
initAppMenu();
applyTheme();
const setTopbarH = () => document.documentElement.style.setProperty('--topbar-h', $('.topbar').offsetHeight + 'px');
setTopbarH();
window.addEventListener('resize', setTopbarH);
window.addEventListener('hashchange', route);
window.addEventListener('storage', e => { if (e.key === STORAGE_KEY) { Store.load(); route(); } });
installPopupActive = installEligible();   // 条件がそろっていれば、ホームの小さな案内バーは出さず、ポップアップに任せる
route();
if (installPopupActive) setTimeout(showInstallPopup, 1500);
// 公式イベントの最新を読み込む(配信前・読めないときは何もしない)。変わっていたら、イベントを出している画面を描き直す
// カレンダーはスクロール位置が戻ってしまうので描き直さない(次に開いたときに反映)
// 今動いている版(index.html の ?v=)と、サーバーの最新の index.html を比べ、違えば再読み込みを案内する
(async () => {
  try {
    const mine = (document.querySelector('script[src*="app.js"]').getAttribute('src').match(/v=([\w-]+)/) || [])[1];
    const html = await (await fetch('index.html', { cache: 'no-store' })).text();
    const latest = (html.match(/app\.js\?v=([\w-]+)/) || [])[1];
    if (mine && latest && mine !== latest) {
      const bar = document.createElement('div');
      bar.className = 'update-bar';
      bar.innerHTML = '新しい版があります。<button type="button" class="btn small">再読み込み</button>';
      bar.querySelector('button').onclick = () => location.reload();
      document.body.append(bar);
    }
  } catch (e) { /* オフラインなどは何もしない */ }
})();
// オフライン対応。sw.js の版は index.html のキャッシュバスターと同じ値にして、版が変わればキャッシュも入れ替わるようにする
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  const v = (document.querySelector('script[src*="app.js"]').getAttribute('src').match(/v=([\w-]+)/) || [])[1] || 'dev';
  navigator.serviceWorker.register('sw.js?v=' + v, { scope: './', updateViaCache: 'none' }).catch(() => { /* 使えない環境では普通に動く */ });
}
Events.load().then(changed => { if (changed && !$('dialog[open]') && /^#(home|events|calendar)?($|\?)/.test(location.hash || '#home')) route(); });