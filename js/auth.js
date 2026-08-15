(() => {
  const alertBox = document.getElementById('auth-alert');
  const isRegister = Boolean(document.getElementById('register-form'));
  const form = document.getElementById(isRegister ? 'register-form' : 'login-form');
  if (!form) return;

  function showAlert(message, kind = 'error') {
    alertBox.textContent = message;
    alertBox.className = `auth-alert is-visible ${kind}`;
  }

  function setBusy(button, busy, label) {
    button.disabled = busy;
    button.innerHTML = busy ? '<i class="fa-solid fa-spinner fa-spin"></i> جاري المعالجة...' : label;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    alertBox.className = 'auth-alert';
    const submit = document.getElementById(isRegister ? 'register-submit' : 'login-submit');

    if (isRegister) {
      const displayName = document.getElementById('display-name').value.trim();
      const city = document.getElementById('city').value;
      const phone = document.getElementById('phone').value.replace(/[\s-]/g, '');
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      const adult = document.getElementById('age-consent').checked;
      const rules = document.getElementById('rules-consent').checked;
      if (!displayName || !city || !email || !password) return showAlert('فضلاً أكملي الحقول المطلوبة.');
      if (!/^(?:\+966|966|0)?5\d{8}$/.test(phone)) return showAlert('أدخلي رقم جوال سعودي صحيحًا، مثل 05XXXXXXXX.');
      if (!adult || !rules) return showAlert('نحتاج موافقتكِ على إقرار البلوغ وقواعد المجتمع للمتابعة.');
      setBusy(submit, true, '<i class="fa-solid fa-sparkles"></i> إنشاء العضوية');
      try {
        await window.SupabaseAPI.signUp(email, password, displayName, {
          display_name: displayName,
          city,
          phone,
          country_code: 'SA',
          age_confirmed: true,
          rules_accepted_at: new Date().toISOString()
        });
        showAlert('تم إنشاء العضوية. تحققي من بريدكِ الإلكتروني لتأكيد الحساب ثم سجّلي الدخول.', 'success');
        form.reset();
      } catch (error) {
        showAlert(error.message || 'تعذر إنشاء العضوية الآن. تأكدي من إعدادات الخدمة ثم حاولي مجددًا.');
      } finally {
        setBusy(submit, false, '<i class="fa-solid fa-sparkles"></i> إنشاء العضوية');
      }
    } else {
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      if (!email || !password) return showAlert('أدخلي البريد الإلكتروني وكلمة المرور.');
      setBusy(submit, true, '<i class="fa-solid fa-arrow-left-to-bracket"></i> دخول');
      try {
        await window.SupabaseAPI.signIn(email, password);
        window.location.href = 'match.html';
      } catch (error) {
        showAlert(error.message || 'تعذر تسجيل الدخول. تحققي من بياناتكِ أو حاولي مجددًا.');
        setBusy(submit, false, '<i class="fa-solid fa-arrow-left-to-bracket"></i> دخول');
      }
    }
  });
})();
