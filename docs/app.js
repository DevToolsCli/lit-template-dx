/**
 * Lit Template DX — Fluent 2 Docs UI Helpers (zero dependencies)
 */
(() => {
  'use strict';

  /* 1. Light / Dark Theme Toggle (persisted in localStorage) */
  const THEME_KEY = 'lit_template_dx_theme_v1';
  const themeBtn = document.getElementById('theme-toggle');
  const themeLabel = document.getElementById('theme-toggle-label');

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    if (themeLabel) {
      themeLabel.textContent = isDark ? 'Tema claro' : 'Tema oscuro';
    }
  }

  let savedTheme = null;
  try {
    savedTheme = localStorage.getItem(THEME_KEY);
  } catch {
    savedTheme = null;
  }
  applyTheme(savedTheme === 'light' ? 'light' : 'dark');

  themeBtn?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Ignore storage errors
    }
  });

  /* 2. Fluent Pivot Tabs */
  document.querySelectorAll('[data-pivot-group]').forEach((group) => {
    const tabs = group.querySelectorAll('.pivot-tab');
    const panels = group.querySelectorAll('.tab-panel');

    function activate(tabKey) {
      tabs.forEach((btn) => {
        const match = btn.dataset.tab === tabKey;
        btn.classList.toggle('active', match);
        btn.setAttribute('aria-selected', match ? 'true' : 'false');
      });
      panels.forEach((panel) => {
        panel.classList.toggle('active', panel.dataset.panel === tabKey);
      });
    }

    tabs.forEach((btn) => {
      btn.addEventListener('click', () => activate(btn.dataset.tab));
    });

    if (group.dataset.autodetectOs === 'true' && /Windows/i.test(navigator.userAgent || '')) {
      const winTab = group.querySelector('.pivot-tab[data-tab="windows"]');
      if (winTab) activate('windows');
    }
  });

  /* 3. Interactive VS Code Preview Tabs */
  const ideTabs = document.querySelectorAll('.ide-tab[data-ide-tab]');
  const idePanels = document.querySelectorAll('.ide-code-panel[data-ide-panel]');
  const ideStatusFile = document.getElementById('ide-status-file');

  ideTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const key = tab.dataset.ideTab;
      ideTabs.forEach((t) => {
        const active = t.dataset.ideTab === key;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      idePanels.forEach((p) => {
        p.classList.toggle('active', p.dataset.idePanel === key);
      });
      if (ideStatusFile && tab.dataset.ideStatus) {
        ideStatusFile.textContent = tab.dataset.ideStatus;
      }
    });
  });

  /* 4. Copy-to-Clipboard Buttons */
  document.querySelectorAll('.copy-btn[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = document.getElementById(btn.dataset.copy);
      if (!target) return;
      const text = target.textContent.trim();

      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }

      const prev = btn.textContent;
      btn.textContent = 'Copiado ✓';
      btn.classList.add('copied');
      setTimeout(() => {
        btn.textContent = prev;
        btn.classList.remove('copied');
      }, 1600);
    });
  });

  /* 5. Expand / Collapse All Accordion Cards */
  const toggleAllBtn = document.getElementById('toggle-all-docs');
  if (toggleAllBtn) {
    const targetId = toggleAllBtn.dataset.target || 'doc-accordion';
    toggleAllBtn.addEventListener('click', () => {
      const cards = Array.from(document.querySelectorAll(`#${targetId} .doc-card`));
      const shouldOpen = cards.some((card) => !card.open);
      cards.forEach((card) => {
        card.open = shouldOpen;
      });
      toggleAllBtn.textContent = shouldOpen ? 'Contraer todo' : 'Expandir todo';
    });
  }

  /* 6. VS Code Profile Command Builder */
  const profileInput = document.getElementById('profile-name-input');
  const profileEditorSelect = document.getElementById('profile-editor-select');
  const profileClearBtn = document.getElementById('profile-clear-btn');
  const profileStatusBadge = document.getElementById('profile-status-badge');

  if (profileInput && profileEditorSelect) {
    const VSIX_URL = 'https://devtoolscli.github.io/lit-template-dx/lit-template-dx.vsix';
    const SH_URL = 'https://devtoolscli.github.io/lit-template-dx/install.sh';
    const PS1_URL = 'https://devtoolscli.github.io/lit-template-dx/install.ps1';
    const DEFAULT_PROFILE = 'mi-perfil';

    const cmdPsScript = document.getElementById('cmd-prof-ps-script');
    const cmdPsFull = document.getElementById('cmd-prof-ps-full');
    const cmdPsOnly = document.getElementById('cmd-prof-ps-only');
    const cmdCmdFull = document.getElementById('cmd-prof-cmd-full');
    const cmdCmdOnly = document.getElementById('cmd-prof-cmd-only');
    const cmdUnixFull = document.getElementById('cmd-prof-unix-full');
    const cmdUnixScript = document.getElementById('cmd-prof-unix-script');

    function escapePs(value) {
      return value.replace(/`/g, '``').replace(/"/g, '`"').replace(/\$/g, '`$');
    }

    function escapeCmd(value) {
      return value.replace(/"/g, '').replace(/%/g, '%%');
    }

    function escapeBash(value) {
      return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$').replace(/`/g, '\\`');
    }

    function updateProfileCommands() {
      const raw = profileInput.value.trim();
      const hasCustom = raw.length > 0;
      const profile = hasCustom ? raw : DEFAULT_PROFILE;
      const editor = profileEditorSelect.value || 'code';

      const psProfile = escapePs(profile);
      const cmdProfile = escapeCmd(profile);
      const bashProfile = escapeBash(profile);
      const editorFlag = editor !== 'code' ? ` --editor ${editor}` : '';
      const psEditorFlag = editor !== 'code' ? ` -Editor ${editor}` : '';

      if (cmdPsScript) {
        cmdPsScript.textContent = `curl.exe -fsSL ${PS1_URL} -o "$env:TEMP\\install.ps1"; powershell -NoProfile -ExecutionPolicy Bypass -File "$env:TEMP\\install.ps1"${psEditorFlag} -Profile "${psProfile}"`;
      }
      if (cmdPsFull) {
        cmdPsFull.textContent = `curl.exe -fsSL ${VSIX_URL} -o "$env:TEMP\\lit-template-dx.vsix"; ${editor} --profile "${psProfile}" --install-extension "$env:TEMP\\lit-template-dx.vsix" --force`;
      }
      if (cmdPsOnly) {
        cmdPsOnly.textContent = `${editor} --profile "${psProfile}" --install-extension "$env:TEMP\\lit-template-dx.vsix" --force`;
      }
      if (cmdCmdFull) {
        cmdCmdFull.textContent = `curl.exe -fsSL ${VSIX_URL} -o "%TEMP%\\lit-template-dx.vsix" && ${editor} --profile "${cmdProfile}" --install-extension "%TEMP%\\lit-template-dx.vsix" --force`;
      }
      if (cmdCmdOnly) {
        cmdCmdOnly.textContent = `${editor} --profile "${cmdProfile}" --install-extension "%TEMP%\\lit-template-dx.vsix" --force`;
      }
      if (cmdUnixFull) {
        cmdUnixFull.textContent = `curl -fsSL ${VSIX_URL} -o /tmp/lit-template-dx.vsix && ${editor} --profile "${bashProfile}" --install-extension /tmp/lit-template-dx.vsix --force`;
      }
      if (cmdUnixScript) {
        cmdUnixScript.textContent = `curl -fsSL ${SH_URL} | bash -s --${editorFlag} --profile "${bashProfile}"`;
      }

      if (profileClearBtn) {
        profileClearBtn.hidden = !hasCustom;
      }

      if (profileStatusBadge) {
        profileStatusBadge.textContent = hasCustom ? `Perfil: ${profile}` : `Ejemplo: ${DEFAULT_PROFILE}`;
        profileStatusBadge.classList.toggle('badge--success', hasCustom);
        profileStatusBadge.classList.toggle('badge--info', !hasCustom);
      }
    }

    profileInput.addEventListener('input', updateProfileCommands);
    profileEditorSelect.addEventListener('change', updateProfileCommands);
    profileClearBtn?.addEventListener('click', () => {
      profileInput.value = '';
      updateProfileCommands();
      profileInput.focus();
    });

    updateProfileCommands();
  }

  /* 7. Non-blocking GitHub Latest Release Badge */
  const releaseBadge = document.querySelector('[data-github-repo]');
  if (releaseBadge) {
    const repo = releaseBadge.dataset.githubRepo;
    fetch(`https://api.github.com/repos/${repo}/releases/latest`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.tag_name) {
          releaseBadge.textContent = `Release ${data.tag_name}`;
        }
      })
      .catch(() => {});
  }
})();
