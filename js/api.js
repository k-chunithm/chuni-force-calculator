// ──────────────────────────────────────────
//  APIキーは Cloudflare Workers に隠す。ここには書かない。
//  プロキシ経由で chunirec API / ChuniSupport API にアクセスする。
// ──────────────────────────────────────────
export const PROXY_URL = 'https://chunirec-proxy.k-chunithm.workers.dev';
export const REIWA_URL = 'https://reiwa.f5.si/chunirec_all.json';

/**
 * 曲名の軽微な表記揺れ（全角英数記号・空白差）を吸収するための正規化キー生成
 */
export function normalizeTitleKey(title) {
  if (!title) return '';
  return String(title)
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/**
 * ジャケット画像パスまたはURLから拡張子なしの画像IDを抽出する
 */
function extractJacketId(rawImg) {
  if (!rawImg || typeof rawImg !== 'string') return null;
  const trimmed = rawImg.trim();
  if (!trimmed) return null;
  const basename = trimmed.split('/').pop().split('?')[0];
  return basename.replace(/\.[a-z0-9]+$/i, '') || null;
}

// ──────────────────────────────────────────
//  chunirec API 通信
// ──────────────────────────────────────────
export async function fetchScores(username) {
  const params = new URLSearchParams({
    path:      'records/showall.json',
    region:    'jp2',
    user_name: username,
  });
  const res = await fetch(`${PROXY_URL}?${params}`);
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    const retryAfter = parseInt(res.headers.get('Retry-After') || '', 10);
    if (!isNaN(retryAfter) && retryAfter > 0) err.retryAfter = retryAfter;
    throw err;
  }
  const data = await res.json();

  // レスポンスが配列 / { records: [...] } の両形式に対応
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.records)) return data.records;
  if (data && Array.isArray(data.entries)) return data.entries;
  if (data && typeof data === 'object') return Object.values(data).flat();
  throw new Error('予期しないAPIレスポンス形式です');
}

export async function fetchProfile(username) {
  const params = new URLSearchParams({
    path:      'records/profile.json',
    region:    'jp2',
    user_name: username,
  });
  try {
    const res = await fetch(`${PROXY_URL}?${params}`);
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    console.warn('[chunirec] profile fetch failed:', e);
    return null;
  }
}

// ──────────────────────────────────────────
//  ChuniSupport API 通信・正規化 (GET /v1/users/:username)
// ──────────────────────────────────────────
export function normalizeChuniSupportRecords(recordsObj) {
  if (!recordsObj || typeof recordsObj !== 'object') return [];

  const buckets = [
    recordsObj.standard,
    recordsObj.best,
    recordsObj.best_candidate,
    recordsObj.new,
    recordsObj.new_candidate,
  ];

  const dedup = new Map();

  for (const list of buckets) {
    if (!Array.isArray(list)) continue;
    for (const r of list) {
      if (!r || r.is_played === false) continue;
      const rawDiff = (r.difficulty || r.diff || '').toUpperCase().trim();
      if (!rawDiff || rawDiff === 'WE' || rawDiff === "WORLD'S END") continue;

      const key = `${r.id || r.title}::${rawDiff}`;
      if (dedup.has(key)) continue;

      const comboLamp = (r.combo_lamp || '').toUpperCase().trim();
      const clearLamp = (r.clear_lamp || '').toUpperCase().trim();
      const isAJ = comboLamp === 'ALL JUSTICE' || comboLamp === 'ALL JUSTICE CRITICAL' || Boolean(r.is_alljustice);
      const isFC = isAJ || comboLamp === 'FULL COMBO' || Boolean(r.is_fullcombo);
      const isClear = clearLamp !== '' && clearLamp !== 'FAILED';

      dedup.set(key, {
        id:            r.id || null,
        diff:          rawDiff,
        title:         r.title || '',
        const:         r.const != null ? parseFloat(r.const) : null,
        level:         r.level != null ? parseFloat(r.level) : null,
        score:         parseInt(r.score, 10) || 0,
        is_clear:      isClear,
        is_fullcombo:  isFC,
        is_alljustice: isAJ,
        img:           extractJacketId(r.img),
        updated_at:    r.updated_at || null,
      });
    }
  }

  return Array.from(dedup.values());
}

export function normalizeChuniSupportProfile(player, username) {
  if (!player || typeof player !== 'object') return null;

  const honors = Array.isArray(player.honors) ? player.honors : [];
  const mainHonor = honors.find(h => h && h.slot === 1) || honors[0] || null;
  const ratingVal = player.rating != null ? Number(player.rating) : 0;

  return {
    player_name:  player.name || username,
    level:        player.level ?? 0,
    rating:       ratingVal,
    rating_max:   ratingVal,
    honor:        mainHonor?.name || null,
    title:        mainHonor?.name || null,
    title_rarity: mainHonor?.type_name || 0,
    class:        player.class_emblem || null,
    play_count:   0,
    friend_code:  null,
    updated_at:   player.updated_at || null,
    source:       'chunisupport',
  };
}

export async function fetchChuniSupportUser(username) {
  const res = await fetch(`${PROXY_URL}/chunisupport/users/${encodeURIComponent(username)}`);
  if (!res.ok) {
    let errCode = null;
    let errMessage = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      errCode = errBody?.error?.code || null;
      if (errBody?.error?.message) errMessage = errBody.error.message;
    } catch (_) {}

    const err = new Error(errMessage);
    err.status = res.status;
    err.code = errCode;
    const retryAfter = parseInt(res.headers.get('Retry-After') || '', 10);
    if (!isNaN(retryAfter) && retryAfter > 0) err.retryAfter = retryAfter;
    throw err;
  }

  const data = await res.json();
  if (!data || (data.player === null && data.records === null)) {
    const err = new Error('ChuniSupport 上にプレイデータが登録されていません。ChuniSupport でデータを登録・公開しているか確認してください。');
    err.code = 'PLAYER_UNLINKED';
    throw err;
  }

  return {
    records: normalizeChuniSupportRecords(data.records),
    profile: normalizeChuniSupportProfile(data.player, data.username || username),
  };
}

// ──────────────────────────────────────────
//  データ取得元に応じた統合取得関数
// ──────────────────────────────────────────
export async function fetchPlayerData(username, source = 'chunirec') {
  if (source === 'chunisupport') {
    return await fetchChuniSupportUser(username);
  }
  const [records, profile] = await Promise.all([
    fetchScores(username),
    fetchProfile(username),
  ]);
  return { records, profile };
}

// ──────────────────────────────────────────
//  reiwa.f5.si から正確な譜面定数マップを取得
//  戻り値: { [title]: { img, MAS, ULT, EXP, ADV, BAS } }  ※ 値は number | null
//  ※ reiwa.f5.si はトークン不要のため直接アクセス
// ──────────────────────────────────────────
export async function fetchConstantMap() {
  try {
    const res = await fetch(REIWA_URL);
    if (!res.ok) throw new Error(`reiwa HTTP ${res.status}`);
    const list = await res.json();
    const byTitle = {};
    const byNorm  = {};
    for (const item of list) {
      const title = item.meta?.title;
      if (!title) continue;
      const entry = { img: item.meta?.img }; // 画像取得用IDを保存
      for (const diff of ['BAS', 'ADV', 'EXP', 'MAS', 'ULT']) {
        const c = item.data?.[diff]?.const;
        entry[diff] = c != null ? parseFloat(c) : null;
      }
      byTitle[title] = entry;
      const normKey = normalizeTitleKey(title);
      if (normKey && !byNorm[normKey]) {
        byNorm[normKey] = entry;
      }
    }
    // for..in イテレーション（理論値計算）に影響しないよう非列挙プロパティとして保持
    Object.defineProperty(byTitle, '_byNorm', {
      value: byNorm,
      enumerable: false,
      configurable: true,
    });
    console.log('[reiwa] loaded', Object.keys(byTitle).length, 'songs');
    return byTitle;
  } catch (e) {
    console.warn('[reiwa] fetch failed, falling back to API const:', e);
    return {}; // フォールバック
  }
}
