/**
 * js/contact.js
 * お問い合わせフォームの入力・確認・Resend送信制御
 */
import { initNavbar } from './navbar.js';
import { PROXY_URL } from './api.js';
import { loadToken } from './auth.js';

const SOURCE_LABELS = {
  chunirec: 'chunirec',
  chunisupport: 'ChuniSupport',
};

document.addEventListener('DOMContentLoaded', async () => {
  initNavbar(false);

  const headingEl      = document.getElementById('contact-page-heading');
  const errorEl        = document.getElementById('contact-error');
  const stepInputEl    = document.getElementById('contact-step-input');
  const stepConfirmEl  = document.getElementById('contact-step-confirm');
  const stepCompleteEl = document.getElementById('contact-step-complete');

  const formEl         = document.getElementById('contact-form');
  const sourceRadios   = Array.from(document.querySelectorAll('input[name="contact-source"]'));
  const usernameInput  = document.getElementById('contact-username');
  const categorySelect = document.getElementById('contact-category');
  const messageInput   = document.getElementById('contact-message');
  const browserInput   = document.getElementById('contact-browser');
  const emailInput     = document.getElementById('contact-email');
  const websiteInput   = document.getElementById('contact-website');

  const confirmUserEl  = document.getElementById('confirm-val-username');
  const confirmCatEl   = document.getElementById('confirm-val-category');
  const confirmMsgEl   = document.getElementById('confirm-val-message');
  const confirmBrwEl   = document.getElementById('confirm-val-browser');
  const confirmEmlEl   = document.getElementById('confirm-val-email');

  const btnBackEdit    = document.getElementById('btn-back-edit');
  const btnSend        = document.getElementById('btn-send-contact');

  let pendingPayload = null;

  function getSelectedSource() {
    const checked = sourceRadios.find(r => r.checked);
    return checked ? checked.value : 'chunirec';
  }

  function updateSourcePlaceholder(source) {
    if (!usernameInput) return;
    usernameInput.placeholder = source === 'chunisupport'
      ? 'ChuniSupport のユーザー名を入力'
      : 'chunirec のユーザー名を入力（例：k_chunithm）';
  }

  // 保存済みのデータ取得元・ユーザー名があれば初期値として補助入力（編集可能）
  const savedSource = localStorage.getItem('cf_selected_source') === 'chunisupport' ? 'chunisupport' : 'chunirec';
  sourceRadios.forEach(r => { r.checked = (r.value === savedSource); });
  updateSourcePlaceholder(savedSource);

  const savedDraftBySource = {
    chunirec: localStorage.getItem('cf_username_chunirec') || localStorage.getItem('chuniforce_username') || '',
    chunisupport: localStorage.getItem('cf_username_chunisupport') || '',
  };

  const currentUser = localStorage.getItem('cf_current_user');
  const token = currentUser ? loadToken(currentUser) : null;

  if (currentUser && token) {
    try {
      const res = await fetch(`${PROXY_URL}/user?name=${encodeURIComponent(currentUser)}&lite=1`, {
        headers: { Authorization: 'Bearer ' + token },
        cache: 'no-cache',
      });
      if (res.ok) {
        const data = await res.json();
        if (data.chunirecUsername) savedDraftBySource.chunirec = data.chunirecUsername;
        if (data.chunisupportUsername) savedDraftBySource.chunisupport = data.chunisupportUsername;
        if (data.email && emailInput && !emailInput.value) {
          emailInput.value = data.email;
        }
      }
    } catch (_) {}
  }

  if (usernameInput && !usernameInput.value) {
    usernameInput.value = savedDraftBySource[savedSource] || '';
  }

  sourceRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      const src = radio.value;
      updateSourcePlaceholder(src);
      // まだ未入力、またはもう片方の自動補完値のままなら切り替え先の保存値を補完
      const otherSrc = src === 'chunisupport' ? 'chunirec' : 'chunisupport';
      if (usernameInput && (!usernameInput.value.trim() || usernameInput.value.trim() === savedDraftBySource[otherSrc])) {
        if (savedDraftBySource[src]) {
          usernameInput.value = savedDraftBySource[src];
        }
      }
    });
  });

  function showFormError(msg, targetInput = null) {
    if (errorEl) {
      errorEl.textContent = msg;
      errorEl.classList.remove('hidden');
      errorEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    if (targetInput) {
      targetInput.setAttribute('aria-invalid', 'true');
      targetInput.focus();
    }
  }

  function clearFormError() {
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.classList.add('hidden');
    }
    [usernameInput, categorySelect, messageInput, browserInput, emailInput].forEach(el => {
      if (el) el.removeAttribute('aria-invalid');
    });
  }

  [usernameInput, categorySelect, messageInput, browserInput, emailInput].forEach(el => {
    if (!el) return;
    el.addEventListener('input', () => {
      el.removeAttribute('aria-invalid');
      if (errorEl && !errorEl.classList.contains('hidden')) {
        errorEl.classList.add('hidden');
      }
    });
    el.addEventListener('change', () => {
      el.removeAttribute('aria-invalid');
    });
  });

  function renderOptionalField(targetEl, val) {
    if (!targetEl) return;
    targetEl.innerHTML = '';
    if (val) {
      targetEl.textContent = val;
    } else {
      const span = document.createElement('span');
      span.className = 'confirm-empty';
      span.textContent = '未記入';
      targetEl.appendChild(span);
    }
  }

  // Step 1 -> Step 2 (内容を確認する)
  formEl?.addEventListener('submit', (e) => {
    e.preventDefault();
    clearFormError();

    const source   = getSelectedSource();
    const username = usernameInput.value.trim();
    const category = categorySelect.value;
    const message  = messageInput.value.trim();
    const browser  = browserInput.value.trim();
    const email    = emailInput.value.trim();
    const website  = websiteInput ? websiteInput.value : '';

    if (!source) {
      showFormError('chunirec または ChuniSupport を選択してください。');
      return;
    }
    if (!username) {
      showFormError('ユーザー名を入力してください。', usernameInput);
      return;
    }
    if (!category) {
      showFormError('お問い合わせの種類を選択してください。', categorySelect);
      return;
    }
    if (!message) {
      showFormError('お問い合わせ内容を入力してください。', messageInput);
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showFormError('メールアドレスの形式が正しくありません。', emailInput);
      return;
    }

    pendingPayload = { source, username, category, message, browser, email, website };

    const srcLabel = SOURCE_LABELS[source] || source;
    if (confirmUserEl) confirmUserEl.textContent = `[${srcLabel}] ${username}`;
    if (confirmCatEl)  confirmCatEl.textContent  = category;
    if (confirmMsgEl)  confirmMsgEl.textContent  = message;
    renderOptionalField(confirmBrwEl, browser);
    renderOptionalField(confirmEmlEl, email);

    stepInputEl.classList.add('hidden');
    stepConfirmEl.classList.remove('hidden');
    if (headingEl) {
      headingEl.textContent = 'お問い合わせ内容の確認';
      headingEl.focus({ preventScroll: true });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Step 2 -> Step 1 (入力画面に戻る)
  btnBackEdit?.addEventListener('click', () => {
    clearFormError();
    stepConfirmEl.classList.add('hidden');
    stepInputEl.classList.remove('hidden');
    if (headingEl) {
      headingEl.textContent = 'お問い合わせフォーム';
      headingEl.focus({ preventScroll: true });
    }
  });

  // Step 2 -> Step 3 (送信する)
  btnSend?.addEventListener('click', async () => {
    if (!pendingPayload) return;
    clearFormError();

    btnSend.disabled = true;
    if (btnBackEdit) btnBackEdit.disabled = true;
    const textSpan = btnSend.querySelector('.btn-text');
    const origText = textSpan ? textSpan.textContent : '送信する';
    if (textSpan) textSpan.textContent = '送信中...';

    try {
      const res = await fetch(`${PROXY_URL}/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pendingPayload),
      });

      let data = {};
      try { data = await res.json(); } catch (_) {}

      if (!res.ok) {
        showFormError(data.error || `送信に失敗しました（HTTP ${res.status}）。しばらく経ってから再度お試しください。`);
        return;
      }

      pendingPayload = null;
      stepConfirmEl.classList.add('hidden');
      stepCompleteEl.classList.remove('hidden');
      if (headingEl) {
        headingEl.textContent = '送信完了';
        headingEl.focus({ preventScroll: true });
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('[contact]', err);
      showFormError('通信エラーが発生しました。ネットワーク接続をご確認の上、もう一度お試しください。');
    } finally {
      btnSend.disabled = false;
      if (btnBackEdit) btnBackEdit.disabled = false;
      if (textSpan) textSpan.textContent = origText;
    }
  });
});
