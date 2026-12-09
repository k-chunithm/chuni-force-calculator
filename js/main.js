import { fetchPlayerData, fetchConstantMap, PROXY_URL } from './api.js';
import { filterRecords, calcChuniForce } from './calc.js';
import { renderResult, setLoading, showError, showRateLimitError, hideError, hideResult, initRender } from './render.js';
import { setupImageActions } from './image.js';
import { loadToken } from './auth.js';
import { initNavbar } from './navbar.js';

const SOURCE_STORAGE_KEY = 'cf_selected_source';
const USER_STORAGE_KEYS  = {
  chunirec:     'cf_username_chunirec',
  chunisupport: 'cf_username_chunisupport',
};

const SOURCE_META = {
  chunirec: {
    name:        'chunirec',
    label:       'chunirec ユーザーネーム',
    placeholder: 'ユーザーネームを入力（例：k_chunithm）',
    privacyHtml: '※ chunirec でスコアを<strong>公開</strong>に設定しているユーザーのみ利用できます',
  },
  chunisupport: {
    name:        'ChuniSupport',
    label:       'ChuniSupport ユーザーネーム',
    placeholder: 'ChuniSupport のユーザーネームを入力',
    privacyHtml: '※ ChuniSupport でデータを<strong>公開</strong>に設定しているユーザーのみ利用できます',
  },
};

document.addEventListener('DOMContentLoaded', async () => {
  initNavbar(false);
  initRender();

  const calcForm         = document.getElementById('calc-form');
  const usernameInput    = document.getElementById('username');
  const usernameLabel    = document.getElementById('username-label');
  const privacyNoteEl    = document.getElementById('source-privacy-note');
  const unlinkedNoticeEl = document.getElementById('unlinked-source-notice');
  const calcBtn          = document.getElementById('btn-generate-img');
  const sourceRadios     = Array.from(document.querySelectorAll('input[name="data-source"]'));

  // 旧 localStorage キーからの引き継ぎ
  const legacySavedUser = localStorage.getItem('chuniforce_username');
  if (legacySavedUser && !localStorage.getItem(USER_STORAGE_KEYS.chunirec)) {
    localStorage.setItem(USER_STORAGE_KEYS.chunirec, legacySavedUser);
  }

  // ──────────────────────────────────────────
  //  Home / App Container Split Logic
  // ──────────────────────────────────────────
  const appContainer     = document.getElementById('app-container');
  const currentUser      = localStorage.getItem('cf_current_user');
  const validToken       = currentUser && loadToken(currentUser);
  const homeAuthActions  = document.getElementById('home-auth-actions');

  if (homeAuthActions && validToken) {
    homeAuthActions.innerHTML = `
      <div style="display: flex; flex-direction: column; align-items: center; gap: 1rem; width: 100%;">
        <a href="user/#${encodeURIComponent(currentUser)}" class="calc-btn" style="background: #673ab7; color: #fff; border: none; padding: 1.2rem 4rem; font-size: 1.1rem; border-radius: 8px; box-shadow: 0 4px 15px rgba(103, 58, 183, 0.3); text-decoration: none; display: flex; align-items: center; justify-content: center; width: fit-content; min-width: 300px;">
          <span class="btn-text">マイページへ移動</span>
        </a>
        <a href="calculator.html" class="calc-btn" style="background: #673ab7; color: #fff; border: none; padding: 1.2rem 4rem; font-size: 1.1rem; border-radius: 8px; box-shadow: 0 4px 15px rgba(103, 58, 183, 0.3); text-decoration: none; display: flex; align-items: center; justify-content: center; width: fit-content; min-width: 300px;">
          <span class="btn-text">CHUNIFORCEを計算</span>
        </a>
        <button id="home-logout-btn" type="button" class="calc-btn" style="background: transparent; border: 1px solid var(--border); color: var(--error); padding: 0.7rem 2rem; font-size: 0.9rem; border-radius: 8px; margin-top: 1rem; cursor: pointer; box-shadow: none; display: flex; align-items: center; justify-content: center; width: fit-content;">
          <span class="btn-text">ログアウト</span>
        </button>
      </div>
    `;
    document.getElementById('home-logout-btn')?.addEventListener('click', () => {
      if (window.showLogoutModal) {
        window.showLogoutModal('./');
      }
    });

    const homeSkipContainer = document.getElementById('home-skip-container');
    if (homeSkipContainer) homeSkipContainer.style.display = 'none';
  } else if (appContainer) {
    appContainer.classList.remove('hidden');
  }

  // ──────────────────────────────────────────
  //  データ取得元・連携アカウント管理
  // ──────────────────────────────────────────
  let activeSource = localStorage.getItem(SOURCE_STORAGE_KEY) === 'chunisupport' ? 'chunisupport' : 'chunirec';
  // ログイン中の場合にサーバーから取得した連携ユーザーネーム
  let linkedUsernames = {
    chunirec:     currentUser || null,
    chunisupport: null,
  };
  let isUnlinkedBlocked = false;

  // 定数
  const CACHE_KEY_PREFIX = 'chuniforce_cache_';
  const CACHE_TTL_MS     = 5 * 60 * 1000;
  const COOLDOWN_SEC     = 30;
  let cooldownTimer      = null;

  function updateCalcBtnState() {
    if (!calcBtn) return;
    if (cooldownTimer) {
      calcBtn.disabled = true;
      return;
    }
    calcBtn.disabled = isUnlinkedBlocked;
  }

  function applySourceSelection(source, saveGuestDraft = false) {
    if (saveGuestDraft && !validToken && usernameInput) {
      localStorage.setItem(USER_STORAGE_KEYS[activeSource], usernameInput.value.trim());
    }

    activeSource = source === 'chunisupport' ? 'chunisupport' : 'chunirec';
    localStorage.setItem(SOURCE_STORAGE_KEY, activeSource);

    sourceRadios.forEach(r => {
      r.checked = (r.value === activeSource);
    });

    const meta = SOURCE_META[activeSource];
    if (usernameLabel) usernameLabel.textContent = meta.label;
    if (privacyNoteEl) privacyNoteEl.innerHTML = meta.privacyHtml;

    hideError();

    if (usernameInput) {
      if (validToken) {
        usernameInput.readOnly = true;
        usernameInput.style.backgroundColor = 'rgba(0, 0, 0, 0.05)';
        usernameInput.style.color = 'var(--text-muted)';
        usernameInput.title = 'ログイン中は連携済みの自分のアカウントのみ計算・保存できます';

        const linkedName = linkedUsernames[activeSource];
        if (linkedName) {
          isUnlinkedBlocked = false;
          usernameInput.value = linkedName;
          usernameInput.placeholder = meta.placeholder;
          if (unlinkedNoticeEl) unlinkedNoticeEl.classList.add('hidden');
        } else {
          isUnlinkedBlocked = true;
          usernameInput.value = '';
          usernameInput.placeholder = `${meta.name} のユーザーネームが未連携です`;
          if (unlinkedNoticeEl) {
            unlinkedNoticeEl.innerHTML =
              `🔗 このアカウントには <strong>${meta.name}</strong> のユーザーネームがまだ連携されていません。` +
              `<a href="setting.html">設定ページ</a>から連携すると、${meta.name} 経由で計算・マイページ更新を行えます。`;
            unlinkedNoticeEl.classList.remove('hidden');
          }
        }
      } else {
        isUnlinkedBlocked = false;
        usernameInput.readOnly = false;
        usernameInput.placeholder = meta.placeholder;
        usernameInput.value = localStorage.getItem(USER_STORAGE_KEYS[activeSource]) || '';
        if (unlinkedNoticeEl) unlinkedNoticeEl.classList.add('hidden');
      }
    }

    updateCalcBtnState();
  }

  // ログイン中ならサーバーから連携済みユーザーネームを取得
  if (usernameInput && validToken) {
    // 初期表示（通信完了前の仮反映）
    applySourceSelection(activeSource, false);
    try {
      const res = await fetch(`${PROXY_URL}/user?name=${encodeURIComponent(currentUser)}&lite=1`, {
        headers: { Authorization: 'Bearer ' + validToken },
        cache: 'no-cache',
      });
      if (res.ok) {
        const userData = await res.json();
        linkedUsernames = {
          chunirec:     userData.chunirecUsername ?? null,
          chunisupport: userData.chunisupportUsername ?? null,
        };
        const savedPref = localStorage.getItem(SOURCE_STORAGE_KEY);
        if (savedPref === 'chunirec' || savedPref === 'chunisupport') {
          // 前回選択した側が未連携で、もう片方が連携済みなら連携済み側を初期選択にする
          if (!linkedUsernames[savedPref]) {
            const other = savedPref === 'chunirec' ? 'chunisupport' : 'chunirec';
            if (linkedUsernames[other]) activeSource = other;
          } else {
            activeSource = savedPref;
          }
        } else if (userData.primarySource === 'chunisupport' || userData.primarySource === 'chunirec') {
          activeSource = userData.primarySource;
        }
        applySourceSelection(activeSource, false);
      }
    } catch (e) {
      console.warn('[main] failed to fetch linked usernames:', e);
    }
  } else if (usernameInput) {
    applySourceSelection(activeSource, false);
  }

  sourceRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      if (radio.checked) {
        applySourceSelection(radio.value, true);
      }
    });
  });

  // ──────────────────────────────────────────
  //  キャッシュ・クールダウンユーティリティ
  // ──────────────────────────────────────────
  function makeCacheKey(source, username) {
    return `${CACHE_KEY_PREFIX}${source}_${username.toLowerCase()}`;
  }

  function saveCache(source, username, payload) {
    try {
      localStorage.setItem(
        makeCacheKey(source, username),
        JSON.stringify({ ts: Date.now(), payload })
      );
    } catch (_) { /* quota 超えは無視 */ }
  }

  function loadCache(source, username) {
    try {
      const raw = localStorage.getItem(makeCacheKey(source, username));
      if (!raw) return null;
      const { ts, payload } = JSON.parse(raw);
      if (Date.now() - ts > CACHE_TTL_MS) return null;
      return { ...payload, ts };
    } catch (_) {
      return null;
    }
  }

  function startCooldown() {
    if (cooldownTimer) return;
    let remaining = COOLDOWN_SEC;

    function tick() {
      if (!calcBtn) return;
      if (remaining > 0) {
        calcBtn.disabled = true;
        const textEl = calcBtn.querySelector('.btn-text');
        if (textEl) textEl.textContent = `${remaining}秒 お待ちください`;
        remaining--;
        cooldownTimer = setTimeout(tick, 1000);
      } else {
        cooldownTimer = null;
        const textEl = calcBtn.querySelector('.btn-text');
        if (textEl) textEl.textContent = '計算 & 画像生成';
        updateCalcBtnState();
      }
    }
    tick();
  }

  function showCacheBadge(ageMs, source) {
    removeCacheBadge();

    const ageSec = Math.round(ageMs / 1000);
    const ageStr = ageSec < 60 ? `${ageSec}秒前` : `${Math.round(ageSec / 60)}分前`;
    const srcName = SOURCE_META[source]?.name || source;

    const badge = document.createElement('span');
    badge.id = 'cache-badge';
    badge.style.cssText =
      'display:inline-flex;align-items:center;gap:0.3rem;' +
      'margin-left:0.6rem;padding:0.15rem 0.7rem;border-radius:20px;' +
      'font-size:0.75rem;font-weight:600;vertical-align:middle;' +
      'background:rgba(0,229,255,.12);color:#00e5ff;' +
      'border:1px solid rgba(0,229,255,.3);';
    badge.textContent = `${srcName} キャッシュ表示中（${ageStr}のデータ）`;

    const anchor = calcForm || (calcBtn && calcBtn.parentNode);
    if (anchor && anchor.parentNode) {
      const wrap = document.createElement('p');
      wrap.id = 'cache-badge-wrap';
      wrap.style.cssText = 'margin-top:0.5rem;';
      wrap.appendChild(badge);
      anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
    }
  }

  function removeCacheBadge() {
    const wrap = document.getElementById('cache-badge-wrap');
    if (wrap) {
      wrap.remove();
      return;
    }
    const b = document.getElementById('cache-badge');
    if (b) b.remove();
  }

  // ──────────────────────────────────────────
  //  Calculation Logic
  // ──────────────────────────────────────────
  async function onCalc(e) {
    if (e) e.preventDefault();
    if (!usernameInput) return;

    const source = activeSource;
    const meta = SOURCE_META[source];

    if (validToken && !linkedUsernames[source]) {
      showError(`${meta.name} のユーザーネームが連携されていません。設定画面から連携してください。`);
      return;
    }

    const targetUsername = usernameInput.value.trim();
    if (!targetUsername) {
      showError(`${meta.name} のユーザーネームを入力してください。`);
      usernameInput.focus();
      return;
    }

    await doCalc(targetUsername, source);
  }

  async function doCalc(targetUsername, source) {
    const meta = SOURCE_META[source];
    hideError();
    hideResult();
    removeCacheBadge();

    if (!validToken) {
      localStorage.setItem(USER_STORAGE_KEYS[source], targetUsername);
      if (source === 'chunirec') {
        localStorage.setItem('chuniforce_username', targetUsername);
      }
    }

    // ── キャッシュヒット ──
    const cached = loadCache(source, targetUsername);
    if (cached) {
      const ageMs = Date.now() - cached.ts;
      console.log(`[cache] HIT (${source}) for "${targetUsername}" (${Math.round(ageMs / 1000)}s ago)`);
      renderResult(cached.displayUsername, cached.result);
      showCacheBadge(ageMs, source);
      import('./image.js').then(m => m.triggerImageGeneration());
      return;
    }

    setLoading(true);

    try {
      const [{ records, profile }, constMap] = await Promise.all([
        fetchPlayerData(targetUsername, source),
        fetchConstantMap(),
      ]);

      let displayUsername = targetUsername;
      if (profile && profile.player_name) {
        displayUsername = profile.player_name;
      }

      const filtered = filterRecords(records);
      if (filtered.length === 0) {
        showError(`対象難易度（MAS/ULT/EXP/ADV/BAS）のスコアデータが取得できませんでした。${meta.name} でデータを公開状態に設定しているか確認してください。`);
        return;
      }

      const result = calcChuniForce(filtered, constMap);
      renderResult(displayUsername, result);

      // --- 2段階ローディング: 画像生成フェーズ ---
      setLoading(true, '画像を生成中...');
      try {
        const { triggerImageGeneration } = await import('./image.js');
        await triggerImageGeneration();
      } catch (e) {
        console.error('Image generation failed:', e);
      }

      // --- ログイン中なら自動でユーザーデータを保存 (マイページ用) ---
      const loggedInAccount = localStorage.getItem('cf_current_user');
      if (loggedInAccount && loadToken(loggedInAccount)) {
        try {
          const { getAuthHeaders } = await import('./auth.js');
          const saveRes = await fetch(`${PROXY_URL}/user`, {
            method: 'POST',
            keepalive: true,
            headers: {
              'Content-Type': 'application/json',
              ...getAuthHeaders(loggedInAccount),
            },
            body: JSON.stringify({
              username:         loggedInAccount,
              source,
              externalUsername: targetUsername,
              displayName:      displayUsername,
              chuniforce:       result.chuniforce,
              chuniforceTheory: result.chuniforceTheory,
              bestAvg:          result.bestAvg,
              ajcAvg:           result.theoryBonus,
              ajcBonus:         result.theoryCountBonus,
              ajcMasCount:      result.masTheoryCount,
              ajcMasTotal:      result.allMasTheoryCount,
              ajcUltCount:      result.ultTheoryCount,
              ajcUltTotal:      result.allUltTheoryCount,
              bestJson:         JSON.stringify(result.best50),
              ajcJson:          JSON.stringify(result.theoryBest50),
              rating:           profile?.rating || 0,
              ratingMax:        profile?.rating_max || 0,
              honor:            profile?.honor || null,
              playerClass:      profile?.class || null,
              playCount:        profile?.play_count || 0,
              friendCode:       profile?.friend_code || null,
              title:            profile?.title || null,
              titleRarity:      profile?.title_rarity || 0,
              profileJson:      JSON.stringify(profile),
            }),
          });
          if (!saveRes.ok) {
            if (saveRes.status === 401) {
              const { clearToken } = await import('./auth.js');
              clearToken(loggedInAccount);
              alert('ログインセッションの有効期限が切れました。\nマイページに新しいデータを反映するには、再度ログインしてから計算を実行してください。');
              return;
            }
            let errMsg = 'Unknown error';
            try {
              const errData = await saveRes.json();
              errMsg = errData.error || errData.message || errMsg;
            } catch (_) {}
            throw new Error(`Auto-save failed: HTTP ${saveRes.status} - ${errMsg}`);
          }
        } catch (e) {
          console.error('Auto-save failed:', e);
          alert('データの自動保存に失敗しました。マイページに変更が反映されない可能性があります。\n詳細: ' + e.message);
        }
      }

      // キャッシュ保存 & クールダウン開始
      saveCache(source, targetUsername, { displayUsername, result });
      startCooldown();

    } catch (err) {
      console.error(err);
      const msg = err.message || '';
      const status = err.status ?? (msg.match(/\d{3}/)?.[0] ? parseInt(msg.match(/\d{3}/)[0], 10) : null);

      if (err.code === 'PLAYER_UNLINKED') {
        showError(msg);
      } else if (status === 429 || msg.includes('429')) {
        showRateLimitError(err.retryAfter || 60);
      } else if (status === 503 || err.code === 'maintenance_mode' || err.code === 'missing_server_token') {
        if (err.code === 'missing_server_token') {
          showError('現在 ChuniSupport 連携用のサーバー設定が準備中です。しばらくお待ちください。');
        } else {
          showError(`現在 ${meta.name} API がメンテナンス中、または一時的に利用できません。しばらく経ってから再度お試しください。`);
        }
      } else if (status === 404 || status === 403 || status === 401 || msg.includes('404') || msg.includes('403')) {
        showError(`${meta.name} 上でユーザーが見つからないか、データが非公開に設定されています。ユーザーネームと公開設定を確認してください。`);
      } else if (msg.includes('private') || msg.includes('非公開')) {
        showError(`${meta.name} のスコアデータが非公開に設定されています。`);
      } else {
        showError(`通信エラーが発生しました: ${msg}`);
      }
    } finally {
      setLoading(false);
      updateCalcBtnState();
    }
  }

  if (calcForm) {
    calcForm.addEventListener('submit', onCalc);
  } else if (calcBtn) {
    calcBtn.addEventListener('click', onCalc);
  }

  if (usernameInput && !calcForm) {
    usernameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) onCalc(e);
    });
  }

  // --- Setup image generation and sharing ---
  setupImageActions();

  // メッセージ表示処理
  function showStatus(msg, isError) {
    const el = document.getElementById('main-status');
    if (!el) return;
    el.textContent = msg;
    el.style.background = isError ? 'rgba(244, 67, 54, 0.1)' : 'rgba(76, 175, 80, 0.1)';
    el.style.color = isError ? '#e57373' : '#81c784';
    el.style.border = `1px solid ${isError ? 'rgba(244, 67, 54, 0.3)' : 'rgba(76, 175, 80, 0.3)'}`;
    el.style.display = 'block';

    setTimeout(() => {
      el.style.display = 'none';
    }, 6000);
  }

  // クエリパラメータのチェック
  const params = new URLSearchParams(window.location.search);
  if (params.get('deleted') === 'true') {
    showStatus('アカウントの削除に成功しました。', false);
    window.history.replaceState({}, document.title, window.location.pathname);
  }
});
