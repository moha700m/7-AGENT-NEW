(() => {
  const form = document.getElementById('quick-match-form');
  if (!form) return;

  const cityButtons = [...document.querySelectorAll('.city-choice')];
  const interestInput = document.getElementById('interest-input');
  const addInterestButton = document.getElementById('add-interest');
  const interestTags = document.getElementById('interest-tags');
  const status = document.getElementById('quick-match-message');
  let chosenCity = 'الرياض';
  let interests = [];

  function cleanInterest(value) {
    return value.replace(/\s+/g, ' ').trim().replace(/[<>]/g, '');
  }

  function renderInterests() {
    interestTags.innerHTML = '';
    interests.forEach((interest) => {
      const tag = document.createElement('span');
      tag.className = 'interest-tag';
      const label = document.createElement('span');
      label.textContent = interest;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.setAttribute('aria-label', `إزالة اهتمام ${interest}`);
      remove.innerHTML = '<i class="fa-solid fa-xmark"></i>';
      remove.addEventListener('click', () => {
        interests = interests.filter((item) => item !== interest);
        renderInterests();
      });
      tag.append(label, remove);
      interestTags.appendChild(tag);
    });
  }

  function addInterest(value = interestInput.value) {
    const interest = cleanInterest(value);
    if (!interest) return;
    if (interests.includes(interest)) {
      interestInput.value = '';
      return;
    }
    if (interests.length >= 5) {
      status.textContent = 'يمكنكِ إضافة خمسة اهتمامات كحد أقصى.';
      return;
    }
    interests.push(interest);
    interestInput.value = '';
    status.textContent = '';
    renderInterests();
  }

  cityButtons.forEach((button) => {
    button.addEventListener('click', () => {
      chosenCity = button.dataset.city || 'أي مدينة';
      cityButtons.forEach((item) => item.classList.toggle('is-selected', item === button));
    });
  });

  addInterestButton.addEventListener('click', () => addInterest());
  interestInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addInterest();
    }
  });
  document.querySelectorAll('[data-interest]').forEach((button) => {
    button.addEventListener('click', () => addInterest(button.dataset.interest || ''));
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!document.getElementById('quick-consent').checked) {
      status.textContent = 'للبدء، نحتاج تأكيد أنكِ بالغة ومقيمة في السعودية.';
      return;
    }
    const params = new URLSearchParams({ city: chosenCity, interests: interests.join(',') });
    window.location.href = `match.html?${params.toString()}`;
  });
})();
