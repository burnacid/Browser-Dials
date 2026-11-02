// Small shared UI helpers for the portal pages (index + reset-password).
'use strict';

const PortalUI = (() => {
  // Pressing Enter in a text/password/email field clicks the button named by
  // the nearest [data-submit] container — the portal's fields aren't <form>s.
  function initEnterToSubmit() {
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (!['text', 'email', 'password'].includes(target.type)) return;
      const container = target.closest('[data-submit]');
      const button = container && document.getElementById(container.dataset.submit);
      if (button instanceof HTMLButtonElement && !button.disabled) {
        event.preventDefault();
        button.click();
      }
    });
  }

  // Adds a "Show"/"Hide" button to every password field.
  function initPasswordToggles() {
    for (const input of document.querySelectorAll('input[type="password"]')) {
      if (input.parentElement?.classList.contains('password-wrap')) continue;
      const wrap = document.createElement('div');
      wrap.className = 'password-wrap';
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'password-toggle';
      toggle.textContent = 'Show';
      toggle.setAttribute('aria-label', 'Show password');
      toggle.setAttribute('aria-pressed', 'false');
      toggle.addEventListener('click', () => {
        const reveal = input.type === 'password';
        input.type = reveal ? 'text' : 'password';
        toggle.textContent = reveal ? 'Hide' : 'Show';
        toggle.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
        toggle.setAttribute('aria-pressed', String(reveal));
        input.focus();
      });
      wrap.appendChild(toggle);
    }
  }

  // Styled, accessible replacement for window.confirm(). Resolves true/false.
  function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = true }) {
    let dialog = document.getElementById('confirm-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'confirm-dialog';
      dialog.className = 'dialog';
      dialog.setAttribute('aria-labelledby', 'confirm-dialog-title');
      dialog.setAttribute('aria-describedby', 'confirm-dialog-message');
      dialog.innerHTML = `
        <h2 id="confirm-dialog-title"></h2>
        <p id="confirm-dialog-message"></p>
        <div class="dialog__actions">
          <button type="button" class="btn-secondary" data-action="cancel">Cancel</button>
          <button type="button" data-action="confirm"></button>
        </div>`;
      document.body.appendChild(dialog);
    }

    dialog.querySelector('#confirm-dialog-title').textContent = title;
    dialog.querySelector('#confirm-dialog-message').textContent = message;
    const confirmBtn = dialog.querySelector('[data-action="confirm"]');
    const cancelBtn = dialog.querySelector('[data-action="cancel"]');
    confirmBtn.textContent = confirmLabel;
    confirmBtn.className = danger ? 'btn-danger' : 'btn-primary';

    return new Promise((resolve) => {
      const finish = (result) => {
        confirmBtn.removeEventListener('click', onConfirm);
        cancelBtn.removeEventListener('click', onCancel);
        dialog.removeEventListener('click', onBackdrop);
        dialog.removeEventListener('close', onClose);
        if (dialog.open) dialog.close();
        resolve(result);
      };
      const onConfirm = () => finish(true);
      const onCancel = () => finish(false);
      const onClose = () => finish(false); // Esc key
      const onBackdrop = (event) => { if (event.target === dialog) finish(false); };

      confirmBtn.addEventListener('click', onConfirm);
      cancelBtn.addEventListener('click', onCancel);
      dialog.addEventListener('click', onBackdrop);
      dialog.addEventListener('close', onClose);
      dialog.showModal();
      cancelBtn.focus(); // safe default for destructive actions
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initEnterToSubmit();
    initPasswordToggles();
  });

  return { confirmDialog };
})();
