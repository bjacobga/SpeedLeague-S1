'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const ALLOWED = new Set([0, 2, 3, 4, 5, 6, 7, 8]);   // B, Select, Start, d-pad, A. Everything else is ignored.
  let running = false;

  function fail(text) {
    const box = document.createElement('div'), p = document.createElement('p');
    box.className = 'note bad'; box.setAttribute('role', 'alert'); p.textContent = text;
    box.append(p); $('msg').replaceChildren(box);
  }

  $('file').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    const data = new Uint8Array(await file.arrayBuffer());
    if (data.length < 8208 || data[0] !== 0x4e || data[1] !== 0x45 || data[2] !== 0x53 || data[3] !== 0x1a) {
      fail('That isn’t a .nes file. If it’s inside a .zip, extract it first.');
      e.target.value = '';
      return;
    }
    // A short fingerprint of the game itself, so players can check they have the same version.
    const hash = await crypto.subtle.digest('SHA-1', data.subarray(16));
    const id = [...new Uint8Array(hash)].slice(0, 4).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    $('loaded').textContent = `Playing ${file.name}. Version check: ${id} (everyone’s should match for the same game).`;
    $('loaded').hidden = false;
    start(data.buffer);
  });

  function start(rom) {
    const off = { visible: false };
    const controls = { 0: {}, 1: {}, 2: {}, 3: {} };
    for (let i = 0; i < 30; i++) controls[0][i] = {};
    Object.assign(controls[0], {
      0: { value: 'z', value2: 'BUTTON_2' }, 8: { value: 'x', value2: 'BUTTON_1' },
      2: { value: 'v', value2: 'SELECT' }, 3: { value: 'enter', value2: 'START' },
      4: { value: 'up arrow', value2: 'DPAD_UP' }, 5: { value: 'down arrow', value2: 'DPAD_DOWN' },
      6: { value: 'left arrow', value2: 'DPAD_LEFT' }, 7: { value: 'right arrow', value2: 'DPAD_RIGHT' }
    });
    Object.assign(window, {
      EJS_player: '#game', EJS_core: 'nestopia', EJS_gameUrl: rom, EJS_pathtodata: 'emulator/', EJS_startOnLoaded: true,
      EJS_color: '#ffb52e', EJS_backgroundColor: '#0b1214', EJS_disableAutoLang: false, EJS_threads: false, EJS_volume: 0.5,
      EJS_defaultControls: controls,
      EJS_defaultOptions: { nestopia_favored_system: 'ntsc', nestopia_overclock: '1x', nestopia_nospritelimit: 'disabled', rewindEnabled: 'disabled', fastForward: 'disabled', slowMotion: 'disabled', vsync: 'enabled' },
      EJS_Buttons: { settings: off, saveState: off, loadState: off, quickSave: off, quickLoad: off, cheat: off, screenRecord: off, screenshot: off, saveSavFiles: off, loadSavFiles: off, cacheManager: off, netplay: off, diskButton: off, exitEmulation: off },
      EJS_onGameStart: () => {
        const gm = window.EJS_emulator.gameManager, send = gm.simulateInput.bind(gm);
        gm.simulateInput = (player, index, value) => { if (ALLOWED.has(index)) send(player, index, value); };
        gm.quickSave = () => false; gm.quickLoad = () => {};
        document.querySelectorAll('#game .ejs_control_bar[data-id]').forEach(row => {
          if (row.dataset.index === '0' ? !ALLOWED.has(+row.dataset.id) : true) row.classList.add('sl-off');
        });
        running = true;
      }
    });
    $('msg').replaceChildren();
    $('pick').hidden = true; $('stage').hidden = false;
    const s = document.createElement('script');
    s.src = 'emulator/loader.js';
    s.onerror = () => { $('pick').hidden = false; $('stage').hidden = true; fail('The emulator didn’t load. Reload the page and try again.'); };
    document.body.append(s);
  }

  // Dropped files could load a save state, so ignore them.
  for (const type of ['dragover', 'drop']) window.addEventListener(type, e => { if (e.target !== $('file')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  window.addEventListener('beforeunload', e => { if (running) e.preventDefault(); });
})();
