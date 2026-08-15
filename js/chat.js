(() => {
  const params = new URLSearchParams(window.location.search);
  const city = params.get('city') || 'الرياض';
  const interests = (params.get('interests') || '').split(',').filter(Boolean);
  const candidates = [
    { name: 'نورة', city: 'الرياض', interest: 'القراءة', first: 'أهلًا، جميل أن عندنا اهتمام مشترك. ما آخر كتاب شدّك؟' },
    { name: 'لُجين', city: 'جدة', interest: 'السفر', first: 'مرحبًا! ما أكثر مكان تتمنين تزورينه قريبًا؟' },
    { name: 'ربى', city: 'الدمام', interest: 'الأفلام', first: 'هلا! عندكِ فيلم خفيف تنصحين فيه لسهرة اليوم؟' },
    { name: 'دانة', city: 'الخبر', interest: 'العافية', first: 'أهلين، مبسوطة بالمطابقة. ما العادة الصغيرة اللي حسّنت يومك؟' }
  ];
  let candidateIndex = Math.floor(Math.random() * candidates.length);
  let pendingAction = null;

  const searching = document.getElementById('searching-state');
  const activeChat = document.getElementById('active-chat');
  const searchingCopy = document.getElementById('searching-copy');
  const partnerName = document.getElementById('partner-name');
  const partnerAvatar = document.getElementById('partner-avatar');
  const messages = document.getElementById('messages');
  const input = document.getElementById('message-input');
  const reportModal = document.getElementById('report-modal');
  const confirmModal = document.getElementById('confirm-modal');
  const sideCity = document.getElementById('side-city');
  const sideInterests = document.getElementById('side-interests');

  sideCity.textContent = city;
  sideInterests.textContent = interests.length ? interests.slice(0, 2).join('، ') : 'محادثة عامة';
  searchingCopy.textContent = interests.length ? `نبحث في ${city} عن عضوة تشارككِ: ${interests.slice(0, 2).join('، ')}` : `نبحث عن عضوة متاحة في ${city}.`;

  function escapeHtml(value) {
    const node = document.createElement('div');
    node.textContent = value;
    return node.innerHTML;
  }

  function clock() {
    return new Intl.DateTimeFormat('ar-SA', { hour: 'numeric', minute: '2-digit' }).format(new Date());
  }

  function addMessage(text, self = false) {
    const item = document.createElement('div');
    item.className = `message${self ? ' self' : ''}`;
    item.innerHTML = `${escapeHtml(text)}<time>${clock()}</time>`;
    messages.appendChild(item);
    messages.scrollTop = messages.scrollHeight;
  }

  function showMatch() {
    searching.hidden = false;
    activeChat.hidden = true;
    messages.innerHTML = '';
    window.setTimeout(() => {
      const candidate = candidates[candidateIndex % candidates.length];
      candidateIndex += 1;
      partnerName.textContent = candidate.name;
      partnerAvatar.textContent = candidate.name.slice(0, 1);
      searching.hidden = true;
      activeChat.hidden = false;
      const shared = interests[0] || candidate.interest;
      const note = document.createElement('div');
      note.className = 'system-note';
      note.textContent = `هذه مطابقة نصية. اهتمام مشترك محتمل: ${shared}`;
      messages.appendChild(note);
      window.setTimeout(() => addMessage(candidate.first), 380);
      input.focus();
    }, 1150);
  }

  function askConfirmation(title, text, action) {
    pendingAction = action;
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-text').textContent = text;
    confirmModal.classList.add('is-open');
  }

  document.getElementById('message-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return;
    addMessage(value, true);
    input.value = '';
    const candidate = candidates[(candidateIndex - 1 + candidates.length) % candidates.length];
    window.setTimeout(() => {
      const reply = document.createElement('div');
      reply.className = 'typing is-visible';
      reply.textContent = `${candidate.name} تكتب...`;
      messages.appendChild(reply);
      messages.scrollTop = messages.scrollHeight;
      window.setTimeout(() => {
        reply.remove();
        addMessage('شكرًا لمشاركتكِ، كلامكِ لطيف. ما أكثر شيء تحبين أن نتكلم عنه؟');
      }, 850);
    }, 400);
  });

  document.getElementById('find-another').addEventListener('click', showMatch);
  document.getElementById('leave-chat').addEventListener('click', () => askConfirmation('إنهاء المحادثة؟', 'سيُغلق هذا الحوار وتعودين لصفحة البداية.', () => { window.location.href = 'index.html'; }));
  document.getElementById('block-trigger').addEventListener('click', () => askConfirmation('حظر هذه العضوة؟', 'لن تظهر لكِ هذه العضوة في المطابقات القادمة خلال هذه الجلسة.', () => showMatch()));
  document.getElementById('report-trigger').addEventListener('click', () => reportModal.classList.add('is-open'));

  document.querySelectorAll('[data-close-modal]').forEach((button) => button.addEventListener('click', () => {
    reportModal.classList.remove('is-open');
    confirmModal.classList.remove('is-open');
  }));
  [reportModal, confirmModal].forEach((modal) => modal.addEventListener('click', (event) => { if (event.target === modal) modal.classList.remove('is-open'); }));
  document.getElementById('confirm-action').addEventListener('click', () => { confirmModal.classList.remove('is-open'); if (typeof pendingAction === 'function') pendingAction(); pendingAction = null; });
  document.getElementById('submit-report').addEventListener('click', () => {
    reportModal.classList.remove('is-open');
    document.getElementById('report-reason').value = '';
    askConfirmation('تم استلام البلاغ', 'شكرًا لحرصكِ على مجتمع لمّة. أُغلقت المحادثة ويمكنكِ البحث عن مطابقة أخرى.', () => showMatch());
  });

  showMatch();
})();
